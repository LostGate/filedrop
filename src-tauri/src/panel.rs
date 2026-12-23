//! Masaüstünün sağ üst köşesinden açılan panel.
//! Ne zaman açılıp kapanacağına `Machine` karar verir; Windows çağrıları altta.
use crate::server::Shared;
use std::sync::Mutex;
use std::time::Duration;
use tauri::WebviewWindow;
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::*;

/// Pencerenin boyutu. Panelin gölgesi için kenarlarda pay vardır.
pub const WIDTH: f64 = 470.0;
pub const HEIGHT: f64 = 700.0;
/// Fareyi bekleyen köşe, ölçeklenmemiş piksel.
const CORNER: f64 = 28.0;
/// Dosya sürüklerken üst kenarın sağında, panel genişliğinde bir şerit de açar.
const STRIP: f64 = 110.0;
const TICK: u32 = 40;
/// Köşeden geçip gitmek açmasın.
const DWELL: u32 = 120;
/// Panelden çıkınca kapanmadan önceki bekleme.
const LEAVE: u32 = 450;
/// Elinde dosyayla çıkan panelden vazgeçmiştir; daha çabuk çekilir.
const LEAVE_CARRYING: u32 = 200;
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
    /// Panel kapanınca haber verir.
    pub closed: std::sync::Arc<tokio::sync::Notify>,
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
    /// Dosya bırakılmadan dışarı çekildi: fare tuşu bırakılana kadar açılmasın.
    declined: bool,
}

struct Input {
    corner: bool,
    inside: bool,
    /// Fare tuşu basılı
    pressed: bool,
    /// Bir şey sürükleniyor
    carrying: bool,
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
        if !i.pressed {
            self.declined = false;
        }
        if !self.open {
            self.dwell = if i.corner && !self.blocked && !self.declined { self.dwell + TICK } else { 0 };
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
            let declined = self.entered && i.carrying;
            if self.away >= if declined { LEAVE_CARRYING } else if self.entered { LEAVE } else { UNTOUCHED } {
                *self = Machine { declined, ..Default::default() };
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
    fn in_strip(&self, p: POINT) -> bool {
        p.x < self.full.right && p.x >= self.full.right - self.px(WIDTH) && p.y >= self.full.top && p.y < self.full.top + self.px(STRIP)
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

/// Şu an bir şey sürükleniyor mu? Windows sürüklenen dosyanın resmini bu pencerede
/// gösterir ve pencere yalnızca sürükleme boyunca vardır.
fn carrying() -> bool {
    unsafe { FindWindowW(windows::core::w!("SysDragImage"), None).is_ok_and(|w| IsWindowVisible(w).as_bool()) }
}

/// Pencerenin gözle görünen sınırı. Büyütülmüş pencerenin görünmez kenarı yan ekrana taşar.
unsafe fn seen_bounds(w: HWND) -> Option<RECT> {
    let mut r = RECT::default();
    DwmGetWindowAttribute(w, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as *mut _, size_of::<RECT>() as u32)
        .or_else(|_| GetWindowRect(w, &mut r))
        .ok()
        .map(|_| r)
}

/// Tamamen saydam mı? NVIDIA Overlay gibi uygulamalar ekranı böyle bir pencereyle kaplı tutar.
unsafe fn see_through(w: HWND) -> bool {
    let (mut alpha, mut flags) = (255u8, LAYERED_WINDOW_ATTRIBUTES_FLAGS(0));
    GetLayeredWindowAttributes(w, None, Some(&mut alpha), Some(&mut flags)).is_ok() && flags.contains(LWA_ALPHA) && alpha == 0
}

fn pressed() -> bool {
    unsafe { [VK_LBUTTON, VK_RBUTTON].iter().any(|k| GetAsyncKeyState(k.0 as i32) < 0) }
}

/// Bu noktada en üstte masaüstü mü duruyor? Tam ekran, büyütülmüş ya da
/// köşeyi örten herhangi bir pencere varsa hayır.
fn desktop_at(p: POINT, own: HWND) -> bool {
    unsafe {
        let mut next = GetTopWindow(None).ok();
        while let Some(w) = next {
            next = GetWindow(w, GW_HWNDNEXT).ok();
            if w == own || !IsWindowVisible(w).as_bool() || !seen_bounds(w).is_some_and(|r| contains(&r, p)) {
                continue;
            }
            // Tıklamayı geçiren kaplamalar ve başka sanal masaüstündekiler sayılmaz.
            if GetWindowLongW(w, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT.0 != 0 || see_through(w) {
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
            let drag = carrying();
            let at = all.iter().find(|s| s.in_corner(p) || drag && s.in_strip(p)).filter(|_| on.is_some() || desktop_at(p, hwnd)).copied();
            let inside = on.is_some_and(|s| {
                let mut r = s.window();
                r.bottom = r.bottom.min(r.top + s.px(height + 24.0));
                contains(&r, p)
            });
            match machine.step(Input { corner: at.is_some(), inside, pressed: pressed(), carrying: drag, hold, open, close }) {
                Action::Open => {
                    let Some(s) = at.or(all.first().copied()) else { continue };
                    let r = s.window();
                    hide_at = None;
                    let _ = window.eval("filedrop.open()");
                    unsafe {
                        let flags = SWP_NOACTIVATE | SWP_SHOWWINDOW;
                        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), r.left, r.top, r.right - r.left, r.bottom - r.top, flags);
                    }
                    on = Some(s);
                }
                Action::Close => {
                    let _ = window.eval("filedrop.close()");
                    {
                        let mut s = app.panel.lock().unwrap();
                        s.hold = false;
                        s.closed.notify_waiters();
                    }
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
        Input { corner, inside, pressed: false, carrying: false, hold: false, open: false, close: false }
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
    fn declined_until_the_file_is_let_go() {
        let mut m = Machine::default();
        let drag = |corner, inside| Input { pressed: true, carrying: true, ..at(corner, inside) };
        assert_eq!(run(&mut m, 200, || drag(true, false)), [Action::Open]);
        assert!(run(&mut m, 160, || drag(false, false)).is_empty(), "kenardan kısa taşma kapatmamalı");
        assert_eq!(run(&mut m, 240, || drag(false, true)), []);
        assert_eq!(run(&mut m, 240, || drag(false, false)), [Action::Close]);
        assert!(run(&mut m, 3000, || drag(true, false)).is_empty(), "aynı dosyayla geri gelince açılmamalı");
        // Başka bir uygulamanın üstünde sürükleme resmi kaybolabilir; tuş hâlâ basılı
        m.step(Input { pressed: true, ..at(false, false) });
        assert!(run(&mut m, 1000, || drag(true, false)).is_empty());
        m.step(at(false, false));
        assert_eq!(run(&mut m, 200, || drag(true, false)), [Action::Open], "yeni sürüklemede açılmalı");
    }

    #[test]
    fn corner_follows_the_screen() {
        let full = RECT { left: 1920, top: -108, right: 3840, bottom: 972 };
        let s = Screen { work: full, full, scale: 1.0 };
        assert!(s.in_corner(POINT { x: 3839, y: -108 }));
        assert!(!s.in_corner(POINT { x: 3840, y: -108 }));
        assert!(!s.in_corner(POINT { x: 3700, y: -100 }));
        assert_eq!(s.window().right, 3840);
        assert!(s.in_strip(POINT { x: 3500, y: -20 }), "sürüklerken üst kenarın sağı da açmalı");
        assert!(!s.in_strip(POINT { x: 3300, y: -20 }) && !s.in_strip(POINT { x: 3500, y: 60 }));
        assert!(!s.in_strip(POINT { x: 3840, y: -20 }), "yandaki ekran sayılmaz");
    }

    /// Açık ekrana bakar; elle çalıştırılır: `cargo test -- --ignored --nocapture ekran`
    #[test]
    #[ignore]
    fn ekran() {
        unsafe { windows::Win32::UI::HiDpi::SetThreadDpiAwarenessContext(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
        for s in screens() {
            for (dx, dy) in [(1, 0), (5, 5), (200, 40), (430, 90)] {
                let p = POINT { x: s.full.right - dx, y: s.full.top + dy };
                println!("{},{} masaüstü={} şerit={}", p.x, p.y, desktop_at(p, HWND::default()), s.in_strip(p));
            }
        }
    }
}
