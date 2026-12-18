# Changelog

All notable changes to Hover are documented here.

## [0.8.10] - 2026-12-18

### Initial Open-Source Release
- Floating desktop command bar and multi-window Tauri v2 console (`widget`, `console`, `overlay`, `confirm`) for macOS and Windows.
- Native Rust policy gate (`guard.rs`), double-Escape hardware kill switch, physical takeover pause, and single-action 45-second approval cards.
- Independent Execution Model, Voice, and Decision 2 target-selection routing across Codex CLI, Claude Code, OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama/LM Studio loopback servers, and custom HTTPS endpoints.
- Live voice support for Fish Audio Realtime (with in-place voice switching and single spoken receipts), Fish Audio Live 3, Gemini Live 1, Gemini Live Duplex 1, and Gemini 4 Live.
- Built-in Firecrawl Research tables and safe CSV/TSV/JSON/NDJSON exports, Studio image generation/editing, SQLite + FTS5 local Memory and saved Workflows, Code diff proposals, and optional Google Workspace mail/calendar tools.
- Loopback-only MCP server (stdio relay + Streamable HTTP) and Manifest V3 Browser Guard extension.

### Hardening and Polish in Open-Source Export
- Fixed all 7 `cargo clippy --all-targets -- -D warnings` errors and `--no-default-features` warnings.
- Added strict RFC 5322 `Message-ID` / thread validation for Workspace reply drafts, SSRF host blocking for remote compatible endpoints, defense-in-depth URL validation in platform drivers, and agent-loop guard scoring when Decision 2 is disabled.
- Enabled OS capture protection on Hover windows by default (opt-out via `HOVER_ALLOW_CAPTURE=1`).
- Added voice session write timeouts, WebSocket ping keepalives, 5-minute idle and 30-minute hard duration billing safeguards, dedicated audio vs control channels, and barge-in tool cancellation.
- Fixed Windows drag-and-drop release coordinates, COM STA handling, hook cleanup, and `launch_info_auto`.
- Fixed frontend muted Duplex startup, startup IPC race, `protect()` button state handling, TTS receipt timeout fallback, and `#code-job` keyboard focus ring.
- Optimized Browser Guard (`requestIdleCallback`, 400 ms debounce, open Shadow DOM traversal, removed 2 MB false-positive DoS), pruned 32 unused Phosphor icons, trimmed unused Cargo features, and set `autobins = false`.
