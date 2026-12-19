# Mark's Guide to Reverse Engineering Almost Any AI Product

Every time a major lab drops a flashy demo, there is less software moat left than the launch video makes it look. You do not need to wait on a waitlist, upgrade to a $200/month tier, or get locked into one vendor's model to get 80% or more of the value in a version tailored to your own stack.

This guide captures the exact 6-step playbook Mark walked through while building **Hover** (an open-source, voice-first desktop assistant inspired by OpenAI Skydive), plus copy-ready prompts you can paste straight into Claude Code, Codex, or Gemini/Antigravity.

---

## The 6-Step Playbook

### Step 1: Wait 24 to 48 hours, then deconstruct the shiny demo

When a new AI feature launches, resist starting from a blank screen in hour one.

1. **Wait 1 to 2 days** while the first wave of open-source rebuilds lands on GitHub.
2. **Capture the official demo video or key frames** and feed them to Claude, Codex, or Gemini (or compare plans from all three).
3. **Break the product into piece-parts**, not a monolith. Ask what each layer is actually responsible for:
   - Screen observation (accessibility tree vs OCR vs video frames)
   - Fast decision or routing layer (selecting a target and checking risk)
   - Planning brain (multi-step reasoning and text answers)
   - Voice layer (real-time full-duplex audio vs turn-based TTS)
   - Structured tools (search, scraping, calendar, email, local files)
   - Guardrails (human pause, kill switch, approval cards, private-window blocking)

**Key insight:** Most "magic" launches are a clean orchestration of 4 to 6 commodity pieces plus one smart UX loop.

### Step 2: Mine community gaps and cherry-pick open-source repos

Once you have a piece-part map, do two quick searches:

1. **Ask Grok or search X/Reddit/GitHub issues** for what real users wish the official product did differently (for Skydive, the top gaps were Windows/Linux support, bring-your-own AI subscriptions, granular desktop privacy like Incognito blocking, two-way live voice, and reusable workflow memory).
2. **Audit the early open-source wave** instead of reinventing solved plumbing. For Hover, Mark had Grok inspect six open-source repos from the first wave (snapshot from December 16, 2026) and cherry-pick the strongest architectural ideas:

| Repository | Language | Notable ideas studied (Dec 16, 2026 snapshot) |
| --- | --- | --- |
| [walidboulanouar/freefall](https://github.com/walidboulanouar/freefall) | Python | Split fast decision model from main planner; voice + screen macOS agent. |
| [saadkamal/opensky](https://github.com/saadkamal/opensky) | JavaScript | Cross-platform desktop framing; offline Ollama + Whisper path; Codex / Gemini Live options. |
| [EschatiaLabs/localdive](https://github.com/EschatiaLabs/localdive) | Python | Fully local modular split (listener, decision model, pointer/clicker, voice, LLM). |
| [icodehq/icode-dive](https://github.com/icodehq/icode-dive) | Go | Floating command bar + unified console + target-anchored confirmation pill; bridges voice to coding agents. |
| [lymvista/DeskDive](https://github.com/lymvista/DeskDive) | Rust | Native Rust performance, click-through HUD exclusion, emergency stop latency, stdio MCP server. |
| [Valen-Team/open-skydive](https://github.com/Valen-Team/open-skydive) | JavaScript | Local ASR, OCR targeting, and step-by-step click approval. |

*(Always review third-party repos yourself before installing or copying code, and respect each project's license.)*

### Step 3: Build modularly and pick the path of least resistance

Never hard-code one vendor into the center of your app. Keep every layer behind a clean interface so you can attach, detach, or swap any model or service in minutes.

Just as important: **stop using browser clicking for tasks that already have a CLI, API, or MCP server.**

| Task type | Slow, expensive way | Path of least resistance |
| --- | --- | --- |
| Deep web research | Click Google results, dismiss cookie banners, scroll pages | **Firecrawl** (scrapes clean pages and specialized datasets straight into a Research tab) |
| Live flights, weather, docs, CRM | Burn vision tokens clicking a web form | **Dedicated CLI or MCP server** (structured JSON in one call) |
| Gmail and Calendar | Click around browser tabs | **Google Workspace CLI (`gws`)** with explicit OAuth read scopes |
| Native desktop UI without an API | No CLI exists | **Accessibility tree + fast decision model + native guardrails** |

### Step 4: Bring your own subscriptions safely (without paying double)

One of the biggest hidden costs of closed AI tools is paying for duplicate inference when you already pay for ChatGPT, Claude, or Google AI plans.

1. **Study proven open-source CLI bridges:** Point Claude Code, Codex, or Gemini at open-source apps like **T3 Code** or **Orca** to see how they wrap official vendor CLIs (`codex`, `claude`, `agy`) safely.
2. **Never scrape or copy private credential files.** Invoke the vendor's own CLI under the user's own sign-in with tools/file access disabled and a clean environment. (Always respect each provider's current terms of service; when in doubt, switch to an API key or a local model.)
3. **Go deep on credits you already own:** If you are on a Google AI plan that includes monthly cloud credits, you can allocate those toward Gemini Live, Decision 2, or Nano Banana Studio image generation.
4. **Always keep an escape hatch:** Support OpenAI/Anthropic/OpenRouter-compatible API endpoints plus local loopback servers (Ollama / LM Studio) with a **Device only** toggle.

### Step 5: Wire fast specialized layers from official docs onto one shared tool rail

Instead of letting your coding agent guess outdated API shapes from memory:

1. **Point your AI directly at each service's current official docs** (Google Decisions API, Fish Agent SDK, Firecrawl API, Gemini Live API).
2. **Pair fast specialized layers so the experience feels instant:**
   - **Click and safety judge:** Google's **Gemini Decision 2** (`gemini-decision-2`) does not generate output tokens. It answers 5 typed questions in a single prefill pass (~150 ms documented latency, $0.10 per 1M input tokens): target match, destructive/external risk, prompt-injection check, previous-step verification, and match clarity. Your heavy main model only wakes up when you need planning or a written answer.
   - **Full-duplex voice:** Use a real-time full-duplex layer like **Fish Audio Live 3** (via Fish Agent, ~186 ms decision latency per Fish Audio) or **Gemini Live Duplex** so the assistant listens while it speaks and handles mid-sentence cut-ins instead of acting like a walkie-talkie.
3. **Share one tool rail between voice and text:** Whatever your assistant can do when you type (open tabs, click, save a workflow, run Firecrawl research, generate/edit in Studio), expose the exact same native tools to the voice session.
4. **Add workflow memory:** When a multi-step task succeeds twice, offer to save a distilled blueprint of the working steps so the assistant does not rediscover the entire sequence from scratch next time.

### Step 6: Test voice and multi-turn flows autonomously while you are away

The hardest part of any voice-driven desktop agent is handoff quality: audio to text, interruptions, tool calls firing mid-sentence, and multi-turn state. Do not sit at your desk repeating the same test sentences 40 times.

Use Mark's **speaker-to-mic simulated user loop**: have your coding agent speak scripted and adversarial user turns out of your computer speakers into your microphone while watching the app's backend logs, catching misfired tool calls, fixing code, and re-running automatically.

See the complete step-by-step recipe and copy-ready prompt in [docs/VOICE-TESTING-PLAYBOOK.md](VOICE-TESTING-PLAYBOOK.md).

---

## Copy-Ready Prompts

### Prompt 1: Demo Deconstruction and Piece-Part Architecture Plan

Paste this into Claude Code, Codex, or Gemini along with a link, transcript, or key screenshots of any product demo you want to rebuild:

```text
I want to reverse-engineer the core value of [PRODUCT NAME] into a clean, modular, open-source app I own.

Here is the demo material (video transcript, screenshots, or feature list):
[PASTE DEMO DETAILS]

Do the following in order:
1. Break the demo into independent piece-parts (input/capture, fast routing or decision layer, main reasoning model, voice layer, external tools/APIs, local memory, and safety guardrails).
2. For each piece-part, recommend the path of least resistance: tell me which actions should use a CLI, API, or MCP server instead of slow UI/browser clicking.
3. Flag the 3 to 5 features users typically complain are missing in the official release (cross-platform support, bring-your-own subscription/API/local model, privacy controls, workflow memory).
4. Propose a modular architecture where every AI provider, voice engine, and tool can be swapped without rewriting the core loop.
5. Output a phased build plan with a concrete verification test for each phase. Do not write code yet.
```

### Prompt 2: Cherry-Pick From Early Open-Source Repos

```text
Inspect these open-source repositories that rebuild [PRODUCT NAME]:
[PASTE 3 TO 6 GITHUB REPO URLS]

Create a comparison matrix covering:
1. Language, runtime, and platform support (macOS, Windows, Linux).
2. How each repo handles screen reading, targeting, latency, and safety approvals.
3. Which 1 or 2 architectural ideas are worth adapting from each repo (and what complexity or risks to avoid).
4. License constraints to respect if we reference or build on any patterns.

Then update our build plan to incorporate the strongest ideas cleanly without bloating the architecture.
```

### Prompt 3: Wire a Service From Official Docs Onto One Shared Tool Rail

```text
Read the official documentation for [SERVICE NAME, e.g., Gemini Decision 2 / Fish Agent Live 3 / Firecrawl] at [DOCS URL OR LOCAL FILE].

Wire it into our app as a swappable adapter behind a clean interface:
1. Keep all credentials in OS keychain/credential manager or ~/.env (never hardcoded, never logged, never committed).
2. Add a graceful fallback if the key is missing, rate-limited, or disabled in offline/Device-only mode.
3. Expose the exact same tool schema to both typed chat and voice sessions so voice and text have parity.
4. Add an automated test with a local mock server so we can verify error handling and timeouts without spending API credits.
```

### Prompt 4: Extend Hover With Your Own Feature

Open Hover's repo in Claude Code, Codex, or Antigravity (`agy`) and paste:

```text
Read README.md, INTEGRATIONS.md, and docs/DECISION-2.md to understand Hover's architecture and native Rust safety gate (src-rust/src/guard.rs).

I want to add this feature to my personal build of Hover:
[DESCRIBE YOUR FEATURE, e.g., a dedicated Notion CLI tool / Slack draft-only helper / custom daily briefing workflow]

Requirements:
1. Follow the path of least resistance: prefer a CLI, API, or MCP tool over GUI clicking whenever possible.
2. Route any external or destructive action through Hover's existing Safety mode approval gate.
3. Expose the feature to both typed prompts and voice tool calls.
4. Keep existing tests green (`npm run build`, `npm test`, `cargo test --manifest-path src-rust/Cargo.toml --locked`, and `npm run check:claims`).
```
