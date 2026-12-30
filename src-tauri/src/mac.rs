//! macOS side of the host: everything win32.rs / WebView2 do on Windows. Nothing here is compiled for Windows.
//! - `setup_env`: the ported modules read USERPROFILE / APPDATA / LOCALAPPDATA / COMPUTERNAME; they get the Mac folders once,
//!   first thing in `main`. An app started from Finder has a bare PATH, so the usual CLI folders are added.
//! - `protect` / `unprotect`: AES-256-GCM with a random key that lives in the login Keychain (never in a file).
//! - page hooks WebKit leaves out: alert / confirm / prompt, `window.close()`, the save dialog of a download, the picture of a page.
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, ProtocolObject, Sel};
use objc2::{define_class, msg_send, sel, AnyThread, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSBitmapImageFileType, NSBitmapImageRep, NSImage, NSModalResponse, NSModalResponseOK, NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypePNG, NSPasteboardTypeString, NSPasteboardTypeTIFF, NSSavePanel, NSTextField, NSWindow};
use objc2_foundation::{NSArray, NSBundle, NSData, NSDictionary, NSError, NSObject, NSObjectProtocol, NSPoint, NSRect, NSSize, NSString, NSURL};
use objc2_user_notifications::*;
use objc2_web_kit::WKWebView;
use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::{CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

// ---------------------------------------------------------------- process

/// First call in `main`, before any thread exists.
pub fn setup_env() {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/"));
    let support = home.join("Library").join("Application Support");
    let unset = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).is_none();
    for (k, v) in [("USERPROFILE", &home), ("APPDATA", &support), ("LOCALAPPDATA", &support)] {
        if unset(k) {
            std::env::set_var(k, v);
        }
    }
    if unset("COMPUTERNAME") {
        std::env::set_var("COMPUTERNAME", hostname());
    }
    if unset("PENNY_HOST_LOG") {
        // a Mac app has no console: the log a tester can send
        let dir = home.join("Library").join("Logs").join("Penny Chart");
        let file = dir.join("host.log");
        if std::fs::create_dir_all(&dir).is_ok() {
            if std::fs::metadata(&file).is_ok_and(|m| m.len() > 2_000_000) {
                let _ = std::fs::rename(&file, dir.join("host.old.log"));
            }
            std::env::set_var("PENNY_HOST_LOG", file);
        }
    }
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    let mut more: Vec<PathBuf> = ["/opt/homebrew/bin", "/usr/local/bin"].iter().map(PathBuf::from).collect();
    more.extend([".local/bin", ".claude/local", ".npm-global/bin", ".bun/bin", ".opencode/bin", ".grok/bin", ".volta/bin"].iter().map(|d| home.join(d)));
    if let Ok(rd) = std::fs::read_dir(home.join(".nvm/versions/node")) {
        more.extend(rd.flatten().map(|e| e.path().join("bin")));
    }
    for d in more {
        if d.is_dir() && !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    if let Ok(p) = std::env::join_paths(dirs) {
        std::env::set_var("PATH", p);
    }
}

pub fn hostname() -> String {
    let mut b = [0u8; 256];
    if unsafe { libc::gethostname(b.as_mut_ptr().cast(), b.len() - 1) } != 0 {
        return "Mac".into();
    }
    let s = CStr::from_bytes_until_nul(&b).map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let s = s.strip_suffix(".local").unwrap_or(&s).to_string();
    if s.is_empty() { "Mac".into() } else { s }
}

pub fn pid_alive(pid: u32) -> bool {
    pid != 0 && (unsafe { libc::kill(pid as i32, 0) } == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM))
}
pub fn wait_pid(pid: u32, ms: u64) {
    let end = std::time::Instant::now() + std::time::Duration::from_millis(ms);
    while pid_alive(pid) && std::time::Instant::now() < end {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
}
/// `taskkill /T /F`: the process and everything it started.
pub fn kill_tree(pid: u32) {
    let out = std::process::Command::new("/bin/ps").args(["-axo", "pid=,ppid="]).output().map(|o| o.stdout).unwrap_or_default();
    let rows: Vec<(i32, i32)> = String::from_utf8_lossy(&out)
        .lines()
        .filter_map(|l| {
            let mut it = l.split_whitespace().filter_map(|x| x.parse().ok());
            Some((it.next()?, it.next()?))
        })
        .collect();
    let mut all = vec![pid as i32];
    let mut i = 0;
    while i < all.len() {
        let kids: Vec<i32> = rows.iter().filter(|(p, pp)| *pp == all[i] && !all.contains(p)).map(|(p, _)| *p).collect();
        all.extend(kids);
        i += 1;
    }
    for p in all.into_iter().filter(|p| *p > 1) {
        unsafe { libc::kill(p, libc::SIGKILL) };
    }
}
/// `which -a name`
pub fn which(name: &str) -> Vec<String> {
    use std::os::unix::fs::PermissionsExt as _;
    let Some(path) = std::env::var_os("PATH") else { return vec![] };
    std::env::split_paths(&path)
        .map(|d| d.join(name))
        .filter(|f| std::fs::metadata(f).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0))
        .map(|f| f.to_string_lossy().into_owned())
        .collect()
}
/// `<exe> args` in a Terminal window (the sign-in of a command line tool), with one environment variable when given.
pub fn run_in_terminal(exe: &str, args: &[&str], env: Option<(&str, &str)>) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt as _;
    let q = |s: &str| format!("'{}'", s.replace('\'', r"'\''"));
    let mut sh = String::from("#!/bin/sh\nrm -f \"$0\"\n");
    if let Some((k, v)) = env {
        sh.push_str(&format!("export {k}={}\n", q(v)));
    }
    sh.push_str(&format!("PATH={}\nexport PATH\n{}", q(&std::env::var("PATH").unwrap_or_default()), q(exe)));
    for a in args {
        sh.push(' ');
        sh.push_str(&q(a));
    }
    sh.push('\n');
    static N: AtomicU64 = AtomicU64::new(1);
    let f = std::env::temp_dir().join(format!("penny-login-{}-{}.command", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
    std::fs::write(&f, sh).map_err(|e| e.to_string())?;
    std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    let st = std::process::Command::new("/usr/bin/open").args(["-a", "Terminal"]).arg(&f).status().map_err(|e| e.to_string())?;
    if st.success() { Ok(()) } else { Err(format!("open: {st}")) }
}

// ---------------------------------------------------------------- system values

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(state: i32, kind: u32) -> f64;
}
pub fn idle_seconds() -> f64 {
    let s = unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) }; // combined session, any input
    if s.is_finite() && s > 0.0 { s.floor() } else { 0.0 }
}
pub fn free_space(dir: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt as _;
    let c = CString::new(dir.as_os_str().as_bytes()).ok()?;
    let mut st: libc::statvfs = unsafe { std::mem::zeroed() };
    (unsafe { libc::statvfs(c.as_ptr(), &mut st) } == 0).then(|| st.f_bavail as u64 * st.f_frsize as u64)
}
fn sysctl_text(name: &CStr) -> Option<String> {
    let mut b = [0u8; 128];
    let mut n = b.len() - 1;
    if unsafe { libc::sysctlbyname(name.as_ptr(), b.as_mut_ptr().cast(), &mut n, std::ptr::null_mut(), 0) } != 0 {
        return None;
    }
    CStr::from_bytes_until_nul(&b).ok().map(|s| s.to_string_lossy().into_owned())
}
pub fn os_release() -> String {
    format!("macOS {}", sysctl_text(c"kern.osproductversion").unwrap_or_default())
}
pub fn total_mem_gb() -> u64 {
    let (mut v, mut n) = (0u64, 8usize);
    unsafe { libc::sysctlbyname(c"hw.memsize".as_ptr(), (&mut v as *mut u64).cast(), &mut n, std::ptr::null_mut(), 0) };
    (v as f64 / 1_073_741_824.0).round() as u64
}
/// (year, month, day, hour, minute, second) of the local clock
pub fn local_time() -> (i32, i32, i32, i32, i32, i32) {
    unsafe {
        let t = libc::time(std::ptr::null_mut());
        let mut tm: libc::tm = std::mem::zeroed();
        libc::localtime_r(&t, &mut tm);
        (tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec)
    }
}
pub struct Net {
    pub name: String,
    pub address: String,
    pub internal: bool,
    pub mac: Option<[u8; 6]>,
}
/// Adapters that are up and have an IPv4 address (VPN tunnels and AirDrop links left out), with their hardware address.
pub fn interfaces() -> Vec<Net> {
    let (mut out, mut macs): (Vec<Net>, HashMap<String, [u8; 6]>) = (vec![], HashMap::new());
    unsafe {
        let mut list: *mut libc::ifaddrs = std::ptr::null_mut();
        if libc::getifaddrs(&mut list) != 0 {
            return out;
        }
        let mut p = list;
        while !p.is_null() {
            let i = &*p;
            p = i.ifa_next;
            if i.ifa_addr.is_null() || i.ifa_flags & libc::IFF_UP as u32 == 0 {
                continue;
            }
            let name = CStr::from_ptr(i.ifa_name).to_string_lossy().into_owned();
            if ["utun", "awdl", "llw", "bridge", "vmenet", "ipsec", "ppp"].iter().any(|x| name.starts_with(x)) {
                continue;
            }
            match (*i.ifa_addr).sa_family as i32 {
                libc::AF_INET => {
                    let a = &*(i.ifa_addr as *const libc::sockaddr_in);
                    let b = a.sin_addr.s_addr.to_ne_bytes();
                    out.push(Net { name, address: format!("{}.{}.{}.{}", b[0], b[1], b[2], b[3]), internal: i.ifa_flags & libc::IFF_LOOPBACK as u32 != 0, mac: None });
                }
                libc::AF_LINK => {
                    let d = i.ifa_addr as *const libc::sockaddr_dl;
                    if (*d).sdl_alen == 6 {
                        let from = std::ptr::addr_of!((*d).sdl_data).cast::<u8>().add((*d).sdl_nlen as usize);
                        let mut m = [0u8; 6];
                        std::ptr::copy_nonoverlapping(from, m.as_mut_ptr(), 6);
                        macs.insert(name, m);
                    }
                }
                _ => {}
            }
        }
        libc::freeifaddrs(list);
    }
    for n in &mut out {
        n.mac = macs.get(&n.name).copied().filter(|m| m.iter().any(|b| *b != 0));
    }
    out
}

// ---------------------------------------------------------------- stored secrets

const BLOB: &[u8] = b"PNK1";
const SERVICE: &str = "Penny Chart";
const ACCOUNT: &str = "storage-key";
static KEY: Mutex<Option<Result<[u8; 32], String>>> = Mutex::new(None);
const NO_KEY: &str = "Keychain: there is no Penny Chart key on this Mac";

/// The key from the login Keychain. `make`: a missing one is made (only to store something: with none there is nothing to open).
/// A key that cannot be read is an error, never replaced: a new one would make every stored secret unreadable. After a refusal
/// the person is not asked again until the next start; anything else (Keychain locked or busy) is tried again at the next use.
fn key(make: bool) -> Result<[u8; 32], String> {
    use security_framework::passwords::{get_generic_password, set_generic_password};
    const NOT_FOUND: i32 = -25300;
    const REFUSED: [i32; 2] = [-128, -25293]; // errSecUserCanceled, errSecAuthFailed
    let mut g = KEY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(r) = &*g {
        return r.clone();
    }
    let mut keep = true;
    let r = match get_generic_password(SERVICE, ACCOUNT) {
        Ok(v) => v.try_into().map_err(|_| "Keychain: the Penny Chart key has a wrong length".to_string()),
        Err(e) if e.code() == NOT_FOUND && !make => return Err(NO_KEY.into()),
        Err(e) if e.code() == NOT_FOUND => {
            let mut k = [0u8; 32];
            getrandom::getrandom(&mut k).map_err(|e| e.to_string())?;
            match set_generic_password(SERVICE, ACCOUNT, &k) {
                Ok(()) => Ok(k),
                Err(e) => {
                    keep = REFUSED.contains(&e.code());
                    Err(format!("Keychain: {e}"))
                }
            }
        }
        Err(e) => {
            keep = REFUSED.contains(&e.code());
            Err(format!("Keychain: {e}"))
        }
    };
    if keep {
        *g = Some(r.clone());
    }
    r
}
fn cipher(make: bool) -> Result<aes_gcm::Aes256Gcm, String> {
    use aes_gcm::aead::KeyInit as _;
    aes_gcm::Aes256Gcm::new_from_slice(&key(make)?).map_err(|e| e.to_string())
}
pub fn protect(b: &[u8]) -> Result<Vec<u8>, String> {
    use aes_gcm::aead::Aead as _;
    let mut n = [0u8; 12];
    getrandom::getrandom(&mut n).map_err(|e| e.to_string())?;
    let c = cipher(true)?.encrypt(aes_gcm::Nonce::from_slice(&n), b).map_err(|e| e.to_string())?;
    Ok([BLOB, &n, &c].concat())
}
pub fn unprotect(b: &[u8]) -> Result<Vec<u8>, String> {
    use aes_gcm::aead::Aead as _;
    if !is_blob(b) {
        return Err("not protected on this Mac".into());
    }
    cipher(false)?.decrypt(aes_gcm::Nonce::from_slice(&b[4..16]), &b[16..]).map_err(|_| "cannot be decrypted with the key of this Mac".into())
}
pub fn is_blob(b: &[u8]) -> bool {
    b.len() >= BLOB.len() + 12 + 16 && b.starts_with(BLOB)
}

// ---------------------------------------------------------------- web view

/// The WebKit store of a folder that Windows gives its own WebView2 data folder (macOS 14+, older systems share one store).
pub fn store_id(folder: &Path) -> [u8; 16] {
    use sha2::Digest as _;
    let mut id: [u8; 16] = sha2::Sha256::digest(folder.to_string_lossy().as_bytes())[..16].try_into().unwrap();
    id[6] = id[6] & 0x0f | 0x40; // a version 4 UUID
    id[8] = id[8] & 0x3f | 0x80;
    id
}

thread_local! {
    /// web view -> its window (main thread only)
    static VIEWS: RefCell<HashMap<usize, tauri::WebviewWindow>> = RefCell::new(HashMap::new());
}

fn png_of(img: &NSImage) -> Option<Vec<u8>> {
    let rep = NSBitmapImageRep::imageRepWithData(&*img.TIFFRepresentation()?)?;
    let none = NSDictionary::new();
    let d = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &none) }?;
    Some(d.to_vec())
}
/// The visible page as PNG (device pixels) and its zoom.
pub async fn capture(win: &tauri::WebviewWindow) -> Result<(Vec<u8>, f64), String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(Vec<u8>, f64), String>>();
    win.with_webview(move |pw| unsafe {
        let wv = &*(pw.inner() as *const WKWebView);
        let zoom = wv.pageZoom();
        let tx = Mutex::new(Some(tx));
        let done = block2::RcBlock::new(move |img: *mut NSImage, e: *mut NSError| {
            let r = match img.as_ref().and_then(png_of) {
                Some(b) => Ok((b, if zoom > 0.0 { zoom } else { 1.0 })),
                None => Err(e.as_ref().map(|e| e.localizedDescription().to_string()).unwrap_or_else(|| "takeSnapshot failed".into())),
            };
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(r);
            }
        });
        wv.takeSnapshotWithConfiguration_completionHandler(None, &done);
    })
    .map_err(|e| e.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(20), rx).await.map_err(|_| "takeSnapshot timeout".to_string())?.map_err(|_| "takeSnapshot failed".to_string())?
}

/// Called for every window: page dialogs and `window.close()`. wry's UI delegate has neither, so both do nothing by themselves.
pub fn attach(window: &tauri::WebviewWindow) {
    let w = window.clone();
    let _ = window.with_webview(move |pw| unsafe {
        let view = pw.inner() as *mut AnyObject;
        let id = view as usize;
        w.on_window_event(move |e| {
            if matches!(e, tauri::WindowEvent::Destroyed) {
                VIEWS.with(|v| v.borrow_mut().remove(&id));
            }
        });
        VIEWS.with(|v| v.borrow_mut().insert(id, w));
        let delegate: Option<Retained<AnyObject>> = msg_send![&*view, UIDelegate];
        let Some(delegate) = delegate else { return };
        static ADDED: OnceLock<()> = OnceLock::new();
        ADDED.get_or_init(|| {
            let cls = delegate.class() as *const AnyClass as *mut AnyClass;
            let add = |s: Sel, f: Imp, types: &CStr| {
                let _ = objc2::ffi::class_addMethod(cls, s, f, types.as_ptr());
            };
            type Alert = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject, *mut NSString, *mut AnyObject, *mut DoneVoid);
            type Confirm = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject, *mut NSString, *mut AnyObject, *mut DoneBool);
            type Prompt = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject, *mut NSString, *mut NSString, *mut AnyObject, *mut DoneText);
            type Close = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject);
            add(sel!(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:), std::mem::transmute::<Alert, Imp>(on_alert), c"v@:@@@@?");
            add(sel!(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:), std::mem::transmute::<Confirm, Imp>(on_confirm), c"v@:@@@@?");
            add(sel!(webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:), std::mem::transmute::<Prompt, Imp>(on_prompt), c"v@:@@@@@?");
            add(sel!(webViewDidClose:), std::mem::transmute::<Close, Imp>(on_close), c"v@:@");
        });
        // WebKit asks which methods the delegate has only when it is set
        let none: *mut AnyObject = std::ptr::null_mut();
        let _: () = msg_send![&*view, setUIDelegate: none];
        let _: () = msg_send![&*view, setUIDelegate: &*delegate];
    });
}

type DoneVoid = block2::Block<dyn Fn()>;
type DoneBool = block2::Block<dyn Fn(Bool)>;
type DoneText = block2::Block<dyn Fn(*mut NSString)>;

/// A sheet on the page's window; `done(ok, text)` once. A page without a visible window (a worker) gets "cancel".
fn ask(view: *mut AnyObject, message: *mut NSString, cancel: bool, input: Option<String>, done: impl Fn(bool, String) + 'static) {
    let mtm = MainThreadMarker::new().expect("web view callbacks run on the main thread");
    let win = VIEWS.with(|v| v.borrow().get(&(view as usize)).cloned());
    let ns = win.filter(|w| w.is_visible().unwrap_or(false)).and_then(|w| w.ns_window().ok()).map(|p| p as *mut NSWindow);
    let Some(ns) = ns.and_then(|p| unsafe { Retained::retain(p) }) else { return done(false, String::new()) };
    let ko = crate::mods::main_locale::language() != "en";
    let a = NSAlert::new(mtm);
    a.setMessageText(&NSString::from_str("Penny Chart"));
    if let Some(m) = unsafe { message.as_ref() } {
        a.setInformativeText(m);
    }
    a.addButtonWithTitle(&NSString::from_str(if ko { "확인" } else { "OK" }));
    if cancel {
        a.addButtonWithTitle(&NSString::from_str(if ko { "취소" } else { "Cancel" }));
    }
    let field = input.map(|t| {
        let f = NSTextField::initWithFrame(NSTextField::alloc(mtm), NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(280.0, 24.0)));
        f.setStringValue(&NSString::from_str(&t));
        a.setAccessoryView(Some(&f));
        f
    });
    let keep = a.clone();
    let end = block2::RcBlock::new(move |r: NSModalResponse| {
        let _ = &keep;
        done(r == NSAlertFirstButtonReturn, field.as_ref().map(|f| f.stringValue().to_string()).unwrap_or_default());
    });
    a.beginSheetModalForWindow_completionHandler(&ns, Some(&end));
}
unsafe extern "C-unwind" fn on_alert(_t: *mut AnyObject, _s: Sel, view: *mut AnyObject, msg: *mut NSString, _f: *mut AnyObject, done: *mut DoneVoid) {
    let Some(done) = block2::RcBlock::copy(done) else { return };
    ask(view, msg, false, None, move |_, _| done.call(()));
}
unsafe extern "C-unwind" fn on_confirm(_t: *mut AnyObject, _s: Sel, view: *mut AnyObject, msg: *mut NSString, _f: *mut AnyObject, done: *mut DoneBool) {
    let Some(done) = block2::RcBlock::copy(done) else { return };
    ask(view, msg, true, None, move |ok, _| done.call((Bool::new(ok),)));
}
unsafe extern "C-unwind" fn on_prompt(_t: *mut AnyObject, _s: Sel, view: *mut AnyObject, msg: *mut NSString, text: *mut NSString, _f: *mut AnyObject, done: *mut DoneText) {
    let Some(done) = block2::RcBlock::copy(done) else { return };
    let text = text.as_ref().map(|t| t.to_string()).unwrap_or_default();
    ask(view, msg, true, Some(text), move |ok, t| {
        let s = NSString::from_str(&t);
        done.call((if ok { Retained::as_ptr(&s) as *mut NSString } else { std::ptr::null_mut() },));
    });
}
/// `window.close()`: the window goes with its page (wins::close_with_page on Windows).
unsafe extern "C-unwind" fn on_close(_t: *mut AnyObject, _s: Sel, view: *mut AnyObject) {
    if let Some(w) = VIEWS.with(|v| v.borrow().get(&(view as usize)).cloned()) {
        tauri::async_runtime::spawn(async move {
            let _ = w.destroy();
        });
    }
}

/// A download asks where to save (page_ui.rs `download`). Main thread. False = cancelled.
pub fn ask_download(ev: tauri::webview::DownloadEvent<'_>) -> bool {
    let tauri::webview::DownloadEvent::Requested { destination, .. } = ev else { return true };
    let Some(mtm) = MainThreadMarker::new() else { return true };
    let p = NSSavePanel::savePanel(mtm);
    if let Some(n) = destination.file_name() {
        p.setNameFieldStringValue(&NSString::from_str(&n.to_string_lossy()));
    }
    if p.runModal() != NSModalResponseOK {
        return false;
    }
    let Some(to) = p.URL().and_then(|u| u.path()).map(|s| PathBuf::from(s.to_string())) else { return false };
    // WebKit does not write over a file; the panel has asked about replacing it
    if to.is_file() && std::fs::remove_file(&to).is_err() {
        return false;
    }
    *destination = to;
    true
}

/// A dead page process (wins.rs `reload_dead_page`): into the error list, and the page again, twice at most per window.
pub fn page_died(w: &tauri::Webview) {
    static TIMES: Mutex<Option<HashMap<String, u32>>> = Mutex::new(None);
    let url = w.url().map(|u| u.to_string()).unwrap_or_default();
    let own = url.strip_prefix(crate::wins::APP_BASE).map(String::from);
    let again = own.is_some() && {
        let mut g = TIMES.lock().unwrap();
        let n = g.get_or_insert_with(HashMap::new).entry(w.label().to_string()).or_default();
        *n += 1;
        *n <= 2
    };
    crate::host::log(&format!("page process gone: {url} reload={again}"));
    let page = own.unwrap_or(url);
    let msg = crate::mods::main_locale::t("en103.main.errlog.renderGone", &[("reason", "crashed".into()), ("code", "0".into())]);
    tauri::async_runtime::spawn(async move { crate::mods::error_log::record("window", "crash", &msg, "", &page) });
    if again {
        let _ = w.reload();
    }
}

// ---------------------------------------------------------------- menu bar

/// Quit goes through the app's own quit order; no "Close Window" item, so Cmd+W reaches the page as its Ctrl+W.
pub fn menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem as P, Submenu};
    let ko = crate::mods::main_locale::language() != "en";
    let s = |k: &'static str, e: &'static str| Some(if ko { k } else { e });
    let name = Submenu::with_items(
        app,
        "Penny Chart",
        true,
        &[
            &P::hide(app, s("Penny Chart 가리기", "Hide Penny Chart"))?,
            &P::hide_others(app, s("기타 가리기", "Hide Others"))?,
            &P::separator(app)?,
            &MenuItem::with_id(app, "app-quit", s("Penny Chart 종료", "Quit Penny Chart").unwrap(), true, Some("Cmd+Q"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        s("편집", "Edit").unwrap(),
        true,
        &[
            &P::undo(app, s("실행 취소", "Undo"))?,
            &P::redo(app, s("다시 실행", "Redo"))?,
            &P::separator(app)?,
            &P::cut(app, s("오려두기", "Cut"))?,
            &P::copy(app, s("복사하기", "Copy"))?,
            &P::paste(app, s("붙여넣기", "Paste"))?,
            &P::select_all(app, s("전체 선택", "Select All"))?,
        ],
    )?;
    let window = Submenu::with_items(app, s("윈도우", "Window").unwrap(), true, &[&P::minimize(app, s("최소화", "Minimize"))?])?;
    Menu::with_items(app, &[&name, &edit, &window])
}

// ---------------------------------------------------------------- clipboard

pub fn clipboard_has_image() -> bool {
    unsafe {
        let types = NSArray::from_slice(&[NSPasteboardTypePNG, NSPasteboardTypeTIFF]);
        NSPasteboard::generalPasteboard().availableTypeFromArray(&types).is_some()
    }
}
/// Picture and text in one clipboard entry.
pub fn clipboard_write(png: &[u8], text: &str) -> Result<(), String> {
    unsafe {
        let p = NSPasteboard::generalPasteboard();
        p.clearContents();
        let ok = p.setData_forType(Some(&NSData::with_bytes(png)), NSPasteboardTypePNG) && p.setString_forType(&NSString::from_str(text), NSPasteboardTypeString);
        if ok { Ok(()) } else { Err("the clipboard did not take the picture".into()) }
    }
}
/// The path of a file just dropped on a page, by its name ('' when the last drag had none).
pub fn dropped_file(name: &str) -> String {
    let p = unsafe { NSPasteboard::pasteboardWithName(NSPasteboardNameDrag) };
    let Some(items) = p.pasteboardItems() else { return String::new() };
    let kind = NSString::from_str("public.file-url");
    items
        .iter()
        .filter_map(|i| NSURL::URLWithString(&*i.stringForType(&kind)?)?.path())
        .map(|p| p.to_string())
        .find(|p| {
            use unicode_normalization::UnicodeNormalization as _; // Finder names may be decomposed (NFD)
            Path::new(p).file_name().is_some_and(|n| n.to_string_lossy().nfc().eq(name.nfc()))
        })
        .unwrap_or_default()
}

// ---------------------------------------------------------------- notifications

pub mod toast {
    use super::*;
    pub type OnClick = Arc<dyn Fn() + Send + Sync>;
    static CLICKS: Mutex<Option<HashMap<String, OnClick>>> = Mutex::new(None);
    static NEXT: AtomicU64 = AtomicU64::new(1);

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "PennyNotificationDelegate"]
        struct Delegate;
        unsafe impl NSObjectProtocol for Delegate {}
        unsafe impl UNUserNotificationCenterDelegate for Delegate {
            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn present(&self, _c: &UNUserNotificationCenter, _n: &UNNotification, done: &block2::DynBlock<dyn Fn(UNNotificationPresentationOptions)>) {
                // also while the app is in front, as on Windows
                done.call((UNNotificationPresentationOptions::Banner | UNNotificationPresentationOptions::List | UNNotificationPresentationOptions::Sound,));
            }
            #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
            fn response(&self, _c: &UNUserNotificationCenter, r: &UNNotificationResponse, done: &block2::DynBlock<dyn Fn()>) {
                let id = r.notification().request().identifier().to_string();
                let f = CLICKS.lock().unwrap().as_mut().and_then(|m| m.remove(&id));
                if let Some(f) = f {
                    f();
                }
                done.call(());
            }
        }
    );
    unsafe impl Send for Delegate {}
    unsafe impl Sync for Delegate {}

    /// None outside an app bundle (a bare binary): the notification centre raises an exception there.
    fn center() -> Option<Retained<UNUserNotificationCenter>> {
        NSBundle::mainBundle().bundleIdentifier()?;
        let c = UNUserNotificationCenter::currentNotificationCenter();
        static D: OnceLock<Retained<Delegate>> = OnceLock::new();
        let d = D.get_or_init(|| unsafe { msg_send![Delegate::alloc(), init] });
        c.setDelegate(Some(ProtocolObject::from_ref(&**d)));
        Some(c)
    }
    /// At start: the delegate must be there before a click on an old notification is delivered.
    pub fn prepare() {
        let _ = center();
    }
    /// The first one asks for the permission (macOS shows its own question). False when macOS refused it.
    pub fn show(title: &str, body: &str, silent: bool, on_click: Option<OnClick>) -> bool {
        let Some(c) = center() else { return false };
        let (tx, rx) = std::sync::mpsc::channel();
        let done = block2::RcBlock::new(move |ok: Bool, _e: *mut NSError| {
            let _ = tx.send(ok.as_bool());
        });
        c.requestAuthorizationWithOptions_completionHandler(UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound, &done);
        if !rx.recv_timeout(std::time::Duration::from_secs(120)).unwrap_or(false) {
            crate::host::log("notification: not allowed in System Settings");
            return false;
        }
        let m = UNMutableNotificationContent::new();
        m.setTitle(&NSString::from_str(title));
        m.setBody(&NSString::from_str(body));
        if !silent {
            m.setSound(Some(&UNNotificationSound::defaultSound()));
        }
        let id = format!("penny-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::SeqCst));
        if let Some(f) = on_click {
            CLICKS.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.clone(), f);
        }
        let r = UNNotificationRequest::requestWithIdentifier_content_trigger(&NSString::from_str(&id), &m, None);
        c.addNotificationRequest_withCompletionHandler(&r, None);
        true
    }
    pub fn close_all() {
        if let Some(c) = center() {
            c.removeAllDeliveredNotifications();
        }
    }
}
