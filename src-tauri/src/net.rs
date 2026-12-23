//! Cihaz listesi Tailscale'den gelir: keşif, eşleştirme ve şifreleme onun işi.
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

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

async fn tailscale(args: &[&str]) -> Result<String, String> {
    let installed = PathBuf::from(r"C:\Program Files\Tailscale\tailscale.exe");
    let exe = if installed.exists() { installed } else { "tailscale".into() };
    let mut cmd = tokio::process::Command::new(exe);
    cmd.args(args).kill_on_drop(true).stdin(std::process::Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let out = tokio::time::timeout(Duration::from_secs(20), cmd.output())
        .await
        .map_err(|_| "Tailscale yanıt vermedi".to_string())?
        .map_err(|e| format!("Tailscale çalıştırılamadı: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

/// Yerel sunucuyu yalnızca tailnet'e, HTTPS ile açar. Uygulama ağa doğrudan
/// port açmadığı için Windows güvenlik duvarı izni gerekmez.
pub async fn publish() -> Result<(), String> {
    let port = format!("--https={PUBLIC_PORT}");
    let target = format!("http://127.0.0.1:{LOCAL_PORT}");
    tailscale(&["serve", "--bg", "--yes", &port, &target]).await.map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
