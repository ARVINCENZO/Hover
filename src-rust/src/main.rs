#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
fn main() {
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        if tokio::runtime::Runtime::new()
            .unwrap()
            .block_on(reflexdesk::bridge::stdio())
            .is_err()
        {
            eprintln!("Enable local clients in the app before running MCP.");
            std::process::exit(1)
        }
    } else {
        reflexdesk::shell::run()
    }
}
