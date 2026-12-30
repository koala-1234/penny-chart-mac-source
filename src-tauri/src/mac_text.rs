//! Page text for WebKit (macOS edition). Compiled for the tests as well, so they run on the Windows build PC.

/// Served css / html / js: WebKit drops the declaration `-webkit-app-region` (the shim reads it to move the window), so it
/// becomes a custom property; and it knows `user-select` only with its prefix. None = nothing to change.
pub fn page_text(s: &str) -> Option<String> {
    const SEL: &str = "user-select:";
    if !s.contains("-webkit-app-region") && !s.contains(SEL) {
        return None;
    }
    let s = s.replace("-webkit-app-region", "--penny-app-region");
    let mut out = String::with_capacity(s.len() + 256);
    let mut rest = s.as_str();
    while let Some(i) = rest.find(SEL) {
        out.push_str(&rest[..i]);
        let value = &rest[i + SEL.len()..];
        let end = value.find([';', '}', '"', '\'', '`', '\n']).unwrap_or(value.len());
        if !rest[..i].ends_with('-') {
            out.push_str("-webkit-user-select:");
            out.push_str(&value[..end]);
            out.push(';');
        }
        out.push_str(SEL);
        out.push_str(&value[..end]);
        rest = &value[end..];
    }
    out.push_str(rest);
    Some(out)
}

/// The pop-up's own drag script (options_popup.rs POPUP_JS) with the custom property. It is inherited, so an element whose
/// parent has the same value did not set it itself: the walk goes on to the parent, past buttons and inputs, as before.
pub fn popup_js(js: &str) -> String {
    js.replace(
        "r=String(cs.getPropertyValue('-webkit-app-region')||cs.appRegion||'').trim();",
        "g=function(x){return x?getComputedStyle(x).getPropertyValue('--penny-app-region').trim():'';},r=g(el);if(r===g(el.parentElement))continue;",
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn webkit_page_text() {
        assert_eq!(page_text("a{color:red}"), None);
        assert_eq!(page_text(".b{-webkit-app-region:drag;color:red}").unwrap(), ".b{--penny-app-region:drag;color:red}");
        assert_eq!(page_text("a{user-select:none}b{user-select:text!important;x:y}").unwrap(), "a{-webkit-user-select:none;user-select:none}b{-webkit-user-select:text!important;user-select:text!important;x:y}");
        assert_eq!(page_text("a{-webkit-user-select:none;user-select:none}").unwrap(), "a{-webkit-user-select:none;-webkit-user-select:none;user-select:none}");
        assert_eq!(page_text("s='user-select:none'+x").unwrap(), "s='-webkit-user-select:none;user-select:none'+x");
    }
    #[test]
    fn popup_script_is_adapted() {
        let js = crate::mods::options_popup::POPUP_JS;
        let m = popup_js(js);
        assert!(m != js && !m.contains("app-region')||") && m.contains("continue;if(r==='no-drag')return;"));
    }
}
