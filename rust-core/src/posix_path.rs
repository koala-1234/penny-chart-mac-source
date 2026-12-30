//! `path.posix` of Node for the macOS edition: the ported modules carry the win32 rules (`\`, drive letters), which would turn
//! every path of a Mac into one file name. Compiled on every system so the tests run on the Windows build PC as well.

/// `path.normalize`
pub fn normalize(p: &str) -> String {
    if p.is_empty() {
        return ".".into();
    }
    let absolute = p.starts_with('/');
    let mut out: Vec<&str> = Vec::new();
    for seg in p.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                if out.last().is_some_and(|l| *l != "..") {
                    out.pop();
                } else if !absolute {
                    out.push("..");
                }
            }
            x => out.push(x),
        }
    }
    let mut body = out.join("/");
    if p.ends_with('/') && !body.is_empty() {
        body.push('/');
    }
    match (absolute, body.is_empty()) {
        (true, _) => format!("/{body}"),
        (false, true) => if p.ends_with('/') { "./".into() } else { ".".into() },
        _ => body,
    }
}

/// `path.join(a, b, ...)`
pub fn join(parts: &[&str]) -> String {
    let v: Vec<&str> = parts.iter().copied().filter(|p| !p.is_empty()).collect();
    if v.is_empty() { ".".into() } else { normalize(&v.join("/")) }
}

/// `path.resolve(p)` with `cwd` as the process folder
pub fn resolve_in(cwd: &str, p: &str) -> String {
    let full = if p.starts_with('/') { p.to_string() } else { format!("{cwd}/{p}") };
    let n = normalize(&full);
    if n.len() > 1 { n.trim_end_matches('/').to_string() } else { n }
}
pub fn resolve(p: &str) -> String {
    resolve_in(&std::env::current_dir().map(|d| d.to_string_lossy().into_owned()).unwrap_or_default(), p)
}

/// `path.dirname`
pub fn dirname(p: &str) -> String {
    let t = p.trim_end_matches('/');
    if t.is_empty() {
        return if p.starts_with('/') { "/".into() } else { ".".into() };
    }
    match t.rfind('/') {
        Some(0) => "/".into(),
        Some(i) => t[..i].trim_end_matches('/').to_string(),
        None => ".".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // expected values: Node 24 `path.posix.*`
    #[test]
    fn like_node_posix() {
        for (p, want) in [("", "."), ("/", "/"), ("/a//b/./c/..", "/a/b"), ("a/../..", ".."), ("/../x", "/x"), ("a/b/", "a/b/"), ("./", "./"), ("/a/", "/a/")] {
            assert_eq!(normalize(p), want, "normalize {p}");
        }
        assert_eq!(join(&["/Users/kim/Pictures", "Penny Chart"]), "/Users/kim/Pictures/Penny Chart");
        assert_eq!(join(&["", ""]), ".");
        assert_eq!(join(&["/a", "../b", "c.png"]), "/b/c.png");
        for (p, want) in [("/Users/kim/", "/Users/kim"), ("x/../y", "/w/y"), ("/", "/"), ("", "/w")] {
            assert_eq!(resolve_in("/w", p), want, "resolve {p}");
        }
        for (p, want) in [("/a/b.png", "/a"), ("/a", "/"), ("/", "/"), ("a", "."), ("", "."), ("/a/b/", "/a")] {
            assert_eq!(dirname(p), want, "dirname {p}");
        }
    }
}
