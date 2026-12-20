<a href="../README.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../docs/img/hover-dark.svg">
    <img src="../docs/img/hover-light.svg" width="126" alt="Hover home">
  </picture>
</a>

# Hover on Linux

Linux is a preview. Desktop control works on **Hyprland** (Wayland). Hover reads the focused window's controls, clicks, double-clicks, types, scrolls, drags and sends shortcuts there. It pauses when you move the mouse or press a key, and a double Escape stops it. The adapter has been checked against a fixture window in a Hyprland session (`V22` in [VERIFICATION.md](VERIFICATION.md)). It has not yet been driven through the full app by a person, or against Chromium, Firefox or Qt applications.

Other compositors and X11 start the app, but desktop control is reported as unavailable in the interface and in `reflexdesk doctor`, which also prints the next step.

Run `reflexdesk doctor` to check the display session. The Linux report labels it `hyprland`, `sway`, `wayland`, `x11` or `none` from environment hints. The label does not prove a connection or grant input or capture access. The JSON field is `display_session`.

## What works today

| Area | Hyprland | Other Wayland compositors, X11 | Evidence |
| --- | --- | --- | --- |
| Build from source, unit and integration tests | Yes | Yes | Ubuntu 24.04 container and CI (`V6`), Arch Linux (`V21`) |
| The interface starts and reports ready | Yes | Yes, under a virtual display | `V6` |
| Chat, memory, research, Studio, Code, the local MCP bridge | Expected to work, not exercised by a person | Same | Shared code |
| Read the focused window's controls (AT-SPI2) | Yes, from applications that publish them | No | `V22` |
| Window pixels | Yes, with `grim` | No | `V22` |
| Click, double-click, type Unicode text, Enter, scroll, drag, shortcuts | Yes | No | `V22` |
| Pause on outside pointer or key input | Yes | No | `V22` |
| Stop on a double Escape | Yes on Hyprland 0.55 and later (required for control) | No | `V22` |
| Refuse covered targets, withhold pixels of covered windows, protect frames with a password field | Yes | No | `V22` |
| Open URLs, a named browser or an application with a desktop entry | Code complete, input validation unit tested | URLs only | Not exercised |
| Tab batches, display targeting, window and system commands | No | No | No adapter |
| Target highlight overlay | No. Wayland does not let an application place its own window. Review cards still show every step | No | |
| Saving keys in the app | No. Keys come from the environment or `~/.env` | Same | No credential store adapter |
| Global shortcut | No. Wayland compositors do not allow it. Bind a Hyprland key to focus Hover instead | X11 only (Ctrl+Alt+Space) | |
| Voice | Depends on your WebKitGTK build's microphone and WebRTC support | Same | Not verified |

## How it works

`src-rust/src/platform/linux/` implements the `DesktopDriver` trait the way `macos.rs` and `windows.rs` do. Wayland gives ordinary applications no view of other windows, so each part comes from the place that has it:

| Need | Source |
| --- | --- |
| The focused window, every window's position, floating and pinned state, layers, the cursor | Hyprland's IPC socket (`j/activewindow`, `j/clients`, `j/layers`, `j/cursorpos`) |
| Focus and cursor moves | Hyprland dispatchers, in the Lua syntax of 0.55 and later or the classic syntax before it |
| Controls, labels, text field values, password fields, page address | AT-SPI2 over D-Bus. Wayland applications report positions inside their own window, so Hover adds the window's position from Hyprland |
| Pointer and keyboard input | The `zwlr_virtual_pointer_v1` and `zwp_virtual_keyboard_v1` protocols. No device permissions or `input` group are needed |
| Pixels | `grim`, which uses the compositor's screencopy protocol |
| Takeover | Outside cursor movement (polled from Hyprland), input bursts from `ext-idle-notify` version 2, and a Hyprland key subscription that reports only "Escape" or "another key" and the event's timestamp |

Safety follows the other platforms. Every input step checks that the task is still live, the stop-key listener is armed, and the same window still has focus. See [What a real adapter needs](#what-a-real-adapter-needs) for how the listener, takeover, incomplete scans and target checks work. Before a click or capture Hover confirms that no pinned, fullscreen, or floating window (including any overlapping floating window with uncertain stacking order) and no top or overlay layer covers the target, and that the compositor really put the cursor there. Typing starts only after AT-SPI2 says the clicked field is focused, editable and not a password box, and that check repeats every 16 characters. A visible password field or an incomplete accessibility scan marks the whole frame protected and withholds both input and pixels. Incognito and password manager windows are excluded as on macOS.

Typed text uses a keymap Hover sends with its virtual keyboard, so any character types regardless of your layout. Toolkits match shortcuts and Enter by key position in the keymap they started with, so Hover puts named keys and shortcut letters where your own keymap has them, and restores your keymap after every action so applications that start later read the right one.

The key subscription lives inside Hyprland only while a task runs and for 3 seconds after. It removes itself within seconds if Hover stops refreshing it, and it never sends which key you pressed, because every program listening to Hyprland's event socket can see its events. It does send each press's timestamp, which is how Hover tells its own keys apart.

Hover also adds a Hyprland window rule so its own bar and review card float and stay pinned instead of reflowing the windows it is about to control. A floating Hover window over a target blocks that click, as any covering window does. Move it aside.

## Setup on Hyprland

1. Install `grim` and `at-spi2-core` from your distribution. Arch and Omarchy: `sudo pacman -S grim at-spi2-core`.
2. Build and start Hover (below), then open **Connections → Desktop access** and turn on **Read the active window**.
3. **Accessibility.** GTK applications publish their controls by default. Chromium, Chrome, Firefox and Qt applications publish them only when the desktop's accessibility switch is on. The **Accessibility** button in Desktop setup turns it on (`org.a11y.Status.IsEnabled`). Restart those applications afterwards. Hover starts the applications it opens with accessibility requested.
4. Run `reflexdesk doctor` to see the compositor, which protocols it offers, whether the accessibility switch is on and whether a double Escape can stop a task.

If `NO_AT_BRIDGE=1` is set in your session, GTK 3 applications hide their controls. Remove it.

## Build

Arch or Omarchy:

```sh
sudo pacman -S --needed base-devel webkit2gtk-4.1 openssl libappindicator-gtk3 librsvg xdotool grim at-spi2-core
git clone https://github.com/promptadvisers/hover.git && cd hover
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

Ubuntu or Debian:

```sh
sudo apt-get install -y build-essential pkg-config file curl \
  libwebkit2gtk-4.1-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf xdg-utils grim at-spi2-core
```

Fedora: `webkit2gtk4.1-devel openssl-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel grim at-spi2-core` plus the C development group.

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

## Checking desktop control yourself

`examples/linux_check.rs` drives a GTK fixture window (`scripts/linux-fixture-window.py`, needs Python GObject) through the real adapter and checks what the fixture received. It moves the pointer and focus, so run it inside a nested Hyprland on a spare output rather than the session you are using:

```sh
hyprctl output create headless HOVERTEST
# Put a workspace on HOVERTEST far from your other monitors, then start a
# nested Hyprland there with a minimal config and point the check at it:
WAYLAND_DISPLAY=wayland-2 HYPRLAND_INSTANCE_SIGNATURE=<nested instance> \
  HOVER_DATA_DIR=/tmp/hover-linux cargo run --example linux_check -- ../scripts/linux-fixture-window.py
```

`hyprctl instances` lists the nested instance and its socket. Remove the output afterwards with `hyprctl output remove HOVERTEST`.

## What a real adapter needs

`src-rust/src/platform/unsupported.rs` is the placeholder for hosts without an adapter. A real adapter implements the `DesktopDriver` trait the way `macos.rs`, `windows.rs` and `linux/` do:

| Capability | X11 | Wayland |
| --- | --- | --- |
| Accessibility tree | AT-SPI2 over D-Bus (`atspi` or `zbus`) | Same |
| Input | XTest (`x11rb`) | The RemoteDesktop portal (`ashpd`) or `libei` (`reis`), with a user prompt. Hyprland also accepts the virtual pointer and keyboard protocols |
| Screen capture | X11 `GetImage` | The ScreenCast portal and PipeWire, or `grim` where screencopy exists |
| Takeover detection and stop key | XInput2 raw events | No portable way to observe global input. This is the hard part. Hyprland 0.55 and later can run a key subscription inside the compositor |
| Overlay and always on top | Works | `wlr-layer-shell` on compositors that have it. GNOME has none |
| Global shortcut | Works | The GlobalShortcuts portal where the compositor offers it |

Hover's safety model depends on noticing when you take the mouse or keyboard back. Wayland does not let an ordinary application see that, so desktop control stays off on every Wayland compositor except Hyprland, where the compositor itself reports key presses to Hover.

Before enabling input, test the first action after idle and prove the stop listener is active before dispatch. Physical input must interrupt automation even if a synthetic event is delayed or lost. Incomplete accessibility data must block sensitive actions. Verify the target again immediately before pressing a button.

The Hyprland adapter meets these as follows. Each has a unit test in `src-rust/src/platform/linux/`, and `linux_check` exercises them against a real compositor.

- **A live stop listener before every input.** The key subscription counts as armed only after Hyprland accepts it and the subscription announces a fresh nonce on the event socket, which proves both ends are delivering. The arming lasts 3 seconds and is refreshed every half second while a task runs. When Hover has been idle the subscription is removed, but it is disarmed first, under the same lock that input takes to arm it again. Every dispatch starts by proving the listener is armed, arming it again and waiting for the announcement if idle removed it. Every later step checks the arming again. If arming fails, nothing is sent, the task stops and control turns off until the listener restarts (`first_input_after_idle_waits_for_a_live_stop_listener`, `listener_failure_mid_task_aborts_and_disables_control`).
- **Physical input is never mistaken for Hover's own.** Hyprland's key event carries a keycode, a timestamp and the press state, but not the keyboard it came from, and its record of the last keyboard updates only after the event is reported. So Hover stamps each of its key presses with a timestamp it chose, starting from a random point, and Hyprland reports that timestamp back. A key event matches only the exact stamp Hover is waiting for. A delayed or lost synthetic key cannot absorb a physical key, which pauses the task, and a double Escape still stops it. A synthetic key that never arrives expires after 1.5 seconds and pauses the task, because the listener might be missing keys (`dropped_synthetic_key_never_absorbs_a_physical_takeover`, `physical_takeover_during_typing_is_not_swallowed`).
- **Incomplete accessibility data blocks everything.** Every AT-SPI read in a scan reports failure instead of an empty answer: state, role, child count, children, name, extents and text. A scan is partial when any read fails, a listed child is not exposed or does not answer, a child list is shorter than the node's child count, the node cap cuts a list, a worker dies or the time budget runs out. A partial, failed or missing scan marks the frame protected: no targets, no typing destinations, no clicks and no pixels. A node that is not shown hides its subtree, which is a complete answer (`incomplete_accessibility_scans_block_input_and_pixels`, `every_failed_or_missing_read_makes_the_walk_partial`).
- **The target is verified again before each press.** Immediately before a click, scroll or drag press, Hover checks the task and listener again, that the window still has focus, a fresh compositor snapshot shows the target still on screen and uncovered at that point, and the pointer is still where Hover put it.

## Known limits

- Only Hyprland is supported. Sway has the same protocols and an IPC that could replace Hyprland's; GNOME and KDE offer neither virtual input protocol to ordinary applications and need the RemoteDesktop portal.
- Hyprland does not report stacking order, so Hover assumes any floating window can be above a tiled target, and that any pinned window can be above a floating one. That can refuse a click a person could make.
- Hyprland applies its key bindings to virtual keyboards too. A Hover shortcut such as Alt+Left also triggers a Hyprland binding on the same keys.
- Without a readable physical keymap Hover assumes your main keyboard's layout as Hyprland reports it.
- The double Escape stop watches the key in the Escape position. If you remapped Escape to another key, use Stop in Hover instead. Any other key still pauses.
- Applications that publish incomplete accessibility data, or a page too large to read in the time budget, are protected and cannot be controlled.
- Hover opens only applications that have a desktop entry, never a bare program on `PATH`.
- There is no OCR on Linux. Applications that publish no controls are offered as a grid over the window image.

Contributions are welcome. Start from the capability table in `src-rust/src/platform/mod.rs` and `Host` in `src-rust/src/platform/linux/mod.rs`: turn a capability on only when its adapter and a test exist.
