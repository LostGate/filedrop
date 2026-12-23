//! iPhone'a "bir şey geldi" bildirimi. İçerik gönderilmez: Apple yalnızca
//! boş bir uyarı taşır, dosya adı veya metin tailnet dışına çıkmaz.
use crate::store::{now, Store};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use p256::ecdsa::{signature::Signer, Signature, SigningKey};

fn key(store: &Store) -> SigningKey {
    let saved = store.read(|d| d.vapid_key.clone());
    if let Some(k) = B64.decode(saved).ok().and_then(|b| SigningKey::from_slice(&b).ok()) {
        return k;
    }
    store.write(|d| {
        let k = SigningKey::random(&mut p256::elliptic_curve::rand_core::OsRng);
        d.vapid_key = B64.encode(k.to_bytes());
        k
    })
}

pub fn public_key(store: &Store) -> String {
    B64.encode(key(store).verifying_key().to_encoded_point(false).as_bytes())
}

/// Sunucuyu rastgele adreslere istek atmaya zorlamasınlar diye bilinen servisler.
pub fn valid_endpoint(endpoint: &str) -> bool {
    url::Url::parse(endpoint).is_ok_and(|u| {
        u.scheme() == "https"
            && u.port().is_none()
            && u.host_str().is_some_and(|h| {
                h == "fcm.googleapis.com"
                    || [".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com"].iter().any(|s| h.ends_with(s))
            })
    })
}

fn token(k: &SigningKey, endpoint: &str) -> Option<String> {
    let aud = url::Url::parse(endpoint).ok()?.origin().ascii_serialization();
    let head = B64.encode(r#"{"typ":"JWT","alg":"ES256"}"#);
    let body = B64.encode(serde_json::json!({"aud": aud, "exp": now() + 12 * 3600, "sub": "mailto:filedrop@example.com"}).to_string());
    let msg = format!("{head}.{body}");
    let sig: Signature = k.sign(msg.as_bytes());
    Some(format!("{msg}.{}", B64.encode(sig.to_bytes())))
}

/// Cihazın bu bilgisayarda aboneliği varsa bildirim yollar.
pub async fn ring(store: &Store, http: &reqwest::Client, device: &str) -> bool {
    let subs: Vec<String> =
        store.read(|d| d.subscriptions.iter().filter(|s| s.device == device).map(|s| s.endpoint.clone()).collect());
    let mut rang = false;
    for endpoint in subs {
        let k = key(store);
        let Some(jwt) = token(&k, &endpoint) else { continue };
        let res = http
            .post(&endpoint)
            .header("TTL", "86400")
            .header("Urgency", "high")
            .header("Content-Length", "0")
            .header("Authorization", format!("vapid t={jwt}, k={}", public_key(store)))
            .timeout(std::time::Duration::from_secs(15))
            .send()
            .await;
        match res {
            Ok(r) if r.status().is_success() => rang = true,
            Ok(r) if matches!(r.status().as_u16(), 404 | 410) => {
                store.write(|d| d.subscriptions.retain(|s| s.endpoint != endpoint))
            }
            Ok(r) => eprintln!("bildirim reddedildi: {}", r.status()),
            Err(e) => eprintln!("bildirim gönderilemedi: {}", e.without_url()),
        }
    }
    rang
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoints() {
        assert!(valid_endpoint("https://web.push.apple.com/abc"));
        assert!(!valid_endpoint("http://web.push.apple.com/abc"));
        assert!(!valid_endpoint("https://evilpush.apple.com.example.org/"));
        assert!(!valid_endpoint("https://127.0.0.1/"));
    }
}
