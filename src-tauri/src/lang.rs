//! Windows'un kendi gösterdiği yazıların dili (tepsi, bildirim). Arayüzünki `ui/i18n.js`.
use std::sync::LazyLock;
use windows::Win32::Globalization::GetUserDefaultUILanguage;

static TURKISH: LazyLock<bool> = LazyLock::new(|| unsafe { GetUserDefaultUILanguage() } & 0x3ff == 0x1f);

/// Windows Türkçeyse ilki, değilse ikincisi.
pub fn say<T>(tr: T, en: T) -> T {
    if *TURKISH { tr } else { en }
}
