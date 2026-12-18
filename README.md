# Hover

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-macOS%2014%2B%20%7C%20Windows-lightgrey.svg)](#build-and-package)
[![Built with Tauri v2 + Rust](https://img.shields.io/badge/Stack-Tauri%20v2%20%2B%20Rust-orange.svg)](#architecture)

**Hover** is an open-source, floating voice and desktop controller for macOS and Windows. Type in the translucent top bar, talk in a live full-duplex voice session, run web research, generate and edit images in Studio, save repeatable workflows to local memory, or connect external MCP clients, all behind a native Rust safety gate and a hardware kill switch.

[Quickstart](#quickstart) · [Architecture](#architecture) · [Features](#features) · [Providers and Voice](#providers-and-voice) · [Safety Model](#safety-model) · [MCP and Browser Guard](#mcp-and-browser-guard) · [Build and Package](#build-and-package) · [Security](SECURITY.md)

---

## Why Hover

- **Native Rust Safety Boundary:** Every desktop click, keystroke, launch, and shortcut passes through a local policy gate ([guard.rs](src-rust/src/guard.rs)) before OS input is dispatched. Protected windows, password fields, private browsers, and prompt-injection regions are blocked locally.
- **Hardware Takeover and Kill Switch:** Move your mouse or type to pause desktop control immediately. Press **Escape twice within 480 ms** for an emergency stop that cancels pending actions and closes live voice sessions.
- **Decoupled Model, Voice, and Target Selection:** Mix and match your execution model (Codex/ChatGPT CLI, Claude Code, OpenAI, Anthropic, Gemini, OpenRouter, Ollama/LM Studio, or any compatible HTTPS endpoint), live voice service (Fish Audio Realtime, Fish Live 3, Gemini Live 1, Gemini Live Duplex 1, Gemini 4 Live, or Text only), and optional Gemini Decision 2 target scoring independently.
- **Local-First Memory, Workflows, and Tools:** SQLite + FTS5 memory, saved multi-step workflows, Firecrawl structured research tables with safe CSV/TSV/JSON/NDJSON exports, built-in Studio image generation and local editing, Code diff proposals, and opt-in Google Workspace mail/calendar tools.
- **Loopback MCP Bridge + Browser Guard:** Expose a scoped, loopback-only MCP server (`stdio` relay and Streamable HTTP) to Claude Code, Codex, or VS Code, paired with a Manifest V3 Chromium extension that scans DOM text, comments, and Shadow DOM for hidden prompt injections.

---

## Architecture

```mermaid
flowchart TB
    subgraph UI["Tauri v2 Multi-Window UI (public/)"]
        W["Floating Widget Bar"]
        C["Console (Session, Research, Studio, Memory, Code, Connections)"]
        A["Single-Action Approval Card (45s TTL)"]
        O["Target Overlay"]
    end

    subgraph Core["Rust Backend (src-rust/src/)"]
        S["shell.rs (Label-Gated IPC, Tray, Shortcuts, Windows)"]
        E["engine.rs (Task Router, Agent Loop, Workflows, Retail/Browser)"]
        G["guard.rs (Native Policy Gate, Injection & Takeover Interlock)"]
        V["voice.rs + realtime.rs + duplex.rs (Audio & Control Channels)"]
        M["store.rs (SQLite + FTS5 Memory, Workflows, Action Journal)"]
        B["bridge.rs + mcp.rs (127.0.0.1 Loopback MCP & Guard Server)"]
    end

    subgraph OS["OS Drivers"]
        MAC["macOS (Accessibility, ScreenCaptureKit, AppKit, AVAudioEngine)"]
        WIN["Windows (UI Automation, DXGI, Win32 SendInput, Credential Manager)"]
    end

    subgraph Ext["External Providers & Clients"]
        LLM["Execution Models (Codex, Claude, OpenAI, Anthropic, Gemini, Ollama)"]
        VOICE["Live Voice (Fish Realtime / Live 3, Gemini Live / Duplex)"]
        FC["Firecrawl Research & Google Studio"]
        MCP["MCP Clients (Claude Code, Codex, VS Code) & Browser Guard MV3"]
    end

    UI <--> S
    S --> E
    S --> V
    E --> G
    V --> E
    G --> OS
    E --> M
    E --> LLM
    E --> FC
    V --> VOICE
    MCP <--> B
    B --> E
```

---

## Quickstart

### Prerequisites

- **Node.js 24+** (`npm`)
- **Rust stable toolchain** (`rustup`, `cargo`, `rustfmt`, `clippy`)
- **macOS 14+:** Xcode Command Line Tools (`xcode-select --install`) and Python 3.12+
- **Windows:** MSVC C++ Build Tools, Windows SDK, and WebView2 Runtime

### Run From Source

```sh
git clone https://github.com/promptadvisers/hover.git
cd hover
npm ci --ignore-scripts --no-audit --no-fund
cp -n .env.example ~/.env   # Or append keys to an existing ~/.env, or enter them in-app
npm run dev
```

*Note: the first `npm run dev` compiles the Rust backend and Tauri v2 dependencies from scratch; incremental rebuilds are fast.*

### First Launch

1. **Toggle the widget:** Press **Option+Space** (macOS) or **Alt+Space** (Windows), or left-click the menu bar / system tray icon. Drag the blue cursor to move the bar; click it to fold/unfold; press **Escape** from an idle bar to hide it.
2. **Choose a control mode:**
   - **Safety (default):** Runs routine actions and shows a 45-second local approval card for sensitive changes, purchases, sends, deletions, and external client requests.
   - **YOLO:** Skips local approval cards for your own typed and spoken commands. External MCP clients still require local approval, and protected targets, private windows, injection checks, and stale-window validation remain enforced.
3. **Configure permissions (for desktop clicking/typing):** Direct app launches and web searches work with window sharing off. To click or type inside other apps on macOS, open **Desktop setup** from the mode menu and grant Accessibility, Input Monitoring (for takeover detection), and optionally Screen Recording (for screenshots/OCR) and Microphone (for voice).
4. **Connect providers:** Open **Console > Connections** to store API keys in macOS Keychain / Windows Credential Manager, attach existing Codex/Claude CLI subscriptions, or point at a local Ollama/LM Studio server (`Device only` mode keeps everything offline on loopback).

---

## Features

| Capability | What It Does |
| --- | --- |
| **Floating Bar & Chat** | Lightweight translucent top bar with multi-turn follow-ups (stores last 30 exchanges per thread locally), route badges, and step timing breakdown. |
| **Desktop Control** | Accessibility-first targeting with optional visual verification, multi-display targeting, browser tab workflows, and OS-level takeover pause. |
| **Live Voice** | Native Fish Audio Realtime (including in-place voice switching and single spoken receipts), Fish Live 3, Gemini Live 1, Gemini Live Duplex 1, and Gemini 4 Live. Native WebSocket calls (Fish Realtime, Gemini Live / Gemini 4) enforce 5-minute idle and 30-minute duration caps; Duplex socket enforces a 4-second webview heartbeat; WebRTC and Live 3 sessions bill until hung up. |
| **Research (Firecrawl)** | Scrape single pages, extract structured schemas, search public sources with spoken/written summaries, or build multi-page datasets and export safe CSV, TSV, JSON, or NDJSON to `~/Downloads/Hover`. |
| **Studio** | Generate images (Google), import local images, adjust color/warmth and text annotations, compare versions, undo changes, and export PNGs. |
| **Memory & Workflows** | Local SQLite + FTS5 memory (`remember ...`), optional semantic embeddings, and saved reusable desktop workflows visible under **Console > Memory**. |
| **Code Diffs** | Review and export unified diffs for selected source snippets up to 24 KB without giving models unrestricted filesystem write access. |
| **Workspace (Opt-in)** | Local `gws` CLI integration for read-only mail search and upcoming calendar entries. Saving unsent reply drafts requires an optional local `gws-mail` helper (not bundled in this repository); there is no send action. |

---

## Providers and Voice

Enter keys in **Console > Connections** (stored in OS Keychain / Credential Manager) or set them in `~/.env` (see [.env.example](.env.example)). Stored vault keys take precedence over `~/.env`. See [INTEGRATIONS.md](INTEGRATIONS.md) for full protocol, CLI subscription, and local-model setup details.

| Service | Configuration |
| --- | --- |
| **Codex / ChatGPT** | Install the Codex CLI and sign in from **Connections > Execution** (reuses your subscription profile). |
| **Claude Code** | Install Claude Code and sign in, or supply `CLAUDE_CODE_OAUTH_TOKEN`. |
| **OpenAI / Anthropic API** | `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`. |
| **Google AI** | `GOOGLE_API_KEY` (or `GEMINI_API_KEY`) for Gemini models, Decision 2 target scoring, Gemini Live / Duplex voice, Studio generation, and optional embeddings. |
| **Local Models (Ollama / LM Studio)** | Loopback HTTP/HTTPS (`http://127.0.0.1:11434` or `1234/v1`). Enable **Device only** to disable all cloud calls. |
| **Compatible HTTPS / OpenRouter** | `OPENROUTER_API_KEY` or `COMPATIBLE_BASE_URL` + `COMPATIBLE_API_KEY` (Chat Completions, Responses, Anthropic Messages, or Ollama native). |
| **Fish Audio** | `FISH_API_KEY` (or `FISH_AUDIO_API_KEY`), with optional `FISH_VOICE_ID` and `FISH_AGENT_ID`. |
| **Firecrawl** | `FIRECRAWL_API_KEY` for Research and voice deep-research recaps. |

---

## Safety Model

- **Local Policy Gate:** [src-rust/src/guard.rs](src-rust/src/guard.rs) evaluates target safety, external effects, prompt-injection signals, sensitive apps, private browser windows, and approval expiry locally in Rust. In Safety mode without a Google Decision 2 key, link clicks and text entry default to requiring local approval.
- **Capture Protection by Default:** Hover enables OS content protection on its own windows so approval cards and transcripts stay excluded from screenshots. Set `HOVER_ALLOW_CAPTURE=1` in your shell or `~/.env` only if you intentionally want a screen recorder to capture Hover's UI.
- **Secret Redaction:** Vault keys and sensitive env vars are automatically registered in `Redactor` ([settings.rs](src-rust/src/settings.rs)) to keep credentials out of logs, exports, and prompts.
- **Read full threat model and disclosure policy:** [SECURITY.md](SECURITY.md).

---

## MCP and Browser Guard

### Loopback MCP Bridge

Start the bridge per session under **Console > Connections > Integrations**. Clients always get `status` and `stop`. **Desktop requests** (`run_desktop_task`) is enabled by default in the UI and can be toggled off before starting the bridge for read-only monitoring; **Public web research** (`research_with_firecrawl`) is off by default. Every desktop task initiated by an external MCP client requires local approval even in YOLO mode.

Use **Connect an MCP client** in the UI to copy ready-to-paste configs for Claude Code, Codex, or VS Code, or register via CLI:

```sh
claude mcp add --scope local --transport stdio reflexdesk -- /Applications/Hover.app/Contents/MacOS/reflexdesk mcp
```

See [examples/read_status.py](examples/read_status.py) for a minimal read-only Python MCP client and [INTEGRATIONS.md](INTEGRATIONS.md) for Streamable HTTP details.

### Browser Guard (Chromium Extension)

Native OS accessibility trees cannot read HTML comments or all hidden DOM text. Load [browser-guard/](browser-guard/) as an unpacked Manifest V3 extension in Chrome/Chromium, paste the session pairing code from **Connections > Integrations**, and click **Guard this page**. Browser Guard scans top-frame text, HTML comments, `alt`/`title`/`aria-label` attributes, and open Shadow DOM (skipping editable form inputs), and can only send a `stop` signal to Hover.

---

## Build and Package

### Run Verification Suites

```sh
npm run build
npm test
npm run check:installer
cargo fmt --manifest-path src-rust/Cargo.toml --check
cargo clippy --locked --manifest-path src-rust/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-rust/Cargo.toml
cargo check --locked --manifest-path src-rust/Cargo.toml --no-default-features --all-targets
```

See [TESTING.md](TESTING.md) for MCP integration tests, Playwright UI/contrast audits, and macOS Objective-C checks.

### Package for macOS

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
python3 scripts/macos-signing.py init   # Creates/reuses a local signing identity in login Keychain
scripts/build-macos-app.sh --universal
node scripts/pack-guard.mjs
scripts/build-dmg.sh
(cd release && shasum -a 256 -c SHA256SUMS)
```

> **Compatibility note:** The bundle identifier (`app.reflexdesk.desktop`), binary name (`reflexdesk`), Keychain service, and local data folder (`ReflexDesk`) are preserved so upgrades retain existing macOS Accessibility grants, Keychain entries, and SQLite memory without re-onboarding. Note also that `macOSPrivateApi` is enabled in `tauri.conf.json` for translucent frameless windows, which precludes Mac App Store distribution.

### Package for Windows

On a native Windows host:

```powershell
npm run bundle -- --bundles nsis,msi --target x86_64-pc-windows-msvc --ci
# or ARM64:
npm run bundle -- --bundles nsis --target aarch64-pc-windows-msvc --ci
```

Cross-build scripts (`scripts/build-windows-portable.sh` + `npm run bundle:nsis`) and the full multi-platform CI matrix live in [.github/workflows/build.yml](.github/workflows/build.yml).

---

## Contributing and License

Contributions are welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening a pull request.

Hover is licensed under the [MIT License](LICENSE).
