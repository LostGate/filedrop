//! Sağ tık > Gönder menüsü ve Windows'a dokunan küçük işler.
use crate::lang::say;
use crate::net::{Device, LOCAL_PORT};
use crate::push;
use crate::server::{enqueue_stream, Shared};
use std::path::{Path, PathBuf};
use tokio_util::io::ReaderStream;

/// `filedrop.exe --to <cihaz> dosya1 dosya2 …`
pub fn parse_args(args: &[String]) -> Option<(String, Vec<PathBuf>)> {
    let i = args.iter().position(|a| a == "--to")?;
    let files: Vec<PathBuf> = args.get(i + 2..)?.iter().map(PathBuf::from).collect();
    (!files.is_empty()).then(|| (args[i + 1].clone(), files))
}

pub async fn send_files(app: &Shared, to: &str, files: Vec<PathBuf>) -> Result<String, String> {
    let t = app.net.get().await.ok_or(say("Tailscale çalışmıyor", "Tailscale is not running"))?;
    let device = t.by_id(to).ok_or(say("Cihaz bulunamadı", "Device not found"))?;
    let total = files.len();
    let mut failed = vec![];
    for f in &files {
        if let Err(e) = send_one(app, device, &t.me.name, f).await {
            failed.push(format!("{}: {e}", f.file_name().unwrap_or_default().to_string_lossy()));
        }
    }
    if failed.is_empty() {
        Ok(say(format!("{total} dosya {} cihazına gönderildi", device.name), format!("{total} file(s) sent to {}", device.name)))
    } else {
        Err(format!("{}/{total} {}. {}", failed.len(), say("gönderilemedi", "not sent"), failed.join(", ")))
    }
}

async fn send_one(app: &Shared, to: &Device, me: &str, path: &Path) -> Result<(), String> {
    let file = tokio::fs::File::open(path).await;
    if path.is_dir() {
        return Err(say("klasör gönderilemiyor, önce zip yap", "folders can't be sent, zip it first").into());
    }
    let file = file.map_err(|e| e.to_string())?;
    let size = file.metadata().await.map_err(|e| e.to_string())?.len();
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let stream = ReaderStream::with_capacity(file, 1 << 18);
    if to.is_phone() {
        return enqueue_stream(app, to, me.into(), &name, Some(size), stream).await;
    }
    let mut url = url::Url::parse(&format!("{}/api/files", to.url())).map_err(|e| e.to_string())?;
    url.query_pairs_mut().append_pair("name", &name).append_pair("size", &size.to_string());
    let res = app
        .http
        .post(url)
        .header("content-length", size)
        .body(reqwest::Body::wrap_stream(stream))
        .send()
        .await
        .map_err(|_| say("karşı tarafta FileDrop açık değil", "FileDrop isn't running there").to_string())?;
    if res.status().is_success() {
        return Ok(());
    }
    let fallback = format!("{} {}", say("hata", "error"), res.status().as_u16());
    let body: serde_json::Value = res.json().await.unwrap_or_default();
    Err(body["error"].as_str().map(Into::into).unwrap_or(fallback))
}

/// Telefonun bildirim aboneliği hangi bilgisayardaysa oradan çaldırır.
pub async fn ring_everywhere(app: &Shared, device: &str) {
    if push::ring(&app.store, &app.http, device).await {
        return;
    }
    let Some(t) = app.net.get().await else { return };
    for pc in t.peers.iter().filter(|d| d.online && !d.is_phone()) {
        let _ = app
            .http
            .post(format!("{}/api/ring/{device}", pc.url()))
            .timeout(std::time::Duration::from_secs(20))
            .send()
            .await;
    }
}

/// Her cihaz için Gezgin'in "Gönder" menüsüne bir kısayol koyar.
pub fn sync_send_to(devices: &[Device]) {
    let Some(dir) = dirs::config_dir().map(|d| d.join(r"Microsoft\Windows\SendTo")) else { return };
    let Ok(exe) = std::env::current_exe() else { return };
    let wanted: Vec<String> = devices.iter().map(|d| format!("FileDrop - {}.lnk", d.name)).collect();
    for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n.starts_with("FileDrop - ") && n.ends_with(".lnk") && !wanted.contains(&n) {
            let _ = std::fs::remove_file(e.path());
        }
    }
    for (d, file) in devices.iter().zip(&wanted) {
        match mslnk::ShellLink::new(&exe) {
            Ok(mut l) => {
                l.set_arguments(Some(format!("--to {}", d.id)));
                if let Err(e) = l.create_lnk(dir.join(file)) {
                    eprintln!("kısayol yazılamadı: {e}");
                }
            }
            Err(e) => eprintln!("kısayol oluşturulamadı: {e}"),
        }
    }
}

pub fn open(target: impl AsRef<std::ffi::OsStr>) {
    let _ = std::process::Command::new("explorer").arg(target).spawn();
}

pub fn reveal(path: &Path) {
    let mut c = std::process::Command::new("explorer");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.raw_arg(format!("/select,\"{}\"", path.display()));
    }
    let _ = c.spawn();
}

pub fn local_url() -> String {
    format!("http://127.0.0.1:{LOCAL_PORT}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args() {
        let v = |a: &[&str]| parse_args(&a.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(v(&["filedrop.exe", "--to", "x", "a b.txt", "c"]).unwrap().1.len(), 2);
        assert!(v(&["filedrop.exe", "--to", "x"]).is_none());
        assert!(v(&["filedrop.exe", "--to"]).is_none());
        assert!(v(&["filedrop.exe", "--gizli"]).is_none());
    }
}
