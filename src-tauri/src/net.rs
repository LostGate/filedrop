//! Cihaz listesi Tailscale'den gelir: keşif, eşleştirme ve şifreleme onun işi.
use futures_util::{stream, Stream, StreamExt};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::future::Future;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};

/// Uygulamanın yalnızca bu bilgisayardan erişilen portu.
pub const LOCAL_PORT: u16 = 47474;
/// `tailscale serve` ile diğer cihazlara HTTPS olarak açılan port.
pub const PUBLIC_PORT: u16 = 8474;

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub os: String,
    pub dns: String,
    pub online: bool,
    #[serde(skip)]
    pub ips: Vec<String>,
}

impl Device {
    /// Telefonlarda sunucu çalışmaz; onlara gidenler gönderen bilgisayarda bekler.
    pub fn is_phone(&self) -> bool {
        matches!(self.os.as_str(), "iOS" | "android")
    }
    pub fn url(&self) -> String {
        format!("https://{}:{}", self.dns, PUBLIC_PORT)
    }
}

#[derive(Clone, Debug)]
pub struct Tailnet {
    pub me: Device,
    /// Yalnızca aynı kullanıcıya ait cihazlar.
    pub peers: Vec<Device>,
}

impl Tailnet {
    pub fn by_id(&self, id: &str) -> Option<&Device> {
        self.peers.iter().find(|d| d.id == id)
    }
    pub fn by_ip(&self, ip: &str) -> Option<&Device> {
        std::iter::once(&self.me).chain(&self.peers).find(|d| d.ips.iter().any(|i| i == ip))
    }
}

pub fn parse_status(j: &Value) -> Option<Tailnet> {
    if j["BackendState"] != "Running" {
        return None;
    }
    let device = |p: &Value| -> Option<Device> {
        let dns = p["DNSName"].as_str()?.trim_end_matches('.').to_lowercase();
        Some(Device {
            id: p["ID"].as_str()?.into(),
            name: dns.split('.').next().filter(|s| !s.is_empty())?.into(),
            os: p["OS"].as_str().unwrap_or("").into(),
            online: p["Online"].as_bool().unwrap_or(false),
            ips: p["TailscaleIPs"].as_array()?.iter().filter_map(|i| i.as_str().map(Into::into)).collect(),
            dns,
        })
    };
    let user = j["Self"]["UserID"].as_u64()?;
    let mut peers: Vec<Device> = j["Peer"]
        .as_object()
        .map(|m| {
            m.values()
                // Etiketli ve paylaşılan makineler kişisel cihaz sayılmaz.
                .filter(|p| p["UserID"].as_u64() == Some(user) && p["Tags"].is_null() && p["ShareeNode"] != true)
                .filter_map(device)
                .collect()
        })
        .unwrap_or_default();
    peers.sort_by(|a, b| a.name.cmp(&b.name));
    Some(Tailnet { me: device(&j["Self"])?, peers })
}

pub enum Net {
    Live(Mutex<Option<(Instant, Option<Tailnet>)>>),
    #[cfg(test)]
    Fixed(Tailnet),
}

impl Net {
    pub fn live() -> Self {
        Net::Live(Mutex::new(None))
    }

    /// `None`: Tailscale kapalı ya da kurulu değil.
    pub async fn get(&self) -> Option<Tailnet> {
        match self {
            #[cfg(test)]
            Net::Fixed(t) => Some(t.clone()),
            Net::Live(cache) => {
                if let Some((at, t)) = &*cache.lock().unwrap() {
                    if at.elapsed() < Duration::from_secs(4) {
                        return t.clone();
                    }
                }
                let fresh = match tailscale(&["status", "--json"]).await {
                    Ok(s) => serde_json::from_str(&s).ok().and_then(|j| parse_status(&j)),
                    Err(_) => None,
                };
                *cache.lock().unwrap() = Some((Instant::now(), fresh.clone()));
                fresh
            }
        }
    }
}

const HOME: &str = r"C:\Program Files\Tailscale";

fn exe() -> Option<PathBuf> {
    let on_path = std::env::var_os("PATH").into_iter().flat_map(|p| std::env::split_paths(&p).collect::<Vec<_>>());
    std::iter::once(PathBuf::from(HOME)).chain(on_path).map(|d| d.join("tailscale.exe")).find(|p| p.is_file())
}

/// Tailscale kurulu mu?
pub fn installed() -> bool {
    exe().is_some()
}

/// Tailscale'in kendi penceresini açar; giriş ve bağlanma orada yapılır.
pub fn launch() -> bool {
    std::process::Command::new(Path::new(HOME).join("tailscale-ipn.exe")).spawn().is_ok()
}

async fn tailscale(args: &[&str]) -> Result<String, String> {
    let out = tokio::time::timeout(Duration::from_secs(20), command(args)?.output())
        .await
        .map_err(|_| "Tailscale yanıt vermedi".to_string())?
        .map_err(|e| format!("Tailscale çalıştırılamadı: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn command(args: &[&str]) -> Result<tokio::process::Command, String> {
    let mut cmd = tokio::process::Command::new(exe().ok_or("Tailscale kurulu değil")?);
    cmd.args(args).kill_on_drop(true).stdin(std::process::Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    Ok(cmd)
}

#[derive(Debug)]
pub enum Unpublished {
    /// Hesapta bir kez izin verilmesi gerekiyor; adres Tailscale'in izin sayfası.
    NeedsConsent(String),
    Failed(String),
}

/// `tailscale serve` izin isterken yazdığı adres.
fn consent_link(line: &str) -> Option<String> {
    let link = line.split_whitespace().find(|w| w.starts_with("https://login.tailscale.com/"))?;
    url::Url::parse(link).ok().map(Into::into)
}

/// Yerel sunucuyu yalnızca tailnet'e, HTTPS ile açar. Uygulama ağa doğrudan
/// port açmadığı için Windows güvenlik duvarı izni gerekmez.
pub async fn publish() -> Result<(), Unpublished> {
    let port = format!("--https={PUBLIC_PORT}");
    let target = format!("http://127.0.0.1:{LOCAL_PORT}");
    let mut cmd = command(&["serve", "--bg", "--yes", &port, &target]).map_err(Unpublished::Failed)?;
    let mut child = cmd
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| Unpublished::Failed(e.to_string()))?;
    let (Some(out), Some(err)) = (child.stdout.take(), child.stderr.take()) else {
        return Err(Unpublished::Failed("çıktı okunamadı".into()));
    };
    watch_publish(out, err, async { child.wait().await.is_ok_and(|s| s.success()) }).await
}

fn lines(from: impl AsyncRead + Unpin) -> impl Stream<Item = String> {
    stream::unfold(BufReader::new(from).lines(), |mut l| async { l.next_line().await.ok().flatten().map(|line| (line, l)) })
}

/// İzin gerekiyorsa komut adresi yazıp izin verilene kadar bekler; adres görülünce beklenmez.
async fn watch_publish(
    out: impl AsyncRead + Unpin,
    err: impl AsyncRead + Unpin,
    finished: impl Future<Output = bool>,
) -> Result<(), Unpublished> {
    let mut lines = std::pin::pin!(stream::select(lines(out), lines(err)));
    let mut said = String::new();
    let read = async {
        while let Some(line) = lines.next().await {
            if let Some(link) = consent_link(&line) {
                return Err(Unpublished::NeedsConsent(link));
            }
            said = line;
        }
        if finished.await { Ok(()) } else { Err(Unpublished::Failed(std::mem::take(&mut said))) }
    };
    tokio::time::timeout(Duration::from_secs(20), read)
        .await
        .unwrap_or_else(|_| Err(Unpublished::Failed("Tailscale yanıt vermedi".into())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// İlk kurulumda Tailscale izin ister ve komut asılı kalır; adres hemen alınmalı.
    #[tokio::test]
    async fn consent_is_noticed_without_waiting() {
        let said = b"\nServe is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=abc\n\n";
        // Hangi çıktıya yazarsa yazsın, öbürü açık kalsa da beklenmez.
        for swap in [false, true] {
            let (_open, silent) = tokio::io::duplex(8);
            let r = if swap { watch_publish(silent, &said[..], std::future::pending()).await } else { watch_publish(&said[..], silent, std::future::pending()).await };
            assert!(matches!(r, Err(Unpublished::NeedsConsent(u)) if u == "https://login.tailscale.com/f/serve?node=abc"));
        }
        let fine = b"Available within your tailnet:\n\nhttps://pc.x.ts.net:8474/\n";
        assert!(watch_publish(&fine[..], &b""[..], async { true }).await.is_ok());
        assert!(matches!(watch_publish(&b""[..], &b"olmadi"[..], async { false }).await, Err(Unpublished::Failed(m)) if m == "olmadi"));
    }

    #[test]
    fn only_own_devices() {
        let node = |id: &str, user: u64| {
            json!({"ID": id, "DNSName": format!("{id}.x.ts.net."), "OS": "windows", "Online": true,
                   "UserID": user, "TailscaleIPs": ["100.1.1.1"]})
        };
        let mut tagged = node("sunucu", 1);
        tagged["Tags"] = json!(["tag:x"]);
        let t = parse_status(&json!({"BackendState": "Running", "Self": node("ben", 1),
            "Peer": {"a": node("laptop", 1), "b": node("yabanci", 2), "c": tagged}}))
        .unwrap();
        assert_eq!(t.peers.iter().map(|d| d.name.as_str()).collect::<Vec<_>>(), ["laptop"]);
        assert_eq!(t.me.dns, "ben.x.ts.net");
        assert!(parse_status(&json!({"BackendState": "Stopped"})).is_none());
    }
}
