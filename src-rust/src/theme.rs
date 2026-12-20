//! Appearance choices shared by all four local windows.
use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Copy, Clone, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

pub fn appearance(theme: Theme) -> serde_json::Value {
    serde_json::json!({"theme": theme})
}
