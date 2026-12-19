<p align="center">
  <img src="docs/img/hover-hero.svg" alt="Hover. A floating command bar above a desktop window, with a cursor gliding from the bar to a Save button past five checkpoints." width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2d5a92"></a>
  <img alt="macOS 14 or later: supported" src="https://img.shields.io/badge/macOS%2014%2B-supported-2e8b57">
  <img alt="Windows: experimental" src="https://img.shields.io/badge/Windows-experimental-c9892b">
  <img alt="Linux: preview without desktop control" src="https://img.shields.io/badge/Linux-preview-8a8f98">
  <img alt="Built with Tauri 2 and Rust" src="https://img.shields.io/badge/Tauri%202%20%2B%20Rust-1c4478">
</p>

**Hover is an open-source assistant that floats above your desktop.** Type or talk, and it opens apps, clicks, types, researches, makes images and remembers how you like things done. Every click passes a local safety gate first. You choose the model that drives it: a subscription you already pay for, an API key, or a model running on your own machine.

[Try it](#try-it-in-five-minutes) · [Status](#status-at-a-glance) · [How a click is decided](#how-a-click-is-decided) · [Models and voice](#models-and-voice) · [Safety](#safety) · [The video and this repo](#the-video-and-this-repo) · [Verification](docs/VERIFICATION.md)

---

## Status at a glance

Hover was built and filmed on a Mac. That is where it is solid. Read this table before you install, and see [docs/VERIFICATION.md](docs/VERIFICATION.md) for what each mark rests on.

| | macOS 14+ | Windows 10 and 11 | Linux |
| --- | --- | --- | --- |
| Builds, tests pass | Yes `V1` `V3` | Yes in CI `V4` | Yes `V6` |
| App starts, interface ready | Yes `V7` | Yes in CI `V5` | Yes under a virtual display `V6` |
| Chat, memory, research, Studio, MCP bridge | Yes | Expected, not exercised by a person | Expected, not exercised by a person |
| Read windows, click, type | Yes `V8` `V18` | Code complete, **never run on a real desktop** | Not available |
| Pause when you move the mouse, stop on double Escape | Yes | Code complete, not verified | Not available |
| Tab batches, displays, window and system commands | Yes | Not available yet | Not available |
| Voice | Works on the author's Mac. Not re-verified at a microphone for this release | Not verified | Not verified |
| Saved keys | Keychain | Credential Manager | Environment or `~/.env` only |

If you are on Windows, expect rough edges and please [report what you find](https://github.com/promptadvisers/hover/issues). If you are on Linux, read [docs/LINUX.md](docs/LINUX.md) first.

---

## Try it in five minutes

You need **Node.js 24+** and **Rust 1.95+** (`rustup`). The first build compiles a few hundred crates: allow 5 to 10 minutes and about 4 GB of disk.

**macOS** (also needs Xcode Command Line Tools: `xcode-select --install`)

```sh
git clone https://github.com/promptadvisers/hover.git
cd hover
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

**Windows** (PowerShell, with MSVC Build Tools, the Windows SDK and the WebView2 Runtime)

```powershell
git clone https://github.com/promptadvisers/hover.git
cd hover
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

**Linux**: see [docs/LINUX.md](docs/LINUX.md) for packages. Desktop control is not available there yet.

### Pick what you already have

Hover needs one model to think with. You do not need all of these. On first launch it picks from what it finds, and the bar says "Set up a model" until one is ready.

| You have | Do this | Cost |
| --- | --- | --- |
| A ChatGPT plan and the Codex CLI | Open **Console > Connections**, choose Codex, sign in | Your plan |
| A Claude plan and Claude Code | Choose Claude in Connections, sign in | Your plan |
| Ollama or LM Studio running | Choose Local. Nothing leaves your machine. Turn on **Device only** to enforce it | Free |
| An OpenRouter key | `OPENROUTER_API_KEY` in Connections or `~/.env`, choose Compatible | Per token |
| A Google AI Studio key | `GOOGLE_API_KEY`. Also turns on Decision 2, Gemini voice and Studio images | Per token |

Then press **Option+Space** on a Mac, or **Ctrl+Alt+Space** on Windows and Linux, and type `open notes`.

To check what Hover can see on your machine without opening it:

```sh
cd src-rust && cargo run --bin reflexdesk -- doctor
```

### Permissions on macOS, and one trap

To click and type in other apps Hover needs **Accessibility** and **Input Monitoring**. Screen Recording (for screenshots) and Microphone (for voice) are optional. Open **Desktop setup** from the mode menu and it walks you through them.

> **Running from source with `npm run dev`?** macOS gives these permissions to the app that launched Hover, which is your terminal (Terminal, iTerm, VS Code). Grant them to the terminal, not to "Hover". For a real app with its own permissions that survive rebuilds, build the bundle: [Build and package](#build-and-package).

### Try it without touching your real profile

```sh
HOVER_DATA_DIR=/tmp/hover-try npm run dev
```

An isolated profile has its own data folder and never reads your saved keys, your Keychain or `~/.env`. Delete the folder and it is gone.

---

<p align="center">
  <img src="docs/img/console-session.png" alt="The Hover console: a request box with Safety and YOLO modes, and tool pages for Research, Studio, Code, Memory and Workspace." width="49%">
  <img src="docs/img/voice-workspace.png" alt="The Voice workspace: separate live meters for the microphone and for Hover's reply, a hang-up button, and a list of tool calls." width="49%">
</p>
<p align="center"><sub>The real interface, captured by the project's own UI audit with sample data.</sub></p>

## What it does

| | |
| --- | --- |
| **Floating bar and console** | A small bar for quick requests and follow-ups, a full console for history, research, images, code and memory. |
| **Desktop control** | Reads the active window through the accessibility tree, picks a target, sends one input and checks the screen changed. Works with screenshots off. |
| **Voice** | Talk in a live call and use the same tools you can type. Several voice services, with honest labels for which are truly two-way. |
| **Research** | Firecrawl search, scraping and structured tables, exported as CSV, TSV, JSON or NDJSON. |
| **Studio** | Generate images with Google's image model, adjust warmth, exposure and text locally, compare and undo. |
| **Memory and workflows** | A local SQLite memory (`remember ...`), and saved workflows that guide the planner the next time you ask for something similar. |
| **MCP bridge** | Let Claude Code, Codex, VS Code or the Antigravity CLI use Hover's desktop tools, with your approval on every request. |

---

## How a click is decided

<p align="center">
  <img src="docs/img/how-a-click-is-decided.svg" alt="Eight steps: you ask, local rules, the Decision 2 intent check, reading the window, five checks in one call, the local guard, one input, verification. The main model is asked only for plans and written text." width="100%">
</p>

Most assistants ask a large model to look at a screenshot and write out what to do, one token at a time. Hover reads the window's own list of buttons and links, and asks a small decision model five yes-or-no and multiple-choice questions about them in one call. With a Google key that judge is [Gemini Decision 2](docs/DECISION-2.md). Without one, your main model answers the same questions.

Measured on one Mac on 19 December 2026 ([details](docs/DECISION-2.md), `V8` `V9`):

- The five checks take a median of **144 ms** for a window with 40 controls and cost **$0.00014**.
- A real click on a test window took a median of **0.39 s** end to end with Decision 2, with zero calls to the main model. The same click took a median of **4.7 s** when the main model had to pick the target.
- On 60 fresh requests it had never seen, local rules alone recognized 26. With Decision 2 reading the intent, 57 (`V12`).

Every reply shows which models actually answered, so you never have to guess:

```
Decision 2 · Google API · Decision 2 asked once, 198 ms · main model not asked
```

What Decision 2 does not do: it is not asked for local procedures such as opening an app, a tab batch or a volume change, and it cannot write a plan or an answer. That is your main model's job.

---

## Models and voice

Keys go in **Console > Connections** (stored in the macOS Keychain or Windows Credential Manager) or in `~/.env`. See [.env.example](.env.example) and [INTEGRATIONS.md](INTEGRATIONS.md).

| Execution model | How | Notes |
| --- | --- | --- |
| Codex CLI | Your ChatGPT sign-in, through the official CLI | Tools and file access are switched off for every call |
| Claude Code | Your Claude sign-in, or `CLAUDE_CODE_OAUTH_TOKEN` | Tools are switched off for every call |
| OpenAI, Anthropic | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | |
| Google Gemini | `GOOGLE_API_KEY` | Also enables Decision 2, Gemini voice, Studio images and embeddings |
| OpenRouter or any compatible endpoint | `OPENROUTER_API_KEY`, or `COMPATIBLE_BASE_URL` with `COMPATIBLE_API_KEY` | Checked against four OpenRouter models `V13` |
| Local (Ollama, LM Studio) | A loopback address such as `http://127.0.0.1:11434` | Checked with `qwen3:0.6b` `V14`. Small models plan poorly: expect to help them |

Subscription modes run each vendor's own command line tool on your machine under your own sign-in. Hover never reads those tools' credential files. Automated use is subject to each vendor's terms. If in doubt, use an API key or a local model.

**Antigravity.** Google's terms allow wrapping the Antigravity agent through its supported interfaces and forbid using it as a raw model behind another program's loop. So Hover does not offer Antigravity as an execution model. It works the supported way round: **Connections > Connect an MCP client > Antigravity CLI command** gives you one line that lets the Antigravity agent use Hover's desktop tools under your Google sign-in. Decision 2, Gemini voice and Studio always need a Google AI Studio API key. No subscription includes them.

| Voice service | Two-way? | Needs |
| --- | --- | --- |
| Fish Audio Live 3 | Full duplex: it listens while it speaks | `FISH_API_KEY` and a private Fish Agent, created from Connections |
| Gemini Live Duplex 1 | Full duplex | `GOOGLE_API_KEY` |
| Fish Audio Realtime | Streaming, the service handles interruptions | `FISH_API_KEY` only |
| Gemini Live 1, Gemini 4 Live | Half duplex in Hover: the microphone pauses while a reply plays. Press Space to interrupt | `GOOGLE_API_KEY` |
| Text only | No voice | Nothing |

How quickly a Fish Live 3 agent lets you interrupt depends on that agent's own settings in your Fish account (interruption sensitivity, backchannel, speaking speed). A new agent uses Fish's defaults. Use headphones for the best turn-taking: on speakers the service can hear itself.

---

## Saved workflows

After a task succeeds twice, Hover offers to save it. Say "remember how you did that", or "save this workflow as Morning news". A saved workflow keeps the order of tools and checks that worked, never old addresses, text or tab identities. The next time you ask for something similar it is handed to the planner as a guide.

It does not skip model calls, and we have not measured it making anything faster. Treat it as a way to make a repeated task more reliable, not quicker.

---

## Safety

- **A local gate in front of every input.** [guard.rs](src-rust/src/guard.rs) decides block, ask, or allow in Rust on your machine. Password managers, password fields and protected apps are always refused whatever a model says.
- **Incognito shield (on by default).** Under **Connections > Desktop access**, Hover avoids reading anything in Incognito, InPrivate or Private Browsing windows: no text, controls, URLs, OCR or screenshots, including browsers like Safari and Chrome that omit "Incognito" or "Private" from window titles (`V19`).
- **Take over at any time.** Move the mouse or type and Hover pauses. Press **Escape twice** and everything stops, including a live call.
- **Safety mode (default)** shows a 45-second approval card for anything that sends, buys, deletes or changes access. **YOLO mode** skips the card for your own requests and keeps every other check. Requests from connected MCP clients always need approval.
- **Prompt injection.** Screen text that tries to instruct an assistant stops the task before anything is sent to a model. Checked by a local rule and, with a key, by Decision 2 (`V10`).
- **One input, then look.** Hover never repeats a click blindly. If it cannot confirm a change it says so.
- **Your screen stays yours.** Screenshots are off by default. Hover's own windows are hidden from screen capture, so approval cards never leak into a recording. Set `HOVER_ALLOW_CAPTURE=1` if you want to record Hover itself.

<p align="center">
  <img src="docs/img/approval-card.png" alt="An approval card naming the action, the app and the reason it needs review, with Allow and Cancel." width="46%">
</p>

Full threat model: [SECURITY.md](SECURITY.md).

---

## The video and this repo

Hover was shown in a video. Some of what you saw depended on things this repository does not contain, and you should know which.

- **Windows and Linux were not tested on real machines.** See the table at the top.
- **The opening demos used a Mac, Chrome, Fish Audio, Firecrawl and a Google key**, all set up beforehand. Each of those is optional here, and each demo needs the service it used.
- **The research and infographic demos had help.** The filming build carried a short note about the product being discussed, because speech recognition and web search both confuse its name with the sport. That note is not in this repo. Ask the same question here and you get what a general search returns.
- **The live voice segment used a Fish agent tuned in the author's account** for faster interruption. A new account starts with Fish's defaults.
- **Decision 2 is not behind every action.** It checks each click and text entry, and reads what you meant when no built-in command matches. Opening tabs, launching apps and other built-in procedures run without it.
- **Saved workflows guide. They do not speed up.** No timing claim is made.

---

## MCP bridge and Browser Guard

Start the bridge under **Console > Connections > Integrations**, then use **Connect an MCP client** to copy a ready configuration for Claude Code, Codex, VS Code or the Antigravity CLI. Clients can ask for status, stop work, and request desktop steps that you approve one by one. Web research for clients is off until you turn it on.

[browser-guard/](browser-guard/) is a small Chromium extension that scans a page's hidden text for instructions aimed at an assistant and can tell Hover to stop. It can do nothing else.

---

## Build and package

```sh
npm run build && npm test
cd src-rust
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

**macOS app** with a stable local signature, so permissions survive rebuilds:

```sh
python3 scripts/macos-signing.py init
scripts/build-macos-app.sh --universal      # needs both Apple targets: rustup target add aarch64-apple-darwin x86_64-apple-darwin
scripts/build-dmg.sh
```

**Windows installers**, on Windows:

```powershell
npm run bundle -- --bundles nsis,msi --target x86_64-pc-windows-msvc --ci
```

Builds are not notarized or code-signed by a publisher. macOS Gatekeeper and Windows SmartScreen will warn on a downloaded copy. Building from source avoids that.

The app identifier, binary name and data folder still carry the project's first name, `reflexdesk` and `ReflexDesk`. They are kept so existing installs keep their permissions, keys and memory.

More: [TESTING.md](TESTING.md), [docs/VERIFICATION.md](docs/VERIFICATION.md).

---

## Useful switches

| Variable | Effect |
| --- | --- |
| `HOVER_DATA_DIR=/absolute/path` | Run on an isolated profile. No Keychain, no `~/.env`, its own instance lock |
| `HOVER_ENV_FILE=/absolute/path` | The key file an isolated profile reads |
| `HOVER_SHORTCUT="Ctrl+Shift+H"` | Use a different global shortcut. Option+Space clashes with Raycast and Alfred defaults |
| `HOVER_ALLOW_CAPTURE=1` | Let screen recorders see Hover's own windows |

## Uninstall and reset

Delete the app, then remove what it stored:

| | macOS | Windows |
| --- | --- | --- |
| Data, memory, workflows | `~/Library/Application Support/ReflexDesk` | `%LOCALAPPDATA%\ReflexDesk` |
| Saved keys | Keychain items for service `app.reflexdesk.desktop` | Credential Manager entries starting `app.reflexdesk.desktop/` |
| Permissions | `tccutil reset All app.reflexdesk.desktop` | none |
| Exports | `~/Downloads/Hover` | `Downloads\Hover` |

## Trouble?

- **"Set up a model" will not go away.** Run `reflexdesk doctor` (above). It lists the tools, keys and local servers Hover can see.
- **Hover will not click on macOS.** Check the permission trap above, then Desktop setup. After a rebuild without a stable signature, remove the old entry in System Settings and add the new one.
- **The shortcut does nothing.** Another launcher owns it. Set `HOVER_SHORTCUT`, or click the menu bar or tray icon.
- **A local model fails with a screenshot.** Text-only models reject images. Hover retries without the picture. Turn off screenshot sharing in Connections to skip the retry.
- **Research says to connect Firecrawl.** Research needs `FIRECRAWL_API_KEY`. Everything else works without it.

## Contributing and license

Issues and pull requests are welcome, especially first-hand reports from Windows and a real Linux adapter. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

Hover is [MIT licensed](LICENSE). The artwork in [docs/img](docs/img) is original to this project and under the same license. Interface captures were produced by the project's UI audit with sample data.
