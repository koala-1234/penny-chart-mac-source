//! Port of `main-locale.cjs`: UI strings for the host side, same keys as `renderer/locales/{ko,en}.mjs`,
//! language from `app-preferences.json` in userData (re-read at most every 1.5 s, like the JS).
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

static ROOT: OnceLock<PathBuf> = OnceLock::new();
static USER_DATA: OnceLock<PathBuf> = OnceLock::new();
static KO: OnceLock<Map<String, Value>> = OnceLock::new();
static EN: OnceLock<Map<String, Value>> = OnceLock::new();
static LANG: Mutex<Option<(Instant, &'static str)>> = Mutex::new(None);

pub fn init(root: &Path, user_data: &Path) {
    let _ = ROOT.set(root.to_path_buf());
    let _ = USER_DATA.set(user_data.to_path_buf());
}

fn table(name: &str) -> Map<String, Value> {
    let root = ROOT.get().cloned().unwrap_or_default();
    let text = std::fs::read_to_string(root.join("renderer").join("locales").join(format!("{name}.mjs"))).unwrap_or_default();
    let (a, b) = (text.find('{'), text.rfind('}'));
    match (a, b) {
        (Some(a), Some(b)) if b > a => serde_json::from_str(&text[a..=b]).unwrap_or_default(),
        _ => Map::new(),
    }
}

/// Forget the cached language: the next call reads app-preferences.json again (after a preferences save).
pub fn reread() {
    *LANG.lock().unwrap() = None;
}

pub fn language() -> &'static str {
    let mut g = LANG.lock().unwrap();
    if let Some((at, l)) = *g {
        if at.elapsed() < Duration::from_millis(1500) {
            return l;
        }
    }
    let prev = g.map(|x| x.1).unwrap_or("ko");
    let file = USER_DATA.get().cloned().unwrap_or_default().join("app-preferences.json");
    let l = match std::fs::read_to_string(file).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
        Some(v) => {
            if v.get("language").and_then(|x| x.as_str()) == Some("en") {
                "en"
            } else {
                "ko"
            }
        }
        None => prev,
    };
    *g = Some((Instant::now(), l));
    l
}

/// What Windows does there, macOS does here (the same list as `MAC_WORDS` in renderer/i18n.mjs).
#[cfg(target_os = "macos")]
const MAC_WORDS: &[(&str, &str)] = &[
    (" Windows 창", " 창"),
    ("Windows 알림", "macOS 알림"),
    ("Windows 보안", "macOS 보안"),
    ("Windows 암호화", "macOS 암호화"),
    ("Windows 계정", "macOS 계정"),
    ("윈도우 계정", "macOS 계정"),
    ("Windows 사용자 이름", "macOS 사용자 이름"),
    ("Windows 예약키", "macOS 예약키"),
    ("Windows에서 사용하는", "macOS에서 사용하는"),
    ("Windows {release}", "macOS {release}"),
    (" a Windows window", " a separate window"),
    (" Windows window", " window"),
    ("Windows notification", "macOS notification"),
    ("Windows secur", "macOS secur"),
    ("Windows encrypted", "macOS encrypted"),
    ("Windows protection", "macOS protection"),
    ("Windows account", "macOS account"),
    ("Windows user name", "macOS user name"),
    ("Windows-reserved", "macOS-reserved"),
    ("used by Windows", "used by macOS"),
    ("윈도우 PowerShell(터미널)", "터미널"),
    ("PowerShell 열기", "터미널 열기"),
    ("작업 표시줄의 검은 창", "열린 터미널 창"),
    ("작업표시줄 제외", "메뉴 막대와 Dock 제외"),
    ("탐색기로", "Finder로"),
    ("알림 영역(트레이) 아이콘", "화면 위 메뉴 막대 아이콘"),
    ("트레이 아이콘", "메뉴 막대 아이콘"),
    ("Windows PowerShell (a terminal)", "Terminal"),
    ("Open PowerShell", "Open Terminal"),
    ("console window on the taskbar", "Terminal window"),
    ("no taskbar", "no menu bar or Dock"),
    ("the system tray", "the menu bar"),
    ("tray icon", "menu bar icon"),
];
#[cfg(target_os = "macos")]
fn mac_text(text: &str) -> std::borrow::Cow<'_, str> {
    if !["Windows", "윈도우", "PowerShell", "표시줄", "탐색기", "트레이", "taskbar", "tray"].iter().any(|w| text.contains(w)) {
        return text.into();
    }
    MAC_WORDS.iter().fold(text.to_string(), |s, (a, b)| s.replace(a, b)).into()
}

/// `t(key, values)`: `{name}` placeholders replaced from `values`; unknown keys are an error in the JS, here the key itself.
pub fn t(key: &str, values: &[(&str, String)]) -> String {
    let ko = KO.get_or_init(|| table("ko"));
    let text = if language() == "en" {
        EN.get_or_init(|| table("en")).get(key).or_else(|| ko.get(key))
    } else {
        ko.get(key)
    };
    let Some(text) = text.and_then(|v| v.as_str()) else {
        return format!("Unknown UI translation key: {key}");
    };
    #[cfg(target_os = "macos")]
    let text = &*mac_text(text);
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = rest.find('{') {
        out.push_str(&rest[..i]);
        let tail = &rest[i + 1..];
        match tail.find('}') {
            Some(j) if j > 0 && tail[..j].chars().all(|c| c.is_ascii_alphanumeric() || c == '_') => {
                let name = &tail[..j];
                match values.iter().find(|(k, _)| *k == name) {
                    Some((_, v)) => out.push_str(v),
                    None => {
                        out.push('{');
                        out.push_str(name);
                        out.push('}');
                    }
                }
                rest = &tail[j + 1..];
            }
            _ => {
                out.push('{');
                rest = tail;
            }
        }
    }
    out.push_str(rest);
    out
}

pub fn l(key: &str) -> String {
    t(key, &[])
}
