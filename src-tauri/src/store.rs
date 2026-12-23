//! Ayarlar, gelen kutusu ve telefonları bekleyen gönderiler. Hepsi tek JSON dosyasında.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const KEEP_RECEIVED: usize = 50;
const OUTBOX_DAYS: u64 = 7;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Gelen dosyaların kaydedildiği klasör.
    pub folder: PathBuf,
    /// Gelen metin otomatik olarak panoya kopyalansın mı?
    pub copy_text: bool,
    /// Arayüzün vurgu rengi, `#rrggbb`.
    pub accent: String,
}

impl Default for Settings {
    fn default() -> Self {
        let downloads = dirs::download_dir().or_else(dirs::home_dir).unwrap_or_default();
        Settings { folder: downloads.join("FileDrop"), copy_text: true, accent: "#0a84ff".into() }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    /// Gelen kutusunda gönderenin adı, giden kutusunda alıcının kimliği.
    pub peer: String,
    pub from: String,
    pub name: String,
    pub size: u64,
    pub at: u64,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub path: Option<PathBuf>,
    #[serde(default)]
    pub taken: bool,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Subscription {
    pub device: String,
    pub endpoint: String,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Data {
    pub settings: Settings,
    pub received: Vec<Item>,
    pub outbox: Vec<Item>,
    pub subscriptions: Vec<Subscription>,
    pub vapid_key: String,
    pub autostart_done: bool,
}

pub struct Store {
    dir: PathBuf,
    data: Mutex<Data>,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

impl Store {
    pub fn open(dir: PathBuf) -> std::io::Result<Self> {
        std::fs::create_dir_all(dir.join("giden"))?;
        let file = dir.join("filedrop.json");
        let data = match std::fs::read(&file) {
            Ok(b) => serde_json::from_slice(&b).unwrap_or_else(|_| {
                // Bozuk dosyanın üstüne yazma, kenara koy.
                let _ = std::fs::rename(&file, dir.join("filedrop.bozuk.json"));
                Data::default()
            }),
            Err(_) => Data::default(),
        };
        Ok(Store { dir, data: Mutex::new(data) })
    }

    pub fn read<T>(&self, f: impl FnOnce(&Data) -> T) -> T {
        f(&self.data.lock().unwrap())
    }

    pub fn write<T>(&self, f: impl FnOnce(&mut Data) -> T) -> T {
        let mut d = self.data.lock().unwrap();
        let out = f(&mut d);
        let tmp = self.dir.join("filedrop.json.tmp");
        let saved = serde_json::to_vec_pretty(&*d)
            .map_err(std::io::Error::other)
            .and_then(|b| std::fs::write(&tmp, b))
            .and_then(|_| std::fs::rename(&tmp, self.dir.join("filedrop.json")));
        if let Err(e) = saved {
            eprintln!("durum kaydedilemedi: {e}");
        }
        out
    }

    pub fn outbox_dir(&self) -> PathBuf {
        self.dir.join("giden")
    }

    pub fn add_received(&self, item: Item) {
        self.write(|d| {
            d.received.insert(0, item);
            d.received.truncate(KEEP_RECEIVED);
        });
    }

    /// Süresi dolan gönderileri kopyalarıyla birlikte siler.
    pub fn expire(&self) {
        let limit = now().saturating_sub(OUTBOX_DAYS * 86400);
        if self.read(|d| d.outbox.iter().any(|i| i.at < limit)) {
            self.remove_outbox(|i| i.at < limit);
        }
    }

    pub fn remove_outbox(&self, matches: impl Fn(&Item) -> bool) {
        let gone: Vec<Item> = self.write(|d| {
            let (gone, keep) = std::mem::take(&mut d.outbox).into_iter().partition(|i| matches(i));
            d.outbox = keep;
            gone
        });
        for p in gone.into_iter().filter_map(|i| i.path) {
            let _ = std::fs::remove_file(p);
        }
    }
}

/// Karşıdan gelen adı Windows'ta güvenle yazılabilir tek bir dosya adına çevirir.
pub fn safe_name(raw: &str) -> String {
    let last = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = last
        .chars()
        .map(|c| if c.is_control() || r#"<>:"|?*"#.contains(c) { '_' } else { c })
        .collect();
    let clean = clean.trim().trim_end_matches(['.', ' ']);
    if clean.is_empty() {
        return "dosya".into();
    }
    let stem = clean.split('.').next().unwrap_or("").trim_end().to_uppercase();
    let numbered = |p: &str| {
        stem.strip_prefix(p).is_some_and(|r| r.chars().count() == 1 && r.chars().all(|c| "123456789¹²³".contains(c)))
    };
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$") || numbered("COM") || numbered("LPT");
    let name = if reserved { format!("_{clean}") } else { clean.to_string() };
    if name.encode_utf16().count() <= 180 {
        return name;
    }
    let (stem, ext) = split_ext(&name);
    let ext: String = ext.chars().take(20).collect();
    format!("{}{}", stem.chars().take(80).collect::<String>(), ext)
}

fn split_ext(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(i) if i > 0 => name.split_at(i),
        _ => (name, ""),
    }
}

/// Var olan dosyanın üstüne yazmadan yerleştirir: `foto (1).jpg`.
pub fn place(tmp: &Path, dir: &Path, name: &str) -> std::io::Result<PathBuf> {
    static LOCK: Mutex<()> = Mutex::new(());
    let _guard = LOCK.lock().unwrap();
    let (stem, ext) = split_ext(name);
    let mut target = dir.join(name);
    let mut n = 1;
    while target.symlink_metadata().is_ok() {
        target = dir.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    std::fs::rename(tmp, &target)?;
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        for (raw, want) in [
            ("tatil.jpg", "tatil.jpg"),
            ("şöyle böyle.pdf", "şöyle böyle.pdf"),
            (r"..\..\Windows\evil.exe", "evil.exe"),
            ("../../etc/passwd", "passwd"),
            ("..", "dosya"),
            ("", "dosya"),
            ("a:gizli.txt", "a_gizli.txt"),
            ("NUL.txt", "_NUL.txt"),
            ("com1", "_com1"),
            ("company.txt", "company.txt"),
            ("rapor. ", "rapor"),
        ] {
            assert_eq!(safe_name(raw), want, "{raw:?}");
        }
        let long = safe_name(&format!("{}.jpg", "ü".repeat(400)));
        assert!(long.ends_with(".jpg") && long.chars().count() < 120);
    }
}
