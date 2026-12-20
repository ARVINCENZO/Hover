//! Opt-in Windows driver probe. No provider, user-selected target or saved pixels.
#[cfg(not(windows))]
fn main() {
    eprintln!("This example requires an interactive Windows desktop.");
    std::process::exit(2);
}

#[cfg(windows)]
fn main() -> anyhow::Result<()> {
    check::run()
}

#[cfg(windows)]
mod check {
    use anyhow::{ensure, Context, Result};
    use reflexdesk::{
        guard::Interlock,
        model::{Action, Gesture, Rect, Target, WindowInfo},
        platform::{DesktopDriver, Native},
    };
    use std::{
        env,
        mem::size_of,
        os::windows::process::CommandExt,
        path::PathBuf,
        process::{Child, Command, Stdio},
        sync::Arc,
        thread,
        time::{Duration, Instant},
    };
    use windows::Win32::{
        Foundation::{HWND, RECT},
        System::{Com::*, Threading::CREATE_NO_WINDOW},
        UI::{
            Accessibility::{
                CUIAutomation, IUIAutomation, TreeScope_Descendants, UIA_ButtonControlTypeId,
            },
            HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2},
            Input::KeyboardAndMouse::*,
            WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId},
        },
    };

    fn rect(r: RECT) -> Rect {
        Rect {
            x: r.left.into(),
            y: r.top.into(),
            w: (r.right - r.left).into(),
            h: (r.bottom - r.top).into(),
        }
    }

    struct Sample(Child);
    impl Drop for Sample {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    impl Sample {
        // Never inspect titles of unrelated foreground processes.
        fn front(&self, title: &str) -> Option<u64> {
            unsafe {
                let hwnd = GetForegroundWindow();
                let mut pid = 0;
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
                if pid != self.0.id() {
                    return None;
                }
                let mut buf = [0; 128];
                let len = GetWindowTextW(hwnd, &mut buf);
                (len > 0
                    && String::from_utf16_lossy(&buf[..len as usize]) == title
                    && GetForegroundWindow() == hwnd)
                    .then_some(hwnd.0 as u64)
            }
        }

        fn wait(&mut self, title: &str, seconds: u64) -> Result<()> {
            let start = Instant::now();
            while self.front(title).is_none() {
                ensure!(self.0.try_wait()?.is_none(), "Fixture exited");
                ensure!(
                    start.elapsed() < Duration::from_secs(seconds),
                    "Fixture did not become ready"
                );
                thread::sleep(Duration::from_millis(30));
            }
            Ok(())
        }

        fn button(
            &self,
            api: &IUIAutomation,
            title: &str,
            label: &str,
        ) -> Result<(WindowInfo, Action)> {
            let id = self.front(title).context("Lost fixture focus")?;
            let pid = self.0.id();
            // Observe only the checked HWND. A foreground scan could switch to
            // another application or fall back to a screenshot during focus loss.
            let mut button = None;
            let bounds = unsafe {
                let root = api.ElementFromHandle(HWND(id as usize as *mut _))?;
                ensure!(
                    root.CurrentProcessId()? as u32 == pid,
                    "Fixture process changed"
                );
                let controls = root.FindAll(TreeScope_Descendants, &api.CreateTrueCondition()?)?;
                for i in 0..controls.Length()? {
                    let item = controls.GetElement(i)?;
                    if item.CurrentProcessId()? as u32 == pid
                        && item.CurrentControlType()? == UIA_ButtonControlTypeId
                        && item.CurrentName()? == label
                        && item.CurrentIsEnabled()?.as_bool()
                        && !item.CurrentIsOffscreen()?.as_bool()
                    {
                        ensure!(button.is_none(), "Ambiguous button");
                        button = Some(rect(item.CurrentBoundingRectangle()?));
                    }
                }
                rect(root.CurrentBoundingRectangle()?)
            };
            let rect = button.context("Missing sample button")?;
            ensure!(
                rect.valid() && bounds.contains(rect.center()),
                "Button outside fixture"
            );
            ensure!(self.front(title) == Some(id), "Fixture lost focus");
            Ok((
                WindowInfo {
                    id,
                    pid,
                    title: title.into(),
                    bounds,
                    ..Default::default()
                },
                Action {
                    target: Target {
                        label: label.into(),
                        role: "button".into(),
                        rect,
                        ..Default::default()
                    },
                    gesture: Gesture::Click,
                },
            ))
        }
    }

    // Untagged key pairs reach the real low-level hook as external input.
    fn escape(sample: &Sample, title: &str, id: u64) -> Result<()> {
        let input = |flags| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VK_ESCAPE,
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        };
        let pair = [input(KEYBD_EVENT_FLAGS(0)), input(KEYEVENTF_KEYUP)];
        ensure!(sample.front(title) == Some(id), "Lost focus before Escape");
        ensure!(
            unsafe { SendInput(&pair, size_of::<INPUT>() as i32) } == 2,
            "Escape injection failed"
        );
        Ok(())
    }

    pub fn run() -> Result<()> {
        ensure!(
            env::args().skip(1).eq(["--run"]),
            "Use --run on an idle Windows desktop"
        );
        unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)? }
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? }
        let result = run_fixture();
        unsafe { CoUninitialize() };
        result
    }

    fn run_fixture() -> Result<()> {
        let api: IUIAutomation =
            unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)? };
        let id = uuid::Uuid::new_v4().simple().to_string();
        let first = format!("Hover sample {id} 0 0");
        let updated = format!("Hover sample {id} 1 0");
        let other = format!("Hover other {id} 1 0");
        let shell = PathBuf::from(env::var_os("SystemRoot").context("Missing Windows directory")?)
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        println!("Click Start check once, then leave the mouse and keyboard idle.");
        let mut sample = Sample(
            Command::new(shell)
                .args([
                    "-NoLogo",
                    "-NoProfile",
                    "-NonInteractive",
                    "-STA",
                    "-Command",
                    include_str!("../../scripts/windows-fixture.ps1"),
                ])
                .env("HOVER_FIXTURE_ID", id)
                .creation_flags(CREATE_NO_WINDOW.0)
                .stdin(Stdio::null())
                .spawn()?,
        );
        sample.wait(&first, 75).context("Waiting for Start check")?;
        let lock = Arc::new(Interlock::default());
        Native.monitor(lock.clone())?;
        let ticket = lock.begin().context("Monitor busy")?;
        thread::sleep(Duration::from_millis(900));
        let (target, click) = sample
            .button(&api, &first, "Refresh sample")
            .context("Before refresh")?;
        Native.dispatch(&target, &click, &lock, ticket)?;
        println!("Dispatched refresh to the sample window");
        sample.wait(&updated, 2).context("Confirming refresh")?;
        let (result, _) = sample
            .button(&api, &updated, "Refresh verified")
            .context("Verifying refresh")?;
        ensure!(target.id == result.id, "Unexpected result window");
        println!("PASS: verified one refresh on the original window");
        ensure!(
            lock.live(ticket),
            "Input {} immediately after refresh",
            lock.state()
        );

        sample
            .wait(&other, 4)
            .context("Waiting for second window")?;
        let (decoy, another) = sample.button(&api, &other, "Other sample")?;
        ensure!(
            target.id != decoy.id,
            "Expected a different foreground handle"
        );
        ensure!(
            lock.live(ticket),
            "Input {} as second window opened",
            lock.state()
        );
        ensure!(
            another.target.rect.contains(click.target.rect.center()),
            "Fixture geometry changed"
        );
        let rejected = |window: &WindowInfo, action: &Action| -> Result<()> {
            ensure!(
                sample.front(&other) == Some(decoy.id),
                "Second window lost focus"
            );
            let err = Native
                .dispatch(window, action, &lock, ticket)
                .err()
                .context("Unexpected dispatch")?;
            ensure!(
                err.to_string() == "Stopped, paused or focus changed",
                "Unexpected rejection: {err}"
            );
            Ok(())
        };
        rejected(&target, &click).context("Stale-window check failed")?;
        ensure!(
            lock.live(ticket),
            "Ticket expired during stale-window check"
        );
        ensure!(
            sample.front(&other) == Some(decoy.id),
            "Second window changed"
        );
        println!("PASS: stale target rejected while ticket remained live");

        let seen = lock.sequence();
        escape(&sample, &other, decoy.id)?;
        lock.wait_change(seen, Duration::from_millis(150));
        ensure!(
            lock.state() == "paused" && lock.emergencies() == 0,
            "First Escape did not pause"
        );
        rejected(&decoy, &another).context("Paused dispatch check failed")?;
        let seen = lock.sequence();
        escape(&sample, &other, decoy.id)?;
        lock.wait_change(seen, Duration::from_millis(150));
        ensure!(
            lock.state() == "idle" && lock.emergencies() == 1 && !lock.belongs(ticket),
            "Second Escape did not retire ticket"
        );
        rejected(&decoy, &another).context("Stopped dispatch check failed")?;
        thread::sleep(Duration::from_millis(650));
        ensure!(
            sample.front(&other) == Some(decoy.id),
            "Unexpected click or focus change"
        );
        println!("PASS: double Escape stopped input, second window received zero clicks");
        Ok(())
    }
}
