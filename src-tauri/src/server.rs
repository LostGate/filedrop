//! Tek HTTP sunucusu: hem bu bilgisayardaki pencere hem diğer cihazlar kullanır.
//! Yalnızca 127.0.0.1'i dinler; dışarıdan gelen her istek `tailscale serve` üzerinden geçer.
use crate::net::{self, Device, Net, Tailnet, LOCAL_PORT, PUBLIC_PORT};
use crate::store::{now, place, safe_name, Item, Settings, Store, Subscription};
use crate::panel::Panel;
use crate::{push, send};
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Multipart, Path as UrlPath, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Extension, Json, Router};
use futures_util::{Stream, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::io::AsyncWriteExt;
use tokio::sync::oneshot;

pub struct App {
    pub net: Net,
    pub store: Store,
    pub http: reqwest::Client,
    pub panel: Panel,
    /// Bir dosya veya metin geldiğinde çağrılır (bildirim, pano).
    pub on_receive: Box<dyn Fn(&Item, &Settings) + Send + Sync>,
    /// Tailscale'in istediği iznin adresi; izin verilince boşalır.
    pub consent: std::sync::Mutex<Option<String>>,
    /// Windows ile başlama ayarını okur, değer verilirse önce değiştirir.
    pub autostart: Box<dyn Fn(Option<bool>) -> bool + Send + Sync>,
    /// Yayımlanmış daha yeni sürüm.
    pub newer: std::sync::Mutex<Option<String>>,
    /// Yeni sürümü indirip kurar; başarılı olursa uygulama kapanıp yeniden açılır.
    pub update: Box<dyn Fn() -> oneshot::Receiver<Result<(), String>> + Send + Sync>,
    /// Klasör seçme penceresi; vazgeçilirse `None`.
    pub pick_folder: Box<dyn Fn(PathBuf) -> oneshot::Receiver<Option<PathBuf>> + Send + Sync>,
    /// Dosyayı farenin ucuna verir; bırakılınca sonucu bildirir.
    pub drag_out: Box<dyn Fn(PathBuf) -> oneshot::Receiver<Result<bool, String>> + Send + Sync>,
}

pub type Shared = Arc<App>;

#[derive(Clone)]
pub enum Caller {
    /// Bu bilgisayardaki pencere.
    Local,
    Device(Device),
}

pub struct Fail(StatusCode, String);
type Res<T> = Result<T, Fail>;

impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}
fn bad(msg: impl Into<String>) -> Fail {
    Fail(StatusCode::BAD_REQUEST, msg.into())
}
fn io(e: std::io::Error) -> Fail {
    let msg = match e.kind() {
        std::io::ErrorKind::StorageFull => "Diskte yer kalmadı".to_string(),
        std::io::ErrorKind::PermissionDenied => "Klasöre yazma izni yok".to_string(),
        _ => format!("Dosya hatası: {e}"),
    };
    Fail(StatusCode::INTERNAL_SERVER_ERROR, msg)
}
fn missing() -> Fail {
    Fail(StatusCode::NOT_FOUND, "Bulunamadı".into())
}

pub fn router(app: Shared) -> Router {
    Router::new()
        .route("/", get(|| asset("text/html; charset=utf-8", include_bytes!("../../ui/index.html"))))
        .route("/app.js", get(|| asset("text/javascript; charset=utf-8", include_bytes!("../../ui/app.js"))))
        .route("/i18n.js", get(|| asset("text/javascript; charset=utf-8", include_bytes!("../../ui/i18n.js"))))
        .route("/icons.js", get(|| asset("text/javascript; charset=utf-8", include_bytes!("../../ui/icons.js"))))
        .route("/island.js", get(|| asset("text/javascript; charset=utf-8", include_bytes!("../../ui/island.js"))))
        .route("/style.css", get(|| asset("text/css; charset=utf-8", include_bytes!("../../ui/style.css"))))
        .route("/sw.js", get(|| asset("text/javascript; charset=utf-8", include_bytes!("../../ui/sw.js"))))
        .route("/manifest.json", get(|| asset("application/manifest+json", include_bytes!("../../ui/manifest.json"))))
        .route("/icon.svg", get(|| asset("image/svg+xml", include_bytes!("../../ui/icon.svg"))))
        .route("/icon-180.png", get(|| asset("image/png", include_bytes!("../../ui/icon-180.png"))))
        .route("/icon-512.png", get(|| asset("image/png", include_bytes!("../../ui/icon-512.png"))))
        .route("/pdf-4.10.38.mjs", get(|| library(include_bytes!("../../ui/pdf/pdf-4.10.38.mjs"))))
        .route("/pdf.worker-4.10.38.mjs", get(|| library(include_bytes!("../../ui/pdf/pdf.worker-4.10.38.mjs"))))
        .route("/api/ping", get(|| async { Json(json!({ "app": "filedrop" })) }))
        .route("/api/state", get(state))
        // Bu bilgisayara gönderim
        .route("/api/files", post(receive_file))
        .route("/api/upload", post(receive_form))
        .route("/api/text", post(receive_text))
        // Telefonu bekleyen gönderiler
        .route("/api/outbox", get(outbox_list))
        .route("/api/outbox/files", post(outbox_file))
        .route("/api/outbox/text", post(outbox_text))
        .route("/api/outbox/{id}", get(outbox_get).delete(outbox_delete))
        .route("/api/outbox/{id}/view", get(outbox_view))
        .route("/api/push", get(push_key).post(push_subscribe))
        .route("/api/ring/{device}", post(ring))
        // Yalnızca bu bilgisayar
        .route("/api/received", delete(received_clear))
        .route("/api/received/{id}/open", post(received_open))
        .route("/api/received/{id}/file", get(received_file))
        .route("/api/received/{id}/drag", post(received_drag))
        .route("/api/folder/open", post(folder_open))
        .route("/api/folder/pick", post(folder_pick))
        .route("/api/autostart", post(autostart))
        .route("/api/update", post(update))
        .route("/api/setup", post(setup_step))
        .route("/api/qr", get(qr))
        .route("/api/panel", post(panel))
        .route("/api/settings", post(settings))
        .layer(DefaultBodyLimit::disable())
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .with_state(app)
}

async fn asset(kind: &'static str, body: &'static [u8]) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "no-cache")], body)
}

/// Adında sürümü yazan, değişmeyen dosya; telefon bir kez indirir.
async fn library(body: &'static [u8]) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "max-age=31536000, immutable")], body)
}

/// İsteği kim yapıyor? Bilinmiyorsa hata.
fn identify(headers: &HeaderMap, host: &str, tailnet: Option<&Tailnet>) -> Result<Caller, &'static str> {
    // `tailscale serve` bu başlığı kendisi yazar, istemcinin gönderdiğini siler.
    match headers.get("x-forwarded-for") {
        Some(ip) => {
            let t = tailnet.ok_or("Tailscale çalışmıyor")?;
            if host != format!("{}:{PUBLIC_PORT}", t.me.dns) {
                return Err("Geçersiz adres");
            }
            let ip = ip.to_str().unwrap_or("").rsplit(',').next().unwrap_or("").trim();
            t.by_ip(ip).cloned().map(Caller::Device).ok_or("Bu cihaz sana ait görünmüyor")
        }
        // Host denetimi, bir web sitesinin alan adını 127.0.0.1'e çevirip içeri girmesini önler.
        None if host == format!("127.0.0.1:{LOCAL_PORT}") || host == format!("localhost:{LOCAL_PORT}") => Ok(Caller::Local),
        None => Err("Geçersiz adres"),
    }
}

fn origin_ok(origin: &str, tailnet: Option<&Tailnet>) -> bool {
    origin == format!("http://127.0.0.1:{LOCAL_PORT}")
        || tailnet.is_some_and(|t| std::iter::once(&t.me).chain(&t.peers).any(|d| d.url() == origin))
}

async fn guard(State(app): State<Shared>, mut req: Request, next: Next) -> Response {
    let tailnet = app.net.get().await;
    let h = req.headers();
    let host = h
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(str::to_lowercase)
        .or_else(|| req.uri().authority().map(|a| a.to_string()))
        .unwrap_or_default();
    let caller = match identify(h, &host, tailnet.as_ref()) {
        Ok(c) => c,
        Err(e) => return Fail(StatusCode::FORBIDDEN, e.into()).into_response(),
    };
    let origin = h.get(header::ORIGIN).cloned();
    if let Some(o) = &origin {
        if !origin_ok(o.to_str().unwrap_or(""), tailnet.as_ref()) {
            return Fail(StatusCode::FORBIDDEN, "Bu siteden erişime izin yok".into()).into_response();
        }
    }
    let mut res = if req.method() == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        req.extensions_mut().insert(caller);
        next.run(req).await
    };
    let out = res.headers_mut();
    if let Some(o) = origin {
        out.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, o);
        out.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, POST, DELETE"));
        out.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("content-type"));
        out.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("600"));
        out.insert("access-control-allow-private-network", HeaderValue::from_static("true"));
    }
    out.insert(header::VARY, HeaderValue::from_static("Origin"));
    out.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    out.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    out.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    out.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'self'; connect-src 'self' https://*.ts.net:8474; img-src 'self' blob:; media-src 'self' blob: https://*.ts.net:8474; frame-ancestors 'none'",
        ),
    );
    res
}

fn local(c: &Caller) -> Res<()> {
    match c {
        Caller::Local => Ok(()),
        _ => Err(Fail(StatusCode::FORBIDDEN, "Yalnızca bilgisayarın kendisinden yapılabilir".into())),
    }
}

/// Kullanılabilmesi için eksik olan adım.
fn setup(app: &App, tailnet: bool) -> &'static str {
    match (tailnet, app.consent.lock().unwrap().is_some()) {
        (true, false) => "ready",
        (true, true) => "consent",
        _ if net::installed() => "off",
        _ => "missing",
    }
}

async fn state(State(app): State<Shared>, Extension(caller): Extension<Caller>) -> Json<Value> {
    app.store.expire();
    let t = app.net.get().await;
    let is_local = matches!(caller, Caller::Local);
    let devices: Vec<Value> = t
        .iter()
        .flat_map(|t| std::iter::once(&t.me).chain(&t.peers).map(move |d| (d, d.id == t.me.id)))
        .filter(|(d, is_me)| match &caller {
            Caller::Local => !is_me,
            Caller::Device(c) => c.id != d.id,
        })
        .map(|(d, is_me)| {
            json!({"id": d.id, "name": d.name, "os": d.os, "phone": d.is_phone(),
                   "online": d.online || is_me, "url": if d.is_phone() { None } else { Some(d.url()) }})
        })
        .collect();
    let (setup, starts) = if is_local { (Some(setup(&app, t.is_some())), Some((app.autostart)(None))) } else { (None, None) };
    let me = match &caller {
        Caller::Local => t.as_ref().map(|t| t.me.name.clone()),
        Caller::Device(d) => Some(d.name.clone()),
    };
    app.store.read(|d| {
        Json(json!({
            "local": is_local,
            "me": me,
            "tailscale": t.is_some(),
            "setup": setup,
            "autostart": starts,
            "newer": if is_local { app.newer.lock().unwrap().clone() } else { None },
            "version": env!("CARGO_PKG_VERSION"),
            "address": t.as_ref().map(|t| t.me.url()),
            "devices": devices,
            "accent": d.settings.accent,
            "settings": is_local.then_some(&d.settings),
            "received": if is_local { Some(&d.received) } else { None },
            "waiting": if is_local { Some(&d.outbox) } else { None },
        }))
    })
}

#[derive(Deserialize)]
struct FileQuery {
    name: String,
    size: Option<u64>,
    to: Option<String>,
}

/// Yarım kalan aktarımın geçici dosyasını siler.
struct Temp(PathBuf);
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

async fn save<S, E>(dir: &Path, name: &str, expected: Option<u64>, mut body: S) -> Res<(PathBuf, u64)>
where
    S: Stream<Item = Result<Bytes, E>> + Unpin,
{
    tokio::fs::create_dir_all(dir).await.map_err(io)?;
    let tmp = Temp(dir.join(format!(".{}.filedrop", uuid::Uuid::new_v4())));
    let mut file = tokio::io::BufWriter::with_capacity(1 << 20, tokio::fs::File::create(&tmp.0).await.map_err(io)?);
    let mut size = 0u64;
    while let Some(chunk) = body.next().await {
        let chunk = chunk.map_err(|_| bad("Aktarım yarıda kesildi"))?;
        size += chunk.len() as u64;
        file.write_all(&chunk).await.map_err(io)?;
    }
    file.flush().await.map_err(io)?;
    drop(file.into_inner().into_std().await); // Yeniden adlandırmadan önce kapat.
    if expected.is_some_and(|e| e != size) {
        return Err(bad("Aktarım eksik kaldı"));
    }
    let path = place(&tmp.0, dir, &safe_name(name)).map_err(io)?;
    Ok((path, size))
}

fn caller_name(c: &Caller) -> String {
    match c {
        Caller::Local => "Bu bilgisayar".into(),
        Caller::Device(d) => d.name.clone(),
    }
}

fn item(from: String, name: String, size: u64) -> Item {
    Item {
        id: uuid::Uuid::new_v4().to_string(),
        peer: from.clone(),
        from,
        name,
        size,
        at: now(),
        text: None,
        path: None,
        taken: false,
    }
}

fn file_name(p: &Path) -> String {
    p.file_name().unwrap_or_default().to_string_lossy().into()
}

fn received(app: &App, item: Item) {
    let settings = app.store.read(|d| d.settings.clone());
    app.store.add_received(item.clone());
    (app.on_receive)(&item, &settings);
}

async fn receive_file(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    Query(q): Query<FileQuery>,
    body: Body,
) -> Res<Json<Value>> {
    let dir = app.store.read(|d| d.settings.folder.clone());
    let (path, size) = save(&dir, &q.name, q.size, body.into_data_stream()).await?;
    let name = file_name(&path);
    received(&app, Item { path: Some(path), ..item(caller_name(&caller), name.clone(), size) });
    Ok(Json(json!({ "name": name })))
}

/// iOS Kestirmeler bunu kullanır: form içindeki her dosya kaydedilir.
async fn receive_form(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    mut form: Multipart,
) -> Res<Json<Value>> {
    let dir = app.store.read(|d| d.settings.folder.clone());
    let mut names = vec![];
    while let Some(field) = form.next_field().await.map_err(|_| bad("Form okunamadı"))? {
        let Some(name) = field.file_name().map(str::to_owned) else { continue };
        let (path, size) = save(&dir, &name, None, Box::pin(field)).await?;
        let name = file_name(&path);
        received(&app, Item { path: Some(path), ..item(caller_name(&caller), name.clone(), size) });
        names.push(name);
    }
    if names.is_empty() {
        return Err(bad("Formda dosya yok"));
    }
    Ok(Json(json!({ "names": names })))
}

#[derive(Deserialize)]
struct TextBody {
    text: String,
    to: Option<String>,
}

fn text_item(from: String, text: String) -> Res<Item> {
    if text.trim().is_empty() {
        return Err(bad("Metin boş"));
    }
    if text.len() > 1 << 20 {
        return Err(bad("Metin çok uzun, dosya olarak gönder"));
    }
    let first: String = text.trim().lines().next().unwrap_or("").chars().take(120).collect();
    let size = text.len() as u64;
    Ok(Item { text: Some(text), ..item(from, first, size) })
}

async fn receive_text(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    Json(b): Json<TextBody>,
) -> Res<Json<Value>> {
    received(&app, text_item(caller_name(&caller), b.text)?);
    Ok(Json(json!({ "ok": true })))
}

async fn recipient(app: &App, id: Option<&str>) -> Res<Device> {
    let t = app.net.get().await.ok_or_else(|| bad("Tailscale çalışmıyor"))?;
    id.and_then(|id| t.by_id(id)).filter(|d| d.is_phone()).cloned().ok_or_else(|| bad("Alıcı bulunamadı"))
}

/// Telefon için bekletir ve bildirim yollar.
fn enqueue(app: &Shared, to: &Device, mut it: Item) {
    it.peer = to.id.clone();
    app.store.write(|d| d.outbox.insert(0, it));
    let (app, to) = (app.clone(), to.id.clone());
    tokio::spawn(async move { send::ring_everywhere(&app, &to).await });
}

pub async fn enqueue_stream<S, E>(app: &Shared, to: &Device, from: String, name: &str, size: Option<u64>, body: S) -> Result<(), String>
where
    S: Stream<Item = Result<Bytes, E>> + Unpin,
{
    // Her gönderi kendi kimliğiyle saklanır, görünen ad ayrı tutulur.
    let id = uuid::Uuid::new_v4().to_string();
    let (path, size) = save(&app.store.outbox_dir(), &id, size, body).await.map_err(|f| f.1)?;
    enqueue(app, to, Item { path: Some(path), ..item(from, safe_name(name), size) });
    Ok(())
}

async fn outbox_file(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    Query(q): Query<FileQuery>,
    body: Body,
) -> Res<Json<Value>> {
    let to = recipient(&app, q.to.as_deref()).await?;
    let from = sender(&app, &caller).await;
    enqueue_stream(&app, &to, from, &q.name, q.size, body.into_data_stream()).await.map_err(bad)?;
    Ok(Json(json!({ "ok": true })))
}

async fn sender(app: &App, caller: &Caller) -> String {
    match caller {
        Caller::Local => app.net.get().await.map(|t| t.me.name).unwrap_or_default(),
        Caller::Device(d) => d.name.clone(),
    }
}

async fn outbox_text(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    Json(b): Json<TextBody>,
) -> Res<Json<Value>> {
    let to = recipient(&app, b.to.as_deref()).await?;
    let from = sender(&app, &caller).await;
    enqueue(&app, &to, text_item(from, b.text)?);
    Ok(Json(json!({ "ok": true })))
}

/// Bir cihaz yalnızca kendisine gönderilenleri görür; bu bilgisayar hepsini.
fn may_see(caller: &Caller, i: &Item) -> bool {
    match caller {
        Caller::Local => true,
        Caller::Device(d) => d.id == i.peer,
    }
}

async fn outbox_list(State(app): State<Shared>, Extension(caller): Extension<Caller>) -> Json<Value> {
    app.store.expire();
    let items: Vec<Value> = app.store.read(|d| {
        d.outbox
            .iter()
            .filter(|i| may_see(&caller, i))
            .map(|i| json!({"id": i.id, "from": i.from, "name": i.name, "size": i.size, "at": i.at, "text": i.text, "taken": i.taken}))
            .collect()
    });
    Json(json!(items))
}

/// Telefonun kendi göstericisiyle açılabilen türler. Betik çalıştırabilen html ve svg bilerek yok.
fn viewable(name: &str) -> Option<&'static str> {
    Some(match name.rsplit_once('.')?.1.to_lowercase().as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "rtf" => "application/rtf",
        _ => return None,
    })
}

/// `inline` değilse ek olarak verilir; tarayıcı içinde sayfa gibi açılamaz.
async fn serve(path: &Path, name: &str, kind: Option<&'static str>, inline: bool, req: Request) -> Res<Response> {
    let mut res = tower_http::services::ServeFile::new(path).try_call(req).await.map_err(io)?.map(Body::new);
    if res.status() == StatusCode::NOT_FOUND {
        return Err(missing());
    }
    let encoded: String = url::form_urlencoded::byte_serialize(name.as_bytes()).collect::<String>().replace('+', "%20");
    let h = res.headers_mut();
    if let Some(k) = kind {
        h.insert(header::CONTENT_TYPE, HeaderValue::from_static(k));
    }
    if let Ok(v) = HeaderValue::from_str(&format!("{}; filename*=UTF-8''{encoded}", if inline { "inline" } else { "attachment" })) {
        h.insert(header::CONTENT_DISPOSITION, v);
    }
    Ok(res)
}

async fn outbox_get(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    UrlPath(id): UrlPath<String>,
    req: Request,
) -> Res<Response> {
    outbox_serve(app, caller, id, false, req).await
}

/// Kaydetmeden bakmak için.
async fn outbox_view(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    UrlPath(id): UrlPath<String>,
    req: Request,
) -> Res<Response> {
    outbox_serve(app, caller, id, true, req).await
}

async fn outbox_serve(app: Shared, caller: Caller, id: String, view: bool, req: Request) -> Res<Response> {
    let it = app
        .store
        .read(|d| d.outbox.iter().find(|i| i.id == id && may_see(&caller, i)).cloned())
        .ok_or_else(missing)?;
    let path = it.path.ok_or_else(missing)?;
    let kind = if view { viewable(&it.name).ok_or_else(|| bad("Bu tür burada açılamıyor"))? } else { "application/octet-stream" };
    let res = serve(&path, &it.name, Some(kind), view, req).await?;
    app.store.write(|d| {
        if let Some(i) = d.outbox.iter_mut().find(|i| i.id == id) {
            i.taken = true;
        }
    });
    Ok(res)
}

async fn outbox_delete(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    UrlPath(id): UrlPath<String>,
) -> Json<Value> {
    app.store.remove_outbox(|i| i.id == id && may_see(&caller, i));
    Json(json!({ "ok": true }))
}

async fn push_key(State(app): State<Shared>) -> Json<Value> {
    Json(json!({ "key": push::public_key(&app.store) }))
}

#[derive(Deserialize)]
struct SubBody {
    endpoint: String,
}

async fn push_subscribe(
    State(app): State<Shared>,
    Extension(caller): Extension<Caller>,
    Json(b): Json<SubBody>,
) -> Res<Json<Value>> {
    let Caller::Device(d) = caller else { return Err(bad("Bildirim yalnızca telefon için")) };
    if !push::valid_endpoint(&b.endpoint) {
        return Err(bad("Geçersiz bildirim adresi"));
    }
    app.store.write(|s| {
        s.subscriptions.retain(|x| x.device != d.id);
        s.subscriptions.push(Subscription { device: d.id, endpoint: b.endpoint });
    });
    Ok(Json(json!({ "ok": true })))
}

async fn ring(State(app): State<Shared>, UrlPath(device): UrlPath<String>) -> Json<Value> {
    Json(json!({ "rang": push::ring(&app.store, &app.http, &device).await }))
}

async fn received_clear(State(app): State<Shared>, Extension(c): Extension<Caller>) -> Res<Json<Value>> {
    local(&c)?;
    app.store.write(|d| d.received.clear()); // Yalnızca liste; dosyalar klasörde kalır.
    Ok(Json(json!({ "ok": true })))
}

async fn received_open(
    State(app): State<Shared>,
    Extension(c): Extension<Caller>,
    UrlPath(id): UrlPath<String>,
) -> Res<Json<Value>> {
    local(&c)?;
    let it = app.store.read(|d| d.received.iter().find(|i| i.id == id).cloned()).ok_or_else(missing)?;
    match (&it.path, &it.text) {
        (Some(p), _) if !p.exists() => return Err(bad("Dosya artık yerinde değil")),
        (Some(p), _) => send::reveal(p),
        (_, Some(t)) => match url::Url::parse(t.trim()) {
            Ok(u) if matches!(u.scheme(), "http" | "https") => send::open(u.as_str()),
            _ => return Err(bad("Bu bir bağlantı değil")),
        },
        _ => return Err(missing()),
    }
    Ok(Json(json!({ "ok": true })))
}

/// Küçük resim ve panelden masaüstüne sürükleme için.
async fn received_file(
    State(app): State<Shared>,
    Extension(c): Extension<Caller>,
    UrlPath(id): UrlPath<String>,
    req: Request,
) -> Res<Response> {
    local(&c)?;
    let it = app.store.read(|d| d.received.iter().find(|i| i.id == id).cloned()).ok_or_else(missing)?;
    serve(&it.path.ok_or_else(missing)?, &it.name, None, false, req).await
}

/// Sürükleme bitince ya da panel yoldan çekilince yanıtlar.
async fn received_drag(
    State(app): State<Shared>,
    Extension(c): Extension<Caller>,
    UrlPath(id): UrlPath<String>,
) -> Res<Json<Value>> {
    local(&c)?;
    let it = app.store.read(|d| d.received.iter().find(|i| i.id == id).cloned()).ok_or_else(missing)?;
    let path = it.path.ok_or_else(missing)?;
    if !path.exists() {
        return Err(bad("Dosya artık yerinde değil"));
    }
    let closed = app.panel.lock().unwrap().closed.clone();
    let gone = closed.notified();
    tokio::select! {
        r = (app.drag_out)(path) => {
            let dropped = r.map_err(|_| bad("Sürüklenemedi"))?.map_err(bad)?;
            Ok(Json(json!({ "dropped": dropped })))
        }
        _ = gone => Ok(Json(json!({ "closed": true }))),
    }
}

async fn folder_open(State(app): State<Shared>, Extension(c): Extension<Caller>) -> Res<Json<Value>> {
    local(&c)?;
    let dir = app.store.read(|d| d.settings.folder.clone());
    std::fs::create_dir_all(&dir).map_err(io)?;
    send::open(&dir);
    Ok(Json(json!({ "ok": true })))
}

/// Seçilen klasörü yalnızca bildirir; kaydetmek `settings`in işi.
async fn folder_pick(State(app): State<Shared>, Extension(c): Extension<Caller>) -> Res<Json<Value>> {
    local(&c)?;
    let start = app.store.read(|d| d.settings.folder.clone());
    let picked = (app.pick_folder)(start).await.unwrap_or(None);
    Ok(Json(json!({ "folder": picked })))
}

#[derive(Deserialize)]
struct Switch {
    on: bool,
}

async fn autostart(State(app): State<Shared>, Extension(c): Extension<Caller>, Json(b): Json<Switch>) -> Res<Json<Value>> {
    local(&c)?;
    if (app.autostart)(Some(b.on)) != b.on {
        return Err(bad("Windows bu ayarı değiştirmeye izin vermedi"));
    }
    Ok(Json(json!({ "ok": true })))
}

async fn update(State(app): State<Shared>, Extension(c): Extension<Caller>) -> Res<Json<Value>> {
    local(&c)?;
    (app.update)().await.map_err(|_| bad("Güncellenemedi"))?.map_err(bad)?;
    Ok(Json(json!({ "ok": true })))
}

/// Eksik adımı başlatır. Ne açılacağına sayfa değil, bu bilgisayarın durumu karar verir.
async fn setup_step(State(app): State<Shared>, Extension(c): Extension<Caller>) -> Res<Json<Value>> {
    local(&c)?;
    let on = app.net.get().await.is_some();
    match setup(&app, on) {
        "missing" => send::open("https://tailscale.com/download/windows"),
        "off" if !net::launch() => return Err(bad("Tailscale açılamadı. Başlat menüsünden aç")),
        "consent" => {
            let link = app.consent.lock().unwrap().clone();
            link.into_iter().for_each(send::open);
        }
        _ => {}
    }
    Ok(Json(json!({ "ok": true })))
}

/// Telefonun kamerasıyla okutulan adres.
async fn qr(State(app): State<Shared>, Extension(c): Extension<Caller>) -> Res<Response> {
    local(&c)?;
    let t = app.net.get().await.ok_or_else(|| bad("Tailscale çalışmıyor"))?;
    let code = qrcodegen::QrCode::encode_text(&t.me.url(), qrcodegen::QrCodeEcc::Medium).map_err(|_| bad("Kod oluşturulamadı"))?;
    let n = code.size();
    let dots: String = (0..n * n).filter(|i| code.get_module(i % n, i / n)).map(|i| format!("M{} {}h1v1h-1z", i % n, i / n)).collect();
    let svg = format!(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" shape-rendering="crispEdges"><path d="{dots}"/></svg>"#);
    Ok(([(header::CONTENT_TYPE, "image/svg+xml"), (header::CACHE_CONTROL, "no-store")], svg).into_response())
}

#[derive(Deserialize)]
struct PanelBody {
    hold: Option<bool>,
    height: Option<f64>,
    #[serde(default)]
    close: bool,
}

async fn panel(State(app): State<Shared>, Extension(c): Extension<Caller>, Json(b): Json<PanelBody>) -> Res<Json<Value>> {
    local(&c)?;
    let mut s = app.panel.lock().unwrap();
    s.hold = b.hold.unwrap_or(s.hold);
    s.height = b.height.unwrap_or(s.height);
    s.close |= b.close;
    Ok(Json(json!({ "ok": true })))
}

async fn settings(
    State(app): State<Shared>,
    Extension(c): Extension<Caller>,
    Json(s): Json<Settings>,
) -> Res<Json<Value>> {
    local(&c)?;
    if !s.folder.is_absolute() {
        return Err(bad(r"Klasörü tam yoluyla yaz, örneğin D:\Gelenler"));
    }
    std::fs::create_dir_all(&s.folder).map_err(|e| bad(format!("Klasör açılamadı: {e}")))?;
    let hex = s.accent.strip_prefix('#').is_some_and(|h| h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()));
    if !hex {
        return Err(bad("Renk #rrggbb biçiminde olmalı"));
    }
    app.store.write(|d| d.settings = s);
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use tower::ServiceExt;

    fn device(id: &str, os: &str, ip: &str) -> Device {
        Device { id: id.into(), name: id.into(), os: os.into(), dns: format!("{id}.x.ts.net"), online: true, ips: vec![ip.into()] }
    }

    struct Test {
        app: Shared,
        dir: PathBuf,
        seen: Arc<Mutex<Vec<String>>>,
    }
    impl Drop for Test {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn setup() -> Test {
        let dir = std::env::temp_dir().join(format!("filedrop-test-{}", uuid::Uuid::new_v4()));
        let store = Store::open(dir.join("veri")).unwrap();
        store.write(|d| d.settings.folder = dir.join("gelen"));
        let seen = Arc::new(Mutex::new(vec![]));
        let s = seen.clone();
        let app = Arc::new(App {
            net: Net::Fixed(Tailnet {
                me: device("pc", "windows", "100.0.0.1"),
                peers: vec![device("telefon", "iOS", "100.0.0.2"), device("tablet", "iOS", "100.0.0.3")],
            }),
            store,
            http: reqwest::Client::new(),
            panel: Default::default(),
            consent: Default::default(),
            autostart: Box::new(|on| on.unwrap_or(true)),
            newer: Default::default(),
            update: Box::new(|| {
                let (tx, rx) = oneshot::channel();
                let _ = tx.send(Ok(()));
                rx
            }),
            pick_folder: Box::new(|p| {
                let (tx, rx) = oneshot::channel();
                let _ = tx.send(Some(p.join("yeni")));
                rx
            }),
            on_receive: Box::new(move |i, _| s.lock().unwrap().push(i.name.clone())),
            drag_out: Box::new(|p| {
                let (tx, rx) = oneshot::channel();
                let _ = tx.send(Ok(p.exists()));
                rx
            }),
        });
        Test { app, dir, seen }
    }

    fn remote(method: &str, uri: &str, ip: &str) -> axum::http::request::Builder {
        Request::builder().method(method).uri(uri).header("host", "pc.x.ts.net:8474").header("x-forwarded-for", ip)
    }
    fn here(method: &str, uri: &str) -> axum::http::request::Builder {
        Request::builder().method(method).uri(uri).header("host", "127.0.0.1:47474")
    }

    async fn call(t: &Test, r: axum::http::Result<Request>) -> (StatusCode, Vec<u8>) {
        let res = router(t.app.clone()).oneshot(r.unwrap()).await.unwrap();
        let s = res.status();
        (s, axum::body::to_bytes(res.into_body(), 1 << 20).await.unwrap().to_vec())
    }

    #[tokio::test]
    async fn setup_helpers_are_for_this_computer_only() {
        let t = setup();
        let e = Body::empty;
        let turn = |r: axum::http::request::Builder| r.header("content-type", "application/json").body(Body::from(r#"{"on":false}"#));
        for (method, uri) in [("GET", "/api/qr"), ("POST", "/api/setup"), ("POST", "/api/folder/pick"), ("POST", "/api/update")] {
            assert_eq!(call(&t, remote(method, uri, "100.0.0.2").body(e())).await.0, 403, "{uri}");
        }
        assert_eq!(call(&t, turn(remote("POST", "/api/autostart", "100.0.0.2"))).await.0, 403);
        assert_eq!(call(&t, turn(here("POST", "/api/autostart"))).await.0, 200);

        let (ok, svg) = call(&t, here("GET", "/api/qr").body(e())).await;
        assert!(ok == 200 && svg.starts_with(b"<svg"));
        let picked: Value = serde_json::from_slice(&call(&t, here("POST", "/api/folder/pick").body(e())).await.1).unwrap();
        assert!(picked["folder"].as_str().unwrap().ends_with("yeni"));

        let see = |v: Vec<u8>| serde_json::from_slice::<Value>(&v).unwrap();
        assert_eq!(see(call(&t, here("GET", "/api/state").body(e())).await.1)["setup"], "ready");
        *t.app.consent.lock().unwrap() = Some("https://login.tailscale.com/f/serve".into());
        assert_eq!(see(call(&t, here("GET", "/api/state").body(e())).await.1)["setup"], "consent");
        assert!(see(call(&t, remote("GET", "/api/state", "100.0.0.2").body(e())).await.1)["setup"].is_null());
    }

    #[tokio::test]
    async fn strangers_are_refused() {
        let t = setup();
        let e = Body::empty;
        assert_eq!(call(&t, here("GET", "/api/state").body(e())).await.0, 200);
        assert_eq!(call(&t, remote("GET", "/api/state", "100.0.0.2").body(e())).await.0, 200);
        // Bilinmeyen cihaz
        assert_eq!(call(&t, remote("GET", "/api/state", "100.9.9.9").body(e())).await.0, 403);
        // DNS rebinding
        assert_eq!(call(&t, Request::get("/api/state").header("host", "kotu.com:47474").body(e())).await.0, 403);
        // Uzaktan gelip yerelmiş gibi davranan
        let r = Request::get("/api/state").header("host", "127.0.0.1:47474").header("x-forwarded-for", "100.0.0.2");
        assert_eq!(call(&t, r.body(e())).await.0, 403);
        // Bilgisayarda açık olan kötü niyetli bir site
        let r = here("POST", "/api/files?name=a.txt").header("origin", "https://kotu.com");
        assert_eq!(call(&t, r.body(Body::from("x"))).await.0, 403);
        // Telefon, bilgisayara özel işlemleri yapamaz
        assert_eq!(call(&t, remote("POST", "/api/folder/open", "100.0.0.2").body(e())).await.0, 403);
        assert_eq!(call(&t, remote("DELETE", "/api/received", "100.0.0.2").body(e())).await.0, 403);
        let r = remote("POST", "/api/panel", "100.0.0.2").header("content-type", "application/json");
        assert_eq!(call(&t, r.body(Body::from(r#"{"close":true}"#))).await.0, 403);
    }

    #[tokio::test]
    async fn files_arrive_intact_and_never_overwrite() {
        let t = setup();
        for text in ["bir", "iki"] {
            let r = remote("POST", "/api/files?name=..%5C..%5Cnot%20%C5%9F.txt&size=3", "100.0.0.2").body(Body::from(text));
            assert_eq!(call(&t, r).await.0, 200);
        }
        let read = |n: &str| std::fs::read_to_string(t.dir.join("gelen").join(n)).unwrap();
        assert_eq!(read("not ş.txt"), "bir");
        assert_eq!(read("not ş (1).txt"), "iki");
        assert_eq!(t.seen.lock().unwrap().len(), 2);
        // Gelen dosyayı yalnızca bu bilgisayar geri okuyabilir
        let uri = format!("/api/received/{}/file", t.app.store.read(|d| d.received[0].id.clone()));
        assert_eq!(call(&t, here("GET", &uri).body(Body::empty())).await, (StatusCode::OK, b"iki".to_vec()));
        assert_eq!(call(&t, remote("GET", &uri, "100.0.0.2").body(Body::empty())).await.0, 403);
        // Sürükleyip çıkarmayı da yalnızca bu bilgisayar yapar; dosya yoksa söyler
        let drag = uri.replace("/file", "/drag");
        assert_eq!(call(&t, here("POST", &drag).body(Body::empty())).await, (StatusCode::OK, br#"{"dropped":true}"#.to_vec()));
        assert_eq!(call(&t, remote("POST", &drag, "100.0.0.2").body(Body::empty())).await.0, 403);
        std::fs::rename(t.dir.join("gelen/not ş (1).txt"), t.dir.join("gelen/x")).unwrap();
        assert_eq!(call(&t, here("POST", &drag).body(Body::empty())).await.0, 400);
        // Eksik aktarım iz bırakmaz
        let r = remote("POST", "/api/files?name=yarim.bin&size=10", "100.0.0.2").body(Body::from("abc"));
        assert_eq!(call(&t, r).await.0, 400);
        let r = remote("POST", "/api/files?name=kopuk.bin", "100.0.0.2").body(Body::from_stream(futures_util::stream::iter([
            Ok(Bytes::from("abc")),
            Err(std::io::Error::other("koptu")),
        ])));
        assert_eq!(call(&t, r).await.0, 400);
        assert_eq!(std::fs::read_dir(t.dir.join("gelen")).unwrap().count(), 2);
    }

    #[tokio::test]
    async fn shortcut_form_upload() {
        let t = setup();
        let body = "--b\r\nContent-Disposition: form-data; name=\"dosya\"; filename=\"IMG_1.HEIC\"\r\n\r\nresim\r\n--b--\r\n";
        let r = remote("POST", "/api/upload", "100.0.0.2").header("content-type", "multipart/form-data; boundary=b").body(Body::from(body));
        assert_eq!(call(&t, r).await.0, 200);
        assert_eq!(std::fs::read(t.dir.join("gelen/IMG_1.HEIC")).unwrap(), b"resim");
    }

    #[tokio::test]
    async fn phone_collects_only_its_own() {
        let t = setup();
        let r = here("POST", "/api/outbox/files?to=telefon&name=rapor.pdf&size=4").body(Body::from("%PDF"));
        assert_eq!(call(&t, r).await.0, 200);
        let list = |ip: &'static str| {
            let t = &t;
            async move { serde_json::from_slice::<Value>(&call(t, remote("GET", "/api/outbox", ip).body(Body::empty())).await.1).unwrap() }
        };
        assert_eq!(list("100.0.0.3").await, json!([]));
        let mine = list("100.0.0.2").await;
        assert_eq!((&mine[0]["name"], &mine[0]["taken"]), (&json!("rapor.pdf"), &json!(false)));
        let uri = format!("/api/outbox/{}", mine[0]["id"].as_str().unwrap());
        assert_eq!(call(&t, remote("GET", &uri, "100.0.0.3").body(Body::empty())).await.0, 404);
        assert_eq!(call(&t, remote("GET", &uri, "100.0.0.2").body(Body::empty())).await, (StatusCode::OK, b"%PDF".to_vec()));
        assert_eq!(list("100.0.0.2").await[0]["taken"], true);
        // Kaydetmeden bakma: yalnızca sahibi, yalnızca zararsız türler
        for (name, ok) in [("a.docx", 200), ("a.MP4", 200), ("a.html", 400), ("a.svg", 400)] {
            let r = here("POST", &format!("/api/outbox/files?to=telefon&name={name}")).body(Body::from("x"));
            assert_eq!(call(&t, r).await.0, 200);
            let id = t.app.store.read(|d| d.outbox[0].id.clone());
            let view = format!("/api/outbox/{id}/view");
            assert_eq!(call(&t, remote("GET", &view, "100.0.0.2").body(Body::empty())).await.0, ok, "{name}");
            assert_eq!(call(&t, remote("GET", &view, "100.0.0.3").body(Body::empty())).await.0, 404);
            t.app.store.remove_outbox(|i| i.id == id);
        }
        // Başkası silemez, sahibi siler; kopya da gider
        call(&t, remote("DELETE", &uri, "100.0.0.3").body(Body::empty())).await;
        assert_eq!(std::fs::read_dir(t.app.store.outbox_dir()).unwrap().count(), 1);
        call(&t, remote("DELETE", &uri, "100.0.0.2").body(Body::empty())).await;
        assert_eq!(std::fs::read_dir(t.app.store.outbox_dir()).unwrap().count(), 0);
    }

    #[tokio::test]
    async fn text_and_settings() {
        let t = setup();
        let post = |b: axum::http::request::Builder, v: Value| b.header("content-type", "application/json").body(Body::from(v.to_string()));
        assert_eq!(call(&t, post(remote("POST", "/api/text", "100.0.0.2"), json!({"text": "merhaba"}))).await.0, 200);
        assert_eq!(call(&t, post(remote("POST", "/api/text", "100.0.0.2"), json!({"text": "  "}))).await.0, 400);
        let s = json!({"folder": t.dir.join("yeni"), "copy_text": false, "accent": "#112233"});
        assert_eq!(call(&t, post(here("POST", "/api/settings"), s)).await.0, 200);
        assert_eq!(Store::open(t.dir.join("veri")).unwrap().read(|d| d.settings.accent.clone()), "#112233");
        assert_eq!(call(&t, post(here("POST", "/api/settings"), json!({"folder": "goreli"}))).await.0, 400);
    }
}
