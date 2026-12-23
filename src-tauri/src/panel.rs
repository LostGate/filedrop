//! Masaüstünün sağ üst köşesinden açılan panel.
//! Ne zaman açılıp kapanacağına `Machine` karar verir; Windows çağrıları altta.
use crate::server::Shared;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use std::sync::Mutex;
use std::time::Duration;
use tauri::WebviewWindow;
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::*;

/// Pencerenin boyutu. Panelin gölgesi için kenarlarda pay vardır.
pub const WIDTH: f64 = 420.0;
pub const HEIGHT: f64 = 700.0;
/// Fareyi bekleyen köşe, ölçeklenmemiş piksel.
const CORNER: f64 = 28.0;
const TICK: u32 = 40;
/// Köşeden geçip gitmek açmasın.
const DWELL: u32 = 120;
/// Panelden çıkınca kapanmadan önceki bekleme.
const LEAVE: u32 = 450;
/// Tepsiden açılıp hiç dokunulmazsa.
const UNTOUCHED: u32 = 6000;
/// Kapanma animasyonu bitince pencere gizlenir.
const FADE: u64 = 380;

/// Sayfanın ve tepsinin panele söyledikleri.
#[derive(Default)]
pub struct Signals {
    /// Dosya seçici açık ya da yazı yazılıyor: kapanma.
    pub hold: bool,
    pub close: bool,
    pub open: bool,
    /// Panelin görünen yüksekliği.
    pub height: f64,
}
pub type Panel = Mutex<Signals>;

#[derive(Default)]
struct Machine {
    open: bool,
    /// Fare panele girdi mi?
    entered: bool,
    dwell: u32,
    away: u32,
    /// Esc ile kapanınca, köşeden ayrılmadan yeniden açılmasın.
    blocked: bool,
}

struct Input {
    corner: bool,
    inside: bool,
    hold: bool,
    open: bool,
    close: bool,
}

#[derive(Debug, PartialEq)]
enum Action {
    None,
    Open,
    Close,
}

impl Machine {
    fn step(&mut self, i: Input) -> Action {
        if !i.corner {
            self.blocked = false;
        }
        if !self.open {
            self.dwell = if i.corner && !self.blocked { self.dwell + TICK } else { 0 };
            if i.open || self.dwell >= DWELL {
                *self = Machine { open: true, ..Default::default() };
                return Action::Open;
            }
            return Action::None;
        }
        if i.close {
            *self = Machine { blocked: true, ..Default::default() };
            return Action::Close;
        }
        if i.inside || i.corner {
            self.entered = true;
            self.away = 0;
        } else if i.hold || i.open {
            self.away = 0;
        } else {
            self.away += TICK;
            if self.away >= if self.entered { LEAVE } else { UNTOUCHED } {
                *self = Machine::default();
                return Action::Close;
            }
        }
        Action::None
    }
}

#[derive(Clone, Copy)]
struct Screen {
    work: RECT,
    full: RECT,
    scale: f64,
}

impl Screen {
    fn px(&self, v: f64) -> i32 {
        (v * self.scale).round() as i32
    }
    fn in_corner(&self, p: POINT) -> bool {
        let c = self.px(CORNER);
        p.x < self.full.right && p.x >= self.full.right - c && p.y >= self.full.top && p.y < self.full.top + c
    }
    fn window(&self) -> RECT {
        let (w, h) = (self.px(WIDTH), self.px(HEIGHT).min(self.work.bottom - self.work.top));
        RECT { left: self.work.right - w, top: self.work.top, right: self.work.right, bottom: self.work.top + h }
    }
}

fn contains(r: &RECT, p: POINT) -> bool {
    p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom
}

fn screens() -> Vec<Screen> {
    unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, out: LPARAM) -> BOOL {
        let out = &mut *(out.0 as *mut Vec<(bool, Screen)>);
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        if GetMonitorInfoW(m, &mut info).as_bool() {
            let (mut x, mut y) = (96, 96);
            let _ = GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut x, &mut y);
            let s = Screen { work: info.rcWork, full: info.rcMonitor, scale: x as f64 / 96.0 };
            out.push((info.dwFlags & MONITORINFOF_PRIMARY != 0, s));
        }
        true.into()
    }
    let mut out: Vec<(bool, Screen)> = vec![];
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(each), LPARAM(&mut out as *mut _ as isize));
    }
    out.sort_by_key(|(primary, _)| !primary); // Birincil ekran başta.
    out.into_iter().map(|(_, s)| s).collect()
}

/// Bu noktada en üstte masaüstü mü duruyor? Tam ekran, büyütülmüş ya da
/// köşeyi örten herhangi bir pencere varsa hayır.
fn desktop_at(p: POINT, own: HWND) -> bool {
    unsafe {
        let mut next = GetTopWindow(None).ok();
        while let Some(w) = next {
            next = GetWindow(w, GW_HWNDNEXT).ok();
            let mut r = RECT::default();
            if w == own || !IsWindowVisible(w).as_bool() || GetWindowRect(w, &mut r).is_err() || !contains(&r, p) {
                continue;
            }
            // Tıklamayı geçiren kaplamalar ve başka sanal masaüstündekiler sayılmaz.
            if GetWindowLongW(w, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT.0 != 0 {
                continue;
            }
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(w, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4);
            if cloaked != 0 {
                continue;
            }
            let mut name = [0u16; 64];
            let n = GetClassNameW(w, &mut name) as usize;
            match String::from_utf16_lossy(&name[..n]).as_str() {
                "SysDragImage" => continue, // Sürüklenen dosyanın resmi
                class => return matches!(class, "Progman" | "WorkerW"),
            }
        }
    }
    false
}

/// Panelin arkasında kalan ekran parçası, küçültülmüş BMP. Sayfa bunu
/// bulanıklaştırıp cam olarak kullanır; hiçbir yere kaydedilmez.
fn glass(r: &RECT) -> Option<String> {
    let (w, h) = (r.right - r.left, r.bottom - r.top);
    let (sw, sh) = (w / 2, h / 2);
    let mut pixels = vec![0u8; (sw * sh * 4) as usize];
    let mut info = BITMAPINFOHEADER {
        biSize: size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: sw,
        biHeight: sh,
        biPlanes: 1,
        biBitCount: 32,
        ..Default::default()
    };
    unsafe {
        let screen = GetDC(None);
        let mem = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, sw, sh);
        let old = SelectObject(mem, bmp.into());
        SetStretchBltMode(mem, HALFTONE);
        let copied = StretchBlt(mem, 0, 0, sw, sh, Some(screen), r.left, r.top, w, h, SRCCOPY).as_bool();
        SelectObject(mem, old);
        let lines = GetDIBits(mem, bmp, 0, sh as u32, Some(pixels.as_mut_ptr() as *mut _), &mut info as *mut _ as *mut _, DIB_RGB_COLORS);
        let _ = DeleteObject(bmp.into());
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        if !copied || lines == 0 {
            return None;
        }
    }
    let mut file = b"BM".to_vec();
    file.extend((54 + pixels.len() as u32).to_le_bytes());
    file.extend([0; 4]);
    file.extend(54u32.to_le_bytes());
    for v in [40, sw, sh, 1 | 32 << 16, 0, pixels.len() as i32, 0, 0, 0, 0] {
        file.extend(v.to_le_bytes());
    }
    file.extend(pixels);
    Some(format!("data:image/bmp;base64,{}", B64.encode(file)))
}

pub fn watch(window: WebviewWindow, app: Shared) {
    let Ok(hwnd) = window.hwnd() else { return };
    let raw = hwnd.0 as isize;
    std::thread::spawn(move || {
        let hwnd = HWND(raw as *mut _);
        let mut machine = Machine::default();
        let mut on: Option<Screen> = None; // Panelin açık olduğu ekran
        let mut hide_at: Option<std::time::Instant> = None;
        loop {
            std::thread::sleep(Duration::from_millis(TICK as u64));
            if hide_at.is_some_and(|t| t <= std::time::Instant::now()) {
                hide_at = None;
                unsafe {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
            }
            let mut p = POINT::default();
            if unsafe { GetCursorPos(&mut p) }.is_err() {
                continue; // Kilit ekranı
            }
            let (hold, open, close, height) = {
                let mut s = app.panel.lock().unwrap();
                (s.hold, std::mem::take(&mut s.open), std::mem::take(&mut s.close), s.height)
            };
            let all = screens();
            let at = all.iter().find(|s| s.in_corner(p)).filter(|_| on.is_some() || desktop_at(p, hwnd)).copied();
            let inside = on.is_some_and(|s| {
                let mut r = s.window();
                r.bottom = r.bottom.min(r.top + s.px(height + 24.0));
                contains(&r, p)
            });
            match machine.step(Input { corner: at.is_some(), inside, hold, open, close }) {
                Action::Open => {
                    let Some(s) = at.or(all.first().copied()) else { continue };
                    let r = s.window();
                    // Kapanırken yeniden açılırsa kendi görüntüsünü cam yapmasın.
                    let image = if hide_at.take().is_none() { glass(&r) } else { None };
                    let _ = window.eval(format!("aktar.open({})", serde_json::json!(image)));
                    unsafe {
                        let flags = SWP_NOACTIVATE | SWP_SHOWWINDOW;
                        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), r.left, r.top, r.right - r.left, r.bottom - r.top, flags);
                    }
                    on = Some(s);
                }
                Action::Close => {
                    let _ = window.eval("aktar.close()");
                    app.panel.lock().unwrap().hold = false;
                    on = None;
                    hide_at = Some(std::time::Instant::now() + Duration::from_millis(FADE));
                }
                Action::None => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(corner: bool, inside: bool) -> Input {
        Input { corner, inside, hold: false, open: false, close: false }
    }
    fn run(m: &mut Machine, ms: u32, i: impl Fn() -> Input) -> Vec<Action> {
        (0..ms / TICK).map(|_| m.step(i())).filter(|a| *a != Action::None).collect()
    }

    #[test]
    fn opens_on_rest_and_closes_on_leave() {
        let mut m = Machine::default();
        assert!(run(&mut m, 80, || at(true, false)).is_empty(), "geçerken açılmamalı");
        assert!(run(&mut m, 1000, || at(false, false)).is_empty());
        assert_eq!(run(&mut m, 200, || at(true, false)), [Action::Open]);
        assert!(run(&mut m, 5000, || at(false, true)).is_empty(), "üstündeyken açık kalmalı");
        assert!(run(&mut m, 400, || at(false, false)).is_empty(), "kısa çıkış kapatmamalı");
        assert!(run(&mut m, 40, || at(false, true)).is_empty());
        assert_eq!(run(&mut m, 480, || at(false, false)), [Action::Close]);
    }

    #[test]
    fn hold_escape_and_tray() {
        let mut m = Machine::default();
        assert_eq!(m.step(Input { open: true, ..at(false, false) }), Action::Open);
        assert!(run(&mut m, 4000, || at(false, false)).is_empty(), "tepsiden açılınca beklemeli");
        m.step(at(false, true));
        assert!(run(&mut m, 60000, || Input { hold: true, ..at(false, false) }).is_empty(), "dosya seçerken kapanmamalı");
        assert_eq!(m.step(Input { close: true, ..at(true, true) }), Action::Close);
        assert!(run(&mut m, 2000, || at(true, false)).is_empty(), "Esc sonrası fare köşedeyken açılmamalı");
        m.step(at(false, false));
        assert_eq!(run(&mut m, 200, || at(true, false)), [Action::Open]);
    }

    #[test]
    fn corner_follows_the_screen() {
        let full = RECT { left: 1920, top: -108, right: 3840, bottom: 972 };
        let s = Screen { work: full, full, scale: 1.0 };
        assert!(s.in_corner(POINT { x: 3839, y: -108 }));
        assert!(!s.in_corner(POINT { x: 3840, y: -108 }));
        assert!(!s.in_corner(POINT { x: 3700, y: -100 }));
        assert_eq!(s.window().right, 3840);
    }
}
