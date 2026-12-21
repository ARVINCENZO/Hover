//! Unified Gemini execution router for Google AI Studio keys.
//!
//! Inspired by ULTRON/Suzy's `core/gemini.py`:
//! - Capability-tiered model ladders (`Smart` for planning/vision/code/answers,
//!   `Fast` for quick picks/tests) with optional user-preferred lead model.
//! - Adaptive per-rung exponential backoff on `429` quota, `503`/`504`/timeout,
//!   and 6-hour exclusion for `404`/unsupported models (`gone`).
//! - EWMA latency ranking that demotes sluggish leading REST rungs behind faster
//!   healthy siblings without promoting the Live rung ahead of healthy REST rungs.
//! - Throwaway Gemini Live WebSocket fallback (`outputAudioTranscription`) that
//!   draws from the separate Live quota pool when REST text models are exhausted,
//!   capped at 3 concurrent sessions so voice calls are never starved.
//! - Live model discovery (`GET /v1beta/models`) with 10-minute caching and
//!   automatic state invalidation whenever the Google API key changes.

use crate::{
    decision::base,
    settings::{Keys, Prefs, Vessel},
};
use anyhow::{anyhow, bail, ensure, Context, Result};
use futures_util::{SinkExt, StreamExt};
use reqwest::Client;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;
use tokio_tungstenite::{
    connect_async_with_config,
    tungstenite::{client::IntoClientRequest, Message},
};

#[derive(Debug, Copy, Clone, Eq, PartialEq)]
pub enum Tier {
    Fast,
    Smart,
}

/// Virtual rung representing a throwaway one-shot Gemini Live WebSocket turn.
pub const LIVE_RUNG: &str = "live";

/// Capability-first ladder for planning, vision, code proposals, and answers.
pub const SMART_LADDER: &[&str] = &[
    "gemini-3.5-flash",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-flash-latest",
    "gemini-3.7-flash",
    "gemini-2.5-pro",
    "gemini-2.5-flash",
    LIVE_RUNG,
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-2.5-flash-lite",
];

/// Latency-first ladder for quick JSON picks and lightweight checks.
pub const FAST_LADDER: &[&str] = &[
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-2.5-flash",
    LIVE_RUNG,
    "gemini-3.6-flash",
    "gemini-3.8-flash",
    "gemini-flash-latest",
    "gemini-3-flash-preview",
];

const LIVE_WS_URL: &str = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

/// One-shot Live models that do not consume `gemini-live-1` / `gemini-live-duplex-1`
/// voice conversation quota.
const LIVE_ONE_SHOT_MODELS: &[&str] = &[
    "models/gemini-3.1-flash-live-preview",
    "models/gemini-2.5-flash-native-audio-preview-12-2025",
];

const ONE_SHOT_LIVE_SYSTEM: &str = "You are a data-processing function, not an assistant and not in a conversation. There is no person listening to you. Produce exactly the output the request asks for and nothing else: no greeting, no acknowledgement, no 'Understood', no explanation, no closing remark, no restating of the question. If the request asks for JSON, emit only valid JSON. If it asks for code, emit only the code. If it asks for one word, emit that one word. Preserve exact spelling, punctuation, capitals and whitespace.";

const QUOTA_BACKOFF_SECS: &[u64] = &[60, 120, 300, 600];
const UNAVAILABLE_BACKOFF_SECS: &[u64] = &[60, 180, 600, 1800];
const UNKNOWN_BACKOFF_SECS: &[u64] = &[60, 120, 240];
const GONE_COOLDOWN_SECS: u64 = 6 * 60 * 60;
const MODEL_LIST_TTL_SECS: u64 = 10 * 60;

const EWMA_ALPHA: f64 = 0.35;
const SLOW_RUNG_RATIO: f64 = 2.0;
const SLOW_RUNG_MIN_MS: f64 = 1800.0;

const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
const LIVE_SLOT_WAIT: Duration = Duration::from_secs(3);

/// Cap concurrent throwaway Live sessions so the user's voice call always has room.
static LIVE_SLOTS: LazyLock<Semaphore> = LazyLock::new(|| Semaphore::new(3));

#[derive(Debug, Copy, Clone, Eq, PartialEq)]
enum FailureKind {
    KeyRefused,
    Quota,
    Unavailable,
    Gone,
    Unknown,
}

#[derive(Default)]
struct RouterState {
    key_hash: Option<[u8; 32]>,
    cooldowns: HashMap<String, Instant>,
    gone: HashSet<String>,
    strikes: HashMap<String, usize>,
    ewma_ms: HashMap<String, f64>,
    calls: HashMap<String, u64>,
    errors: HashMap<String, u64>,
    no_thinking: HashSet<String>,
    no_json_mode: HashSet<String>,
    discovered: Option<(Instant, Vec<String>)>,
}

impl RouterState {
    fn clear_all(&mut self) {
        self.cooldowns.clear();
        self.gone.clear();
        self.strikes.clear();
        self.ewma_ms.clear();
        self.calls.clear();
        self.errors.clear();
        self.no_thinking.clear();
        self.no_json_mode.clear();
        self.discovered = None;
    }

    fn sync_key(&mut self, key: &str) {
        let hash: [u8; 32] = Sha256::digest(key.as_bytes()).into();
        if self.key_hash != Some(hash) {
            self.clear_all();
            self.key_hash = Some(hash);
        }
    }

    fn is_cooling(&mut self, model: &str, now: Instant) -> bool {
        if let Some(&until) = self.cooldowns.get(model) {
            if now < until {
                return true;
            }
            self.cooldowns.remove(model);
            self.gone.remove(model);
        }
        false
    }

    fn record_success(&mut self, model: &str, latency_ms: f64) {
        let ms = latency_ms.max(0.0);
        self.strikes.remove(model);
        *self.calls.entry(model.to_owned()).or_insert(0) += 1;
        let next = match self.ewma_ms.get(model).copied() {
            Some(prev) => (EWMA_ALPHA * ms) + ((1.0 - EWMA_ALPHA) * prev),
            None => ms,
        };
        self.ewma_ms.insert(model.to_owned(), next);
    }

    fn cool_adaptive(&mut self, model: &str, kind: FailureKind, now: Instant) -> u64 {
        if kind == FailureKind::KeyRefused {
            return 0;
        }
        let strikes = {
            let entry = self.strikes.entry(model.to_owned()).or_insert(0);
            *entry += 1;
            *entry
        };
        *self.errors.entry(model.to_owned()).or_insert(0) += 1;

        if kind == FailureKind::Gone {
            self.cooldowns.insert(
                model.to_owned(),
                now + Duration::from_secs(GONE_COOLDOWN_SECS),
            );
            self.gone.insert(model.to_owned());
            return GONE_COOLDOWN_SECS;
        }

        let ladder = match kind {
            FailureKind::Quota => QUOTA_BACKOFF_SECS,
            FailureKind::Unavailable => UNAVAILABLE_BACKOFF_SECS,
            FailureKind::Unknown => UNKNOWN_BACKOFF_SECS,
            FailureKind::KeyRefused | FailureKind::Gone => unreachable!(),
        };
        let secs = ladder[(strikes - 1).min(ladder.len() - 1)];
        self.cooldowns
            .insert(model.to_owned(), now + Duration::from_secs(secs));
        self.gone.remove(model);
        secs
    }

    fn rank_healthy_rest_prefix(&self, ready: Vec<String>) -> Vec<String> {
        if ready.len() < 2 {
            return ready;
        }
        let split = ready
            .iter()
            .position(|m| m == LIVE_RUNG)
            .unwrap_or(ready.len());
        if split < 2 {
            return ready;
        }
        let (head, tail) = ready.split_at(split);
        let fastest = head
            .iter()
            .filter_map(|m| self.ewma_ms.get(m).copied())
            .filter(|v| *v > 0.0)
            .fold(f64::INFINITY, f64::min);
        if !fastest.is_finite() {
            return ready;
        }

        let mut fast_or_unknown = Vec::with_capacity(head.len());
        let mut sluggish: Vec<(f64, String)> = Vec::new();
        for m in head {
            if let Some(&ewma) = self.ewma_ms.get(m) {
                if ewma >= SLOW_RUNG_MIN_MS && ewma >= fastest * SLOW_RUNG_RATIO {
                    sluggish.push((ewma, m.clone()));
                    continue;
                }
            }
            fast_or_unknown.push(m.clone());
        }
        if sluggish.is_empty() {
            return ready;
        }
        sluggish.sort_by(|a, b| a.0.total_cmp(&b.0));
        fast_or_unknown.extend(sluggish.into_iter().map(|(_, m)| m));
        fast_or_unknown.extend(tail.iter().cloned());
        fast_or_unknown
    }

    fn usable_rungs(&mut self, ladder: &[String], now: Instant) -> Vec<String> {
        let ready: Vec<String> = ladder
            .iter()
            .filter(|m| !self.is_cooling(m, now))
            .cloned()
            .collect();
        if !ready.is_empty() {
            return self.rank_healthy_rest_prefix(ready);
        }
        // Every rung is resting: retry transient rungs soonest-expiring first,
        // keeping permanently gone models out unless nothing else exists.
        let mut passing: Vec<(Instant, String)> = ladder
            .iter()
            .filter(|m| !self.gone.contains(m.as_str()))
            .map(|m| (self.cooldowns.get(m).copied().unwrap_or(now), m.clone()))
            .collect();
        if !passing.is_empty() {
            passing.sort_by_key(|(until, _)| *until);
            return passing.into_iter().map(|(_, m)| m).collect();
        }
        ladder.to_vec()
    }
}

static STATE: LazyLock<Mutex<RouterState>> = LazyLock::new(|| Mutex::new(RouterState::default()));

/// Clear all cached Gemini cooldowns, latency metrics, and model lists.
pub fn clear_caches() {
    if let Ok(mut st) = STATE.lock() {
        st.clear_all();
    }
}

/// Build the ordered ladder for a tier, optionally prepending a user-preferred model.
pub fn build_ladder(tier: Tier, preferred: Option<&str>) -> Vec<String> {
    let base_ladder = match tier {
        Tier::Fast => FAST_LADDER,
        Tier::Smart => SMART_LADDER,
    };
    let mut out = Vec::with_capacity(base_ladder.len() + 1);
    if let Some(pref) = preferred.map(str::trim).filter(|s| !s.is_empty()) {
        out.push(pref.to_owned());
    }
    for &m in base_ladder {
        if !out.iter().any(|existing| existing == m) {
            out.push(m.to_owned());
        }
    }
    out
}

/// Infer the appropriate execution tier from the current trace purpose and payload.
pub fn infer_tier(purpose: &str, text: &str, image: Option<&str>, structured: bool) -> Tier {
    if image.is_some() {
        return Tier::Smart;
    }
    if matches!(purpose, "target" | "verify" | "test" | "route") {
        return Tier::Fast;
    }
    if structured && text.len() < 1500 && matches!(purpose, "pick" | "classify") {
        return Tier::Fast;
    }
    Tier::Smart
}

/// Determine the preferred lead model (if any) from Hover's current preferences.
pub fn preferred_model(p: &Prefs) -> Option<&str> {
    match p.vessel {
        Vessel::Carbon => Some("gemini-4-carbon"),
        Vessel::Gemini => {
            let m = p.gemini_model.trim();
            if m.is_empty() {
                None
            } else {
                Some(m)
            }
        }
        _ => None,
    }
}

fn classify_http_error(status: u16, body_lower: &str) -> FailureKind {
    if status == 401
        || body_lower.contains("api key not valid")
        || body_lower.contains("api_key_invalid")
        || body_lower.contains("api key expired")
        || body_lower.contains("invalid api key")
    {
        return FailureKind::KeyRefused;
    }
    if status == 429 || body_lower.contains("resource_exhausted") {
        return FailureKind::Quota;
    }
    if status == 404
        || status == 403
        || body_lower.contains("not_found")
        || body_lower.contains("not found")
        || body_lower.contains("is not supported")
        || body_lower.contains("permission")
    {
        return FailureKind::Gone;
    }
    if status == 503
        || status == 504
        || body_lower.contains("unavailable")
        || body_lower.contains("deadline_exceeded")
    {
        return FailureKind::Unavailable;
    }
    FailureKind::Unknown
}

fn classify_text_error(err: &str) -> FailureKind {
    let low = err.to_ascii_lowercase();
    if low.contains("api key not valid")
        || low.contains("api_key_invalid")
        || low.contains("api key expired")
        || low.contains("invalid api key")
        || low.contains("401")
    {
        FailureKind::KeyRefused
    } else if low.contains("429") || low.contains("resource_exhausted") || low.contains("quota") {
        FailureKind::Quota
    } else if low.contains("404")
        || low.contains("403")
        || low.contains("not found")
        || low.contains("is not supported")
        || low.contains("permission")
    {
        FailureKind::Gone
    } else if low.contains("503")
        || low.contains("504")
        || low.contains("unavailable")
        || low.contains("deadline")
        || low.contains("timed out")
        || low.contains("timeout")
        || low.contains("connect")
    {
        FailureKind::Unavailable
    } else {
        FailureKind::Unknown
    }
}

fn failure_note(kind: FailureKind) -> &'static str {
    match kind {
        FailureKind::KeyRefused => "invalid API key",
        FailureKind::Quota => "rate limited",
        FailureKind::Unavailable => "unavailable",
        FailureKind::Gone => "unsupported by key",
        FailureKind::Unknown => "request failed",
    }
}

enum RestAttempt {
    Ok(String),
    RetryWithoutThinking,
    RetryWithoutJsonMode,
    Fail(FailureKind, String),
}

#[allow(clippy::too_many_arguments)]
async fn rest_once(
    http: &Client,
    base_url: &str,
    key: &str,
    model: &str,
    text: &str,
    image: Option<&str>,
    structured: bool,
    use_thinking: bool,
    per_rung_timeout: Duration,
) -> RestAttempt {
    let mut parts = vec![json!({ "text": text })];
    if let Some(jpeg) = image {
        parts.push(json!({ "inlineData": { "mimeType": "image/jpeg", "data": jpeg } }));
    }
    let mut config = serde_json::Map::new();
    if use_thinking {
        config.insert("thinkingConfig".into(), json!({ "thinkingLevel": "LOW" }));
    }
    if structured {
        config.insert("responseMimeType".into(), json!("application/json"));
    }
    let body = if config.is_empty() {
        json!({ "contents": [{ "parts": parts }] })
    } else {
        json!({ "contents": [{ "parts": parts }], "generationConfig": Value::Object(config) })
    };

    let response = match http
        .post(format!("{base_url}/models/{model}:generateContent"))
        .timeout(per_rung_timeout)
        .header("x-goog-api-key", key)
        .json(&body)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let why = if e.is_timeout() {
                format!("{model} timed out")
            } else {
                format!("{model} could not connect")
            };
            return RestAttempt::Fail(FailureKind::Unavailable, why);
        }
    };

    let status = response.status();
    let bytes = match response.bytes().await {
        Ok(b) if b.len() <= MAX_RESPONSE_BYTES => b,
        Ok(_) => {
            return RestAttempt::Fail(FailureKind::Unknown, format!("{model} response too large"))
        }
        Err(_) => {
            return RestAttempt::Fail(
                FailureKind::Unavailable,
                format!("{model} incomplete reply"),
            )
        }
    };

    if !status.is_success() {
        // Inspect error body only for internal classification; never expose it.
        let lower = String::from_utf8_lossy(&bytes).to_ascii_lowercase();
        let code = status.as_u16();
        let kind = classify_http_error(code, &lower);
        if kind == FailureKind::KeyRefused {
            return RestAttempt::Fail(
                FailureKind::KeyRefused,
                "Google API key was rejected. Check your key in Connections.".to_owned(),
            );
        }
        if code == 400 && use_thinking {
            return RestAttempt::RetryWithoutThinking;
        }
        if code == 400 && structured {
            return RestAttempt::RetryWithoutJsonMode;
        }
        let msg = match kind {
            FailureKind::KeyRefused => unreachable!(),
            FailureKind::Quota => format!("{model} returned {status}. Rate limited"),
            FailureKind::Gone => format!("{model} is unavailable for this Google API key"),
            FailureKind::Unavailable => format!("{model} is temporarily unavailable ({status})"),
            FailureKind::Unknown => format!("{model} returned {status}"),
        };
        return RestAttempt::Fail(kind, msg);
    }

    let v: Value = match serde_json::from_slice(&bytes) {
        Ok(v) => v,
        Err(_) => {
            return RestAttempt::Fail(
                FailureKind::Unknown,
                format!("{model} returned invalid JSON"),
            )
        }
    };

    let candidate = &v["candidates"][0];
    if !candidate["finishReason"].is_null() && candidate["finishReason"] != "STOP" {
        return RestAttempt::Fail(
            FailureKind::Unknown,
            format!("{model} stopped before answering"),
        );
    }
    let Some(parts_arr) = candidate["content"]["parts"].as_array() else {
        return RestAttempt::Fail(FailureKind::Unknown, format!("{model} returned no content"));
    };
    let reply: String = parts_arr
        .iter()
        .filter(|s| s["thought"] != true)
        .filter_map(|s| s["text"].as_str())
        .collect();
    if reply.trim().is_empty() {
        return RestAttempt::Fail(FailureKind::Unknown, format!("{model} returned empty text"));
    }
    RestAttempt::Ok(reply)
}

#[allow(clippy::too_many_arguments)]
async fn rest_generate(
    state: &Mutex<RouterState>,
    http: &Client,
    base_url: &str,
    key: &str,
    model: &str,
    text: &str,
    image: Option<&str>,
    structured: bool,
    per_rung_timeout: Duration,
) -> std::result::Result<String, (FailureKind, String)> {
    let (mut use_thinking, mut use_json) = state
        .lock()
        .map(|st| {
            (
                !st.no_thinking.contains(model),
                structured && !st.no_json_mode.contains(model),
            )
        })
        .unwrap_or((true, structured));

    for _ in 0..3 {
        match rest_once(
            http,
            base_url,
            key,
            model,
            text,
            image,
            use_json,
            use_thinking,
            per_rung_timeout,
        )
        .await
        {
            RestAttempt::Ok(reply) => return Ok(reply),
            RestAttempt::RetryWithoutThinking => {
                use_thinking = false;
                if let Ok(mut st) = state.lock() {
                    st.no_thinking.insert(model.to_owned());
                }
            }
            RestAttempt::RetryWithoutJsonMode => {
                use_json = false;
                if let Ok(mut st) = state.lock() {
                    st.no_json_mode.insert(model.to_owned());
                }
            }
            RestAttempt::Fail(kind, msg) => return Err((kind, msg)),
        }
    }
    Err((
        FailureKind::Unknown,
        format!("{model} rejected this request"),
    ))
}

async fn live_turn_with_model(
    key: &str,
    live_model: &str,
    text: &str,
    image: Option<&str>,
    structured: bool,
    timeout: Duration,
) -> Result<String> {
    let mut req = LIVE_WS_URL.into_client_request()?;
    req.headers_mut().insert("x-goog-api-key", key.parse()?);
    let (mut ws, _) = tokio::time::timeout(
        Duration::from_secs(12),
        connect_async_with_config(req, None, true),
    )
    .await
    .context("Gemini Live connect timed out")?
    .context("Gemini Live connection failed")?;

    let system_text = if structured {
        format!("{ONE_SHOT_LIVE_SYSTEM}\nReturn strictly valid JSON only.")
    } else {
        ONE_SHOT_LIVE_SYSTEM.to_owned()
    };
    let setup_msg = json!({
        "setup": {
            "model": live_model,
            "generationConfig": {
                "responseModalities": ["AUDIO"]
            },
            "outputAudioTranscription": {},
            "systemInstruction": {
                "parts": [{ "text": system_text }]
            }
        }
    });
    ws.send(Message::Text(setup_msg.to_string().into())).await?;

    // Wait for setupComplete
    let setup_ok = tokio::time::timeout(Duration::from_secs(10), async {
        while let Some(frame) = ws.next().await {
            let msg = frame.context("Gemini Live setup stream failed")?;
            if let Message::Close(close) = msg {
                let code = close.as_ref().map(|c| u16::from(c.code)).unwrap_or(0);
                let reason = close
                    .as_ref()
                    .map(|c| c.reason.as_str())
                    .unwrap_or_default();
                bail!("Gemini Live closed during setup ({code} {reason})");
            }
            if !msg.is_text() && !msg.is_binary() {
                continue;
            }
            let reply: Value = serde_json::from_slice(&msg.into_data())?;
            if reply.get("setupComplete").is_some() {
                return Ok(());
            }
            if let Some(err) = reply.get("error") {
                let code = err["code"].as_i64().unwrap_or(0);
                let msg = err["message"].as_str().unwrap_or("setup error");
                bail!("Gemini Live setup failed ({code} {msg})");
            }
        }
        bail!("Gemini Live closed before setupComplete")
    })
    .await
    .context("Gemini Live setup timed out")?;
    setup_ok?;

    // Send user turn
    let mut parts = vec![json!({ "text": text })];
    if let Some(jpeg) = image {
        parts.push(json!({ "inlineData": { "mimeType": "image/jpeg", "data": jpeg } }));
    }
    let turn_msg = json!({
        "clientContent": {
            "turns": [{ "role": "user", "parts": parts }],
            "turnComplete": true
        }
    });
    ws.send(Message::Text(turn_msg.to_string().into())).await?;

    // Drain outputAudioTranscription chunks until turnComplete
    let mut chunks = String::new();
    let drain_res = tokio::time::timeout(timeout, async {
        while let Some(frame) = ws.next().await {
            let msg = frame.context("Gemini Live stream error")?;
            if let Message::Close(close) = msg {
                if !chunks.trim().is_empty() {
                    break;
                }
                let code = close.as_ref().map(|c| u16::from(c.code)).unwrap_or(0);
                let reason = close
                    .as_ref()
                    .map(|c| c.reason.as_str())
                    .unwrap_or_default();
                bail!("Gemini Live closed ({code} {reason})");
            }
            if !msg.is_text() && !msg.is_binary() {
                continue;
            }
            let Ok(v) = serde_json::from_slice::<Value>(&msg.into_data()) else {
                continue;
            };
            if let Some(err) = v.get("error") {
                let code = err["code"].as_i64().unwrap_or(0);
                let emsg = err["message"].as_str().unwrap_or("live error");
                bail!("Gemini Live error ({code} {emsg})");
            }
            if let Some(sc) = v.get("serverContent") {
                if let Some(t) = sc["outputTranscription"]["text"].as_str() {
                    chunks.push_str(t);
                }
                if sc["turnComplete"] == true {
                    break;
                }
            }
        }
        Ok::<(), anyhow::Error>(())
    })
    .await;

    // Brief trailing drain: outputTranscription can trail turnComplete by a beat.
    if drain_res.is_ok() {
        let _ = tokio::time::timeout(Duration::from_millis(1200), async {
            while let Some(Ok(msg)) = ws.next().await {
                if !msg.is_text() && !msg.is_binary() {
                    break;
                }
                if let Ok(v) = serde_json::from_slice::<Value>(&msg.into_data()) {
                    if let Some(t) = v["serverContent"]["outputTranscription"]["text"].as_str() {
                        chunks.push_str(t);
                    }
                }
            }
        })
        .await;
    }

    let _ = ws.close(None).await;
    drain_res.context("Gemini Live turn timed out")??;
    let out = chunks.trim().to_owned();
    ensure!(!out.is_empty(), "Gemini Live returned empty transcription");
    Ok(out)
}

async fn live_generate(
    key: &str,
    text: &str,
    image: Option<&str>,
    structured: bool,
    timeout: Duration,
) -> std::result::Result<(String, &'static str), (FailureKind, String)> {
    let _permit = match tokio::time::timeout(LIVE_SLOT_WAIT, LIVE_SLOTS.acquire()).await {
        Ok(Ok(permit)) => permit,
        _ => {
            return Err((
                FailureKind::Unavailable,
                "Gemini Live slots busy — reserved for voice".to_owned(),
            ))
        }
    };

    let mut last_err = (
        FailureKind::Unavailable,
        "Gemini Live unavailable".to_owned(),
    );
    for &model in LIVE_ONE_SHOT_MODELS {
        match live_turn_with_model(key, model, text, image, structured, timeout).await {
            Ok(reply) => return Ok((reply, model)),
            Err(e) => {
                let msg = e.to_string();
                let kind = classify_text_error(&msg);
                last_err = (kind, msg);
                if kind == FailureKind::KeyRefused {
                    return Err(last_err);
                }
            }
        }
    }
    Err(last_err)
}

/// Execute a generation through the unified Gemini ladder.
/// Returns `(reply_text, model_used)`.
pub async fn generate(
    http: &Client,
    k: &Keys,
    p: &Prefs,
    tier: Tier,
    text: &str,
    image: Option<&str>,
    structured: bool,
) -> Result<(String, String)> {
    let key = k.need("google")?;
    let base_url = base();
    let preferred = preferred_model(p);
    generate_with_base(
        &STATE, http, base_url, key, tier, preferred, text, image, structured,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn generate_with_base(
    state: &Mutex<RouterState>,
    http: &Client,
    base_url: &str,
    key: &str,
    tier: Tier,
    preferred: Option<&str>,
    text: &str,
    image: Option<&str>,
    structured: bool,
) -> Result<(String, String)> {
    let ladder = build_ladder(tier, preferred);
    let now = Instant::now();
    let tried = {
        let mut st = state.lock().unwrap();
        st.sync_key(key);
        st.usable_rungs(&ladder, now)
    };

    let heavy = image.is_some() || text.len() > 8000;
    let per_rung_timeout = Duration::from_secs(if heavy { 30 } else { 15 });
    let overall_deadline = Instant::now() + Duration::from_secs(if heavy { 90 } else { 45 });
    let is_loopback = base_url.starts_with("http://127.0.0.1:");

    let mut last_error: Option<String> = None;

    for rung in tried {
        if Instant::now() > overall_deadline {
            crate::trace::fallback("executor", "gemini ladder deadline reached");
            break;
        }
        if rung == LIVE_RUNG && is_loopback {
            continue;
        }

        let started = Instant::now();
        let outcome = if rung == LIVE_RUNG {
            live_generate(key, text, image, structured, per_rung_timeout)
                .await
                .map(|(reply, live_model)| (reply, live_model.to_owned()))
        } else {
            rest_generate(
                state,
                http,
                base_url,
                key,
                &rung,
                text,
                image,
                structured,
                per_rung_timeout,
            )
            .await
            .map(|reply| (reply, rung.clone()))
        };

        match outcome {
            Ok((reply, model_used)) => {
                let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
                if let Ok(mut st) = state.lock() {
                    st.record_success(&rung, elapsed_ms);
                }
                return Ok((reply, model_used));
            }
            Err((kind, msg)) => {
                if kind == FailureKind::KeyRefused {
                    return Err(anyhow!(msg));
                }
                if let Ok(mut st) = state.lock() {
                    st.cool_adaptive(&rung, kind, Instant::now());
                }
                crate::trace::fallback("executor", &format!("{rung}: {}", failure_note(kind)));
                last_error = Some(msg);
            }
        }
    }

    Err(anyhow!(
        "{}",
        last_error.unwrap_or_else(|| {
            "All Gemini models are currently unavailable or rate limited. Try again shortly."
                .to_owned()
        })
    ))
}

fn is_execution_text_model(id: &str) -> bool {
    let low = id.to_ascii_lowercase();
    if !low.starts_with("gemini-") {
        return false;
    }
    const EXCLUDED: &[&str] = &[
        "embedding",
        "imagen",
        "veo",
        "aqa",
        "tts",
        "audio",
        "robotics",
        "live",
        "decision",
        "nano-banana",
        "vision",
        "computer-use",
    ];
    !EXCLUDED.iter().any(|tag| low.contains(tag))
}

fn model_priority(id: &str) -> (usize, String) {
    if let Some(pos) = SMART_LADDER.iter().position(|&m| m == id) {
        return (pos, id.to_owned());
    }
    if let Some(pos) = FAST_LADDER.iter().position(|&m| m == id) {
        return (SMART_LADDER.len() + pos, id.to_owned());
    }
    (SMART_LADDER.len() + FAST_LADDER.len() + 1, id.to_owned())
}

/// Discover `generateContent`-capable Gemini models available to this Google API key.
pub async fn list_models(http: &Client, k: &Keys, force: bool) -> Result<Vec<String>> {
    let key = k.need("google")?;
    list_models_with_base(&STATE, http, base(), key, force).await
}

async fn list_models_with_base(
    state: &Mutex<RouterState>,
    http: &Client,
    base_url: &str,
    key: &str,
    force: bool,
) -> Result<Vec<String>> {
    {
        let mut st = state.lock().unwrap();
        st.sync_key(key);
        if !force {
            if let Some((at, ref cached)) = st.discovered {
                if at.elapsed() < Duration::from_secs(MODEL_LIST_TTL_SECS) {
                    return Ok(cached.clone());
                }
            }
        }
    }

    let response = http
        .get(format!("{base_url}/models?pageSize=200"))
        .timeout(Duration::from_secs(12))
        .header("x-goog-api-key", key)
        .send()
        .await
        .map_err(|e| {
            anyhow!(
                "Google AI {}",
                if e.is_timeout() {
                    "timed out"
                } else {
                    "could not connect"
                }
            )
        })?;

    let status = response.status();
    if !status.is_success() {
        let why = match status.as_u16() {
            401 | 403 => "Check your Google API key in Connections",
            429 => "Rate limited, try again later",
            _ => "Could not list Gemini models",
        };
        bail!("Google AI returned {status}. {why}");
    }

    let bytes = response.bytes().await.context("Incomplete model list")?;
    ensure!(bytes.len() <= MAX_RESPONSE_BYTES, "Model list too large");
    let v: Value = serde_json::from_slice(&bytes).context("Invalid model list JSON")?;

    let mut models: Vec<String> = v["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| {
            m["supportedGenerationMethods"]
                .as_array()
                .is_some_and(|methods| methods.iter().any(|x| x == "generateContent"))
        })
        .filter_map(|m| m["name"].as_str())
        .map(|name| name.strip_prefix("models/").unwrap_or(name))
        .filter(|id| is_execution_text_model(id))
        .map(str::to_owned)
        .collect();

    models.sort_by(|a, b| {
        let pa = model_priority(a);
        let pb = model_priority(b);
        pa.0.cmp(&pb.0).then_with(|| pb.1.cmp(&pa.1))
    });
    models.dedup();

    if let Ok(mut st) = state.lock() {
        st.discovered = Some((Instant::now(), models.clone()));
    }
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        extract::Path,
        http::StatusCode,
        routing::{get, post},
        Json, Router,
    };
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[test]
    fn adaptive_backoff_escalates_and_resets_on_success() {
        let mut st = RouterState::default();
        let now = Instant::now();

        let s1 = st.cool_adaptive("m-fast", FailureKind::Quota, now);
        let s2 = st.cool_adaptive("m-fast", FailureKind::Quota, now);
        let s3 = st.cool_adaptive("m-fast", FailureKind::Quota, now);
        let s4 = st.cool_adaptive("m-fast", FailureKind::Quota, now);
        let s5 = st.cool_adaptive("m-fast", FailureKind::Quota, now);
        assert_eq!((s1, s2, s3, s4, s5), (60, 120, 300, 600, 600));

        // Success clears consecutive strikes
        st.record_success("m-fast", 420.0);
        assert_eq!(st.cool_adaptive("m-fast", FailureKind::Quota, now), 60);

        // Unavailable escalates separately
        let u1 = st.cool_adaptive("m-unavail", FailureKind::Unavailable, now);
        let u2 = st.cool_adaptive("m-unavail", FailureKind::Unavailable, now);
        assert_eq!((u1, u2), (60, 180));

        // Gone sets 6-hour cooldown and marks gone
        let g = st.cool_adaptive("m-gone", FailureKind::Gone, now);
        assert_eq!(g, GONE_COOLDOWN_SECS);
        assert!(st.gone.contains("m-gone"));
    }

    #[test]
    fn ewma_ranking_demotes_sluggish_rest_rung_without_promoting_live() {
        let mut st = RouterState::default();
        let now = Instant::now();
        let ladder: Vec<String> = ["rest-a", "rest-b", "rest-c", LIVE_RUNG, "rest-d"]
            .into_iter()
            .map(String::from)
            .collect();

        // Unmeasured: exact configured order preserved
        assert_eq!(st.usable_rungs(&ladder, now), ladder);

        // rest-a becomes sluggish (3500 ms) while rest-b is fast (500 ms)
        st.record_success("rest-a", 3500.0);
        st.record_success("rest-b", 500.0);
        let ranked = st.usable_rungs(&ladder, now);
        assert_eq!(ranked[0], "rest-b");
        assert!(
            ranked.iter().position(|m| m == "rest-a").unwrap()
                < ranked.iter().position(|m| m == LIVE_RUNG).unwrap()
        );
        assert_eq!(ranked.last().unwrap(), "rest-d");

        // LIVE stays behind healthy REST rungs even if LIVE is fast
        st.record_success(LIVE_RUNG, 100.0);
        let ranked2 = st.usable_rungs(&ladder, now);
        assert!(
            ranked2.iter().position(|m| m == LIVE_RUNG).unwrap()
                > ranked2.iter().position(|m| m == "rest-a").unwrap()
        );
    }

    #[test]
    fn key_change_invalidates_cooldowns_and_ewma() {
        let mut st = RouterState::default();
        let now = Instant::now();
        st.sync_key("key-alpha");
        st.cool_adaptive("gemini-3.5-flash", FailureKind::Quota, now);
        st.record_success("gemini-3.5-flash-lite", 500.0);
        assert!(st.is_cooling("gemini-3.5-flash", now));

        // Same key keeps state
        st.sync_key("key-alpha");
        assert!(st.is_cooling("gemini-3.5-flash", now));

        // New key resets everything
        st.sync_key("key-beta");
        assert!(!st.is_cooling("gemini-3.5-flash", now));
        assert!(st.ewma_ms.is_empty());
    }

    #[test]
    fn build_ladder_honors_preferred_model_without_duplicates() {
        let l1 = build_ladder(Tier::Smart, Some("gemini-4-carbon"));
        assert_eq!(l1[0], "gemini-4-carbon");
        assert_eq!(l1[1], SMART_LADDER[0]);

        let l2 = build_ladder(Tier::Smart, Some("gemini-3.8-flash"));
        assert_eq!(l2[0], "gemini-3.8-flash");
        assert_eq!(
            l2.iter()
                .filter(|m| m.as_str() == "gemini-3.8-flash")
                .count(),
            1
        );
    }

    async fn spawn_mock(app: Router) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://127.0.0.1:{}", addr.port())
    }

    #[tokio::test]
    async fn ladder_falls_through_429_404_and_retries_400_thinking_config() {
        let state = Mutex::new(RouterState::default());
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_ref = calls.clone();

        let app = Router::new().route(
            "/models/{model_action}",
            post(move |Path(model_action): Path<String>, Json(body): Json<Value>| {
                let calls = calls_ref.clone();
                async move {
                    calls.fetch_add(1, Ordering::SeqCst);
                    let model = model_action
                        .strip_suffix(":generateContent")
                        .unwrap_or(&model_action);
                    match model {
                        "gemini-3.5-flash" => (
                            StatusCode::TOO_MANY_REQUESTS,
                            Json(json!({"error":{"status":"RESOURCE_EXHAUSTED"}})),
                        ),
                        "gemini-3.8-flash" => (
                            StatusCode::NOT_FOUND,
                            Json(json!({"error":{"status":"NOT_FOUND"}})),
                        ),
                        "gemini-3.6-flash" => {
                            if body["generationConfig"].get("thinkingConfig").is_some() {
                                (
                                    StatusCode::BAD_REQUEST,
                                    Json(json!({"error":{"message":"thinkingConfig not supported"}})),
                                )
                            } else {
                                (
                                    StatusCode::OK,
                                    Json(json!({
                                        "candidates":[{
                                            "finishReason":"STOP",
                                            "content":{"parts":[{"text":"READY"}]}
                                        }]
                                    })),
                                )
                            }
                        }
                        _ => (
                            StatusCode::INTERNAL_SERVER_ERROR,
                            Json(json!({"error":{"message":"unexpected"}})),
                        ),
                    }
                }
            }),
        );

        let base_url = spawn_mock(app).await;
        let http = crate::settings::http();
        let (reply, used) = generate_with_base(
            &state,
            &http,
            &base_url,
            "test-key-fallthrough",
            Tier::Smart,
            None,
            "Reply READY",
            None,
            false,
        )
        .await
        .unwrap();

        assert_eq!(reply, "READY");
        assert_eq!(used, "gemini-3.6-flash");
        // 1 (429) + 1 (404) + 1 (400 w/ thinkingConfig) + 1 (200 w/o thinkingConfig)
        assert_eq!(calls.load(Ordering::SeqCst), 4);
    }

    #[tokio::test]
    async fn key_error_aborts_ladder_immediately() {
        let state = Mutex::new(RouterState::default());
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_ref = calls.clone();

        let app = Router::new().route(
            "/models/{model_action}",
            post(move || {
                let calls = calls_ref.clone();
                async move {
                    calls.fetch_add(1, Ordering::SeqCst);
                    (
                        StatusCode::BAD_REQUEST,
                        Json(json!({"error":{"message":"API key not valid. Please pass a valid API key."}})),
                    )
                }
            }),
        );

        let base_url = spawn_mock(app).await;
        let http = crate::settings::http();
        let err = generate_with_base(
            &state,
            &http,
            &base_url,
            "bad-key-400",
            Tier::Fast,
            None,
            "hi",
            None,
            false,
        )
        .await
        .unwrap_err();
        assert!(err.to_string().contains("Google API key was rejected"));
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn list_models_filters_and_sorts_generate_content_models() {
        let state = Mutex::new(RouterState::default());
        let app = Router::new().route(
            "/models",
            get(|| async {
                Json(json!({
                    "models": [
                        {"name": "models/gemini-embedding-001", "supportedGenerationMethods": ["embedContent"]},
                        {"name": "models/imagen-3.0", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-2.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-3.5-flash", "supportedGenerationMethods": ["generateContent"]},
                        {"name": "models/gemini-live-1", "supportedGenerationMethods": ["bidiGenerateContent"]},
                        {"name": "models/gemini-2.5-pro", "supportedGenerationMethods": ["generateContent"]}
                    ]
                }))
            }),
        );
        let base_url = spawn_mock(app).await;
        let http = crate::settings::http();
        let list = list_models_with_base(&state, &http, &base_url, "list-test-key", true)
            .await
            .unwrap();
        assert_eq!(
            list,
            vec![
                "gemini-3.5-flash",
                "gemini-2.5-pro",
                "gemini-2.5-flash-lite"
            ]
        );
    }
}
