# Testing and Verification

Hover includes offline unit tests, Rust backend/policy tests, MCP client integration suites (Node.js and Python), Playwright multi-engine UI/contrast audits, and macOS native Objective-C checks.

## Prerequisites

- **Node.js 24+**
- **Rust stable toolchain** (`rustfmt`, `clippy`)
- **macOS:** Xcode Command Line Tools (`clang`) and Python 3.12+
- **Optional:** `uv` (for Python MCP tests) and Playwright browsers (`npx playwright install chromium webkit`)

## 1. Fast Local Suite (Offline, No API Keys Required)

Run these from the repository root:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm run check:installer

cargo fmt --manifest-path src-rust/Cargo.toml --check
cargo clippy --locked --manifest-path src-rust/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-rust/Cargo.toml
cargo check --locked --manifest-path src-rust/Cargo.toml --no-default-features --all-targets
```

What this verifies:
- **Node unit suite (`npm test`):** 58 tests covering audio framing/AEC, Duplex WebRTC/WebSocket state machines, voice receipts, MCP config generation, diff patching, accessibility prompts, and desktop idle logic.
- **Installer staging (`npm run check:installer`):** Confirms that the packaged installer exposes only the single desktop executable.
- **Rust suite (`cargo test`):** Unit, boundary, desktop-loop, and transport regression tests covering `guard.rs`, `store.rs`, `settings.rs`, `engine/`, `voice/`, `mcp.rs`, and `workflow.rs`.

## 2. MCP Bridge Integration Tests (Loopback, No API Keys Required)

Exercises the real loopback MCP bridge over both stdio relay and Streamable HTTP, including concurrent clients and permission-scope denial/recovery:

```sh
npm run test:mcp
node scripts/mcp-sdk.mjs --parallel-clients
uv run --no-project --python 3.12 scripts/mcp-python.py
```

Check exported CSV/TSV/JSON/NDJSON/SQLite records with independent Python parsers:

```sh
cargo build --locked --manifest-path src-rust/Cargo.toml --example export_check
python3 scripts/import-check.py
```

## 3. UI Layout, Accessibility, and Contrast Audit

Runs all four Tauri webviews (`widget`, `console`, `overlay`, `confirm`) in Chromium and WebKit, checking `axe-core` accessibility rules, pointer hit targets, and sampled background contrast (4.5:1 normal text, 3:1 large text):

```sh
npx playwright install chromium webkit
npm run audit:ui -- artifacts/visual --contrast
```

## 4. macOS Native Objective-C Checks

Verify microphone consent flow without touching system permissions or starting a device:

```sh
clang -fobjc-arc -fblocks -Wall -Wextra -Werror \
  -framework AVFoundation -framework Foundation \
  scripts/direct-permission-test.m -o /tmp/check-direct
/tmp/check-direct
```

Verify the physical input listener recovery state machine against simulated Mach ports:

```sh
scripts/check-input-monitor.sh
```

Verify local macOS code-signing upgrade/rollback checks (requires an initialized signing identity via `python3 scripts/macos-signing.py init`):

```sh
python3 scripts/test-macos-signing.py
```

## 5. Opt-in Live Provider Checks

The Cargo examples in `src-rust/examples/` (`audio_check`, `discovery`, `shop_check`, `workflow`) call live configured providers using keys from `~/.env` and can incur API charges. Run them explicitly only when testing live integrations.
