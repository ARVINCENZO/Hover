//! Scores the frozen routing set against the side-effect-free route
//! preview. No model, screen or input is used.
//!
//! cargo run --example routing_eval -- tests/fixtures/routing-dev-set.json [--min 0.90] [--json]
use reflexdesk::engine::preview::{preview, Context};
use serde_json::{json, Value};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let path = args
        .iter()
        .find(|a| !a.starts_with("--"))
        .map(String::as_str)
        .unwrap_or("tests/fixtures/routing-dev-set.json");
    let min = args
        .iter()
        .position(|a| a == "--min")
        .and_then(|i| args.get(i + 1))
        .and_then(|v| v.parse::<f64>().ok());
    let as_json = args.iter().any(|a| a == "--json");
    let doc: Value = serde_json::from_str(&std::fs::read_to_string(path).expect("set file"))
        .expect("valid JSON");
    let mut rows = Vec::new();
    let (mut pass, mut hard, mut model) = (0usize, 0usize, 0usize);
    let mut by_origin = std::collections::BTreeMap::<String, (usize, usize)>::new();
    let items = doc["items"].as_array().expect("items");
    for item in items {
        let text = item["utterance"].as_str().unwrap();
        let voice = item["origin"] == "voice";
        let seen = preview(
            text,
            Context {
                pending_batch: item["pending_batch"] == true,
                voice,
                fish_voice: true,
            },
        );
        // A request left to a model is judged by the lane used without Decision 2.
        let effective = if seen.route == "lane.model" {
            model += 1;
            seen.detail
                .rsplit(": ")
                .next()
                .unwrap_or_default()
                .to_owned()
        } else {
            seen.route.to_owned()
        };
        let list = |key: &str| -> Vec<String> {
            item[key]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_owned))
                .collect()
        };
        let mut why = Vec::new();
        if !list("accept").contains(&effective) {
            why.push(format!("route {effective}"));
        }
        if list("reject").contains(&effective) {
            hard += 1;
            why.push("forbidden route".into());
        }
        let detail = seen.detail.to_lowercase();
        if let Some(want) = item["detail_contains"].as_str() {
            if !detail.contains(&want.to_lowercase()) {
                why.push(format!("detail lacks {want:?}"));
            }
        }
        if let Some(bad) = item["detail_not_contains"].as_str() {
            if detail.contains(&bad.to_lowercase()) {
                why.push(format!("detail has {bad:?}"));
            }
        }
        if let Some(bad) = item["detail_not_prefix"].as_str() {
            if detail.starts_with(&bad.to_lowercase()) {
                why.push(format!("detail starts {bad:?}"));
            }
        }
        if item["no_screen"] == true && seen.reads_screen {
            why.push("reads the screen".into());
        }
        let ok = why.is_empty();
        pass += usize::from(ok);
        let slot = by_origin
            .entry(item["origin"].as_str().unwrap_or("typed").to_owned())
            .or_default();
        slot.0 += usize::from(ok);
        slot.1 += 1;
        rows.push(
            json!({"id":item["id"],"ok":ok,"route":seen.route,"effective":effective,
            "detail":seen.detail,"reads_screen":seen.reads_screen,"why":why,"utterance":text}),
        );
    }
    let score = pass as f64 / items.len() as f64;
    let summary = json!({"total":items.len(),"pass":pass,"score":(score*1000.).round()/1000.,
        "forbidden_routes":hard,"left_to_model":model,
        "by_origin":by_origin.iter().map(|(k,(p,n))|(k.clone(),json!({"pass":p,"total":n}))).collect::<serde_json::Map<_,_>>()});
    if as_json {
        println!("{}", json!({"summary":summary,"rows":rows}));
    } else {
        for row in &rows {
            if row["ok"] != true {
                println!(
                    "MISS {} {:<26} {}  [{}]",
                    row["id"].as_str().unwrap(),
                    row["effective"].as_str().unwrap(),
                    row["utterance"].as_str().unwrap(),
                    row["why"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .filter_map(|v| v.as_str())
                        .collect::<Vec<_>>()
                        .join("; ")
                );
            }
        }
        println!("{summary}");
    }
    if min.is_some_and(|floor| score < floor) {
        std::process::exit(1);
    }
}
