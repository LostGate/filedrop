#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod drag;
mod lang;
mod net;
mod panel;
mod pick;
mod push;
mod send;
mod server;
mod store;

use lang::say;
use server::{App, Shared};
use std::sync::Arc;
use std::time::Duration;
use store::{Item, Settings};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_updater::UpdaterExt;
use tauri_winrt_notification::Toast;

const HIDDEN: &str = "--gizli";
/// Kurmadan denemek için: diğer cihazlara açılmaz, ayrı bir veri klasörü kullanır.
const TRIAL: &str = "--deneme";

fn toast(title: &str, text: &str, on_click: impl Fn() + Send + 'static) {
    // Kurulu sürüm kendi kimliğiyle, geliştirme sürümü PowerShell kimliğiyle bildirir.
    let id = if cfg!(debug_assertions) { Toast::POWERSHELL_APP_ID } else { "dev.lostgate.filedrop" };
    let shown = Toast::new(id)
        .title(title)
        .text1(text)
        .on_activated(move |_| {
            on_click();
            Ok(())
        })
        .show();
    if let Err(e) = shown {
        eprintln!("bildirim gösterilemedi: {e}");
    }
}

fn on_receive(item: &Item, settings: &Settings) {
    if let Some(text) = &item.text {
        let copied = settings.copy_text && arboard::Clipboard::new().and_then(|mut c| c.set_text(text.clone())).is_ok();
        let what = if copied { say("metin gönderdi, panoda", "sent text, copied to clipboard") } else { say("metin gönderdi", "sent text") };
        toast(&format!("{} {what}", item.from), &item.name, || {});
    } else if let Some(path) = item.path.clone() {
        toast(&format!("{} {}", item.from, say("dosya gönderdi", "sent a file")), &item.name, move || send::reveal(&path));
    }
}

fn show(app: &AppHandle) {
    app.state::<Shared>().panel.lock().unwrap().open = true;
}

fn handle_args(app: &AppHandle, args: &[String]) -> bool {
    let Some((to, files)) = send::parse_args(args) else { return false };
    let shared = app.state::<Shared>().inner().clone();
    tauri::async_runtime::spawn(async move {
        match send::send_files(&shared, &to, files).await {
            Ok(m) => toast(say("Gönderildi", "Sent"), &m, || {}),
            Err(m) => toast(say("Gönderilemedi", "Not sent"), &m, || {}),
        }
    });
    true
}

/// Tailscale sonradan açılsa da yayını kurar, menü kısayollarını güncel tutar.
async fn keep_published(app: Shared) {
    let mut published = false;
    let mut known: Vec<String> = vec![];
    loop {
        if let Some(t) = app.net.get().await {
            if !published {
                match net::publish().await {
                    Ok(()) => {
                        published = true;
                        *app.consent.lock().unwrap() = None;
                    }
                    Err(net::Unpublished::NeedsConsent(link)) => *app.consent.lock().unwrap() = Some(link),
                    Err(net::Unpublished::Failed(e)) => eprintln!("yayın kurulamadı: {e}"),
                }
                if published {
                    // İlk istek sertifikayı hazırlatır; telefon beklemesin.
                    let _ = app.http.get(format!("{}/api/ping", t.me.url())).timeout(Duration::from_secs(60)).send().await;
                }
            }
            let names: Vec<String> = t.peers.iter().map(|d| d.name.clone()).collect();
            if names != known && !cfg!(debug_assertions) {
                send::sync_send_to(&t.peers);
                known = names;
            }
        }
        tokio::time::sleep(Duration::from_secs(if published { 60 } else { 10 })).await;
    }
}

/// Günde bir kez GitHub'da daha yeni sürüm var mı diye bakar. Kurmak kullanıcının işi.
async fn look_for_updates(app: AppHandle) {
    loop {
        let found = match app.updater() {
            Ok(u) => u.check().await,
            Err(e) => Err(e),
        };
        let wait = match found {
            Ok(u) => {
                *app.state::<Shared>().newer.lock().unwrap() = u.map(|u| u.version);
                24 * 60
            }
            // Bilgisayar yeni açılmışken ağ hazır olmayabilir.
            Err(e) => {
                eprintln!("güncelleme denetlenemedi: {e}");
                30
            }
        };
        tokio::time::sleep(Duration::from_secs(wait * 60)).await;
    }
}

/// İmzası bu uygulamanın anahtarıyla uyuşmayan dosya kurulmaz.
async fn install_update(app: &AppHandle) -> Result<(), String> {
    let e = |e: tauri_plugin_updater::Error| format!("Güncellenemedi: {e}");
    match app.updater().map_err(e)?.check().await.map_err(e)? {
        Some(u) => u.download_and_install(|_, _| {}, || {}).await.map_err(e),
        None => Ok(()),
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let has = |flag: &str| args.iter().any(|a| a == flag);
    let data = app.path().app_data_dir()?;
    let store = store::Store::open(if has(TRIAL) { data.join("deneme") } else { data })?;
    let first_run = store.read(|d| !d.autostart_done);
    let (main, starter, owner, updating) = (app.handle().clone(), app.handle().clone(), app.handle().clone(), app.handle().clone());
    let shared: Shared = Arc::new(App {
        net: net::Net::live(),
        store,
        http: reqwest::Client::builder().connect_timeout(Duration::from_secs(30)).build()?,
        panel: Default::default(),
        consent: Default::default(),
        autostart: Box::new(move |on| {
            let a = starter.autolaunch();
            let _ = match on {
                Some(true) => a.enable(),
                Some(false) => a.disable(),
                None => Ok(()),
            };
            a.is_enabled().unwrap_or(false)
        }),
        newer: Default::default(),
        update: Box::new(move || {
            let (tx, rx) = tokio::sync::oneshot::channel();
            let app = updating.clone();
            tauri::async_runtime::spawn(async move { tx.send(install_update(&app).await) });
            rx
        }),
        pick_folder: Box::new(move |start| {
            let (tx, rx) = tokio::sync::oneshot::channel();
            let hwnd = owner.get_webview_window("main").and_then(|w| w.hwnd().ok()).map_or(0, |h| h.0 as isize);
            std::thread::spawn(move || tx.send(pick::folder(hwnd, &start)));
            rx
        }),
        on_receive: Box::new(on_receive),
        drag_out: Box::new(move |path| {
            let (tx, rx) = tokio::sync::oneshot::channel();
            let _ = main.run_on_main_thread(move || {
                let _ = tx.send(drag::run(&path).map_err(|e| format!("Sürüklenemedi: {}", e.message())));
            });
            rx
        }),
    });
    app.manage(shared.clone());

    let listener = tauri::async_runtime::block_on(tokio::net::TcpListener::bind(("127.0.0.1", net::LOCAL_PORT)))
        .map_err(|e| format!("{} portu kullanımda: {e}", net::LOCAL_PORT))?;
    let router = server::router(shared.clone());
    tauri::async_runtime::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            eprintln!("sunucu durdu: {e}");
        }
    });
    if !has(TRIAL) {
        tauri::async_runtime::spawn(keep_published(shared.clone()));
        if !cfg!(debug_assertions) {
            tauri::async_runtime::spawn(look_for_updates(app.handle().clone()));
        }
    }

    let autostart = app.autolaunch();
    if first_run && !cfg!(debug_assertions) && autostart.enable().is_ok() {
        shared.store.write(|d| d.autostart_done = true);
    }

    let sending = handle_args(app.handle(), &args);
    let greet = !sending && !has(HIDDEN);
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(send::local_url().parse()?))
        .title("FileDrop")
        .inner_size(panel::WIDTH, panel::HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        // Dosya bırakmayı sayfanın kendisi karşılar.
        .disable_drag_drop_handler()
        .on_navigation(|u| u.as_str().starts_with(&send::local_url()))
        .visible(false)
        .on_page_load(move |w, p| {
            // Sayfa hazır olmadan açılırsa boş görünür.
            if greet && p.event() == tauri::webview::PageLoadEvent::Finished {
                w.state::<Shared>().panel.lock().unwrap().open = true;
            }
        })
        .build()?;
    panel::watch(window, shared.clone());

    let open = MenuItem::with_id(app, "open", say("Aç", "Open"), true, None::<&str>)?;
    let folder = MenuItem::with_id(app, "folder", say("Gelen klasörü", "Received files"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", say("Çıkış", "Quit"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &folder, &quit])?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().ok_or("simge yok")?.clone())
        .tooltip("FileDrop")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, e| match e.id().as_ref() {
            "open" => show(app),
            "folder" => {
                let dir = app.state::<Shared>().store.read(|d| d.settings.folder.clone());
                let _ = std::fs::create_dir_all(&dir);
                send::open(&dir);
            }
            _ => app.exit(0),
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !handle_args(app, &args) {
                show(app);
            }
        }))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec![HIDDEN])))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(|w, e| {
            // Kapatmak uygulamayı tepside çalışır bırakır.
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                w.state::<Shared>().panel.lock().unwrap().close = true;
            }
        })
        .setup(setup)
        .run(tauri::generate_context!())
        .expect("FileDrop başlatılamadı");
}
