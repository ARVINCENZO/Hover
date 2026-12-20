<a href="../README.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../docs/img/hover-dark.svg">
    <img src="../docs/img/hover-light.svg" width="126" alt="Hover home">
  </picture>
</a>

# Hover on Linux

Linux is a preview. The app builds, its tests pass and the interface starts. **Hover cannot read or control other windows on Linux yet.** It says so in the interface and in `reflexdesk doctor`, and requests that need the desktop get a plain message instead of a platform-specific failure.

Run `reflexdesk doctor` to check the display session. The Linux report labels it `hyprland`, `sway`, `wayland`, `x11` or `none` from environment hints. The label does not prove a connection or grant input or capture access. The JSON field is `display_session`.

## What works today

| Area | Linux | Evidence |
| --- | --- | --- |
| Build from source, unit and integration tests | Yes | Ubuntu 24.04 container and CI runner |
| The interface starts and reports ready | Yes, under a virtual display | Launch check, see [VERIFICATION.md](VERIFICATION.md) |
| Chat with any execution model, memory, research, Studio, Code, the local MCP bridge | Expected to work, not exercised on a Linux desktop | Shared code, not verified on Linux |
| Voice | Depends on your WebKitGTK build's microphone and WebRTC support | Not verified |
| Reading windows, clicking, typing, tab batches, displays, window and system commands | No | No adapter exists |
| Takeover pause and double Escape | No | They belong to desktop control |
| Saving keys in the app | No. Keys come from the environment or `~/.env` | No credential store adapter |
| Global shortcut | X11 only (Ctrl+Alt+Space). On Wayland, bind a command in your compositor | Not verified |

## Build

Ubuntu or Debian:

```sh
sudo apt-get install -y build-essential pkg-config file curl \
  libwebkit2gtk-4.1-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf xdg-utils
git clone https://github.com/promptadvisers/hover.git && cd hover
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

Fedora: `webkit2gtk4.1-devel openssl-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel` plus the C development group. Arch: `webkit2gtk-4.1 base-devel openssl libappindicator-gtk3 librsvg xdotool`.

Node.js 24 and Rust 1.95 or newer are required, as on every platform.

To check a build without a desktop session, from the repository root on any machine with Docker:

```sh
scripts/linux-container-check.sh
```

It builds, lints and tests in an Ubuntu 24.04 container and starts the interface under a virtual display. If the window is blank on your machine, try `WEBKIT_DISABLE_COMPOSITING_MODE=1` and `WEBKIT_DISABLE_DMABUF_RENDERER=1`.

## Wayland shortcuts

For the default profile, bind the path to your built executable with `--toggle` to show the bar or hide it when focused and idle, or `--console` to open the console. For example, if the binary is on your PATH, use `reflexdesk --toggle`. The first invocation starts Hover. An isolated profile uses its own lock and does not forward commands.

Hover skips global shortcut registration on Wayland and asks the compositor to handle dragging. The widget requests its own size without reading global coordinates. Placement and tiling remain up to your compositor. In a disposable Ubuntu 24.04 arm64 container running Weston, the widget reported ready, requested its welcome size and responded to repeated launches with `--toggle`. The console opened with `--console`. Dragging, physical displays and Hyprland placement still need testing.

## Menus and appearance

On Wayland the widget’s model and voice menus and the console’s execution model menu open below the control. Use the arrow keys to move, type to search, press Enter to choose or Escape to cancel. Other selectors keep their native menus.

![The Wayland model menu opens below the widget control with the current choice marked.](img/wayland-controls.png)

On Linux, open **Connections > Integrations > Appearance**, choose **Omarchy theme** and save. Hover reads the active palette only while this option is selected. It looks under `~/.local/state/omarchy/current/theme` and then `~/.config/omarchy/current/theme`. The theme directory can be a link. The individual files must be regular files.

![The Appearance panel following the Starship palette.](img/omarchy.png)

Hover reads up to 16 KiB of `colors.toml` and a 128-byte name file. If the palette is missing or invalid, Hover matches the system. If a contrast check fails, Hover switches to the built-in light or dark palette. The approval window always uses built-in colours. The screenshots above use browser fixtures. Native compositor placement still needs a desktop test.

## What a real adapter needs

`src-rust/src/platform/unsupported.rs` is the placeholder. A real adapter implements the `DesktopDriver` trait the way `macos.rs` and `windows.rs` do:

| Capability | X11 | Wayland |
| --- | --- | --- |
| Accessibility tree | AT-SPI2 over D-Bus (`atspi` or `zbus`) | Same |
| Input | XTest (`x11rb`) | The RemoteDesktop portal (`ashpd`) or `libei` (`reis`), with a user prompt |
| Screen capture | X11 `GetImage` | The ScreenCast portal and PipeWire |
| Takeover detection and stop key | XInput2 raw events | No portable way to observe global input. This is the hard part |
| Overlay and always on top | Works | `wlr-layer-shell` on compositors that have it. GNOME has none |
| Global shortcut | Works | The GlobalShortcuts portal where the compositor offers it |

The honest order is X11 first. Hover's safety model depends on noticing when you take the mouse back, and Wayland does not let an ordinary application see that. Until there is an answer for that, Wayland desktop control should stay off.

Before enabling input, test the first action after idle and prove the stop listener is active before dispatch. Physical input must interrupt automation even if a synthetic event is delayed or lost. Incomplete accessibility data must block sensitive actions. Verify the target again immediately before pressing a button.

Contributions are welcome. Start from the capability table in `src-rust/src/platform/mod.rs`: turn a capability on only when its adapter and a test exist.
