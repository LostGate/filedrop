# FileDrop

[English](README.md)

![](docs/demo.webp)

Kendi cihazların arasında dosya ve metin aktarımı. PairDrop'un yaptığı işi yapar, ama yerleşik çalışır: bilgisayarda sistem tepsisinde durur, gelen dosyayı sormadan klasöre kaydeder.

Cihazları Tailscale'den tanır. Bu yüzden eşleştirme kodu yoktur, aynı Wi-Fi'da olmak gerekmez ve yalnızca aynı Tailscale hesabındaki cihazlar bağlanabilir.

## Kurulum

### Windows

1. [Releases](../../releases) sayfasından `FileDrop_x.y.z_x64-setup.exe` dosyasını indirip kur. İmzasız olduğu için SmartScreen uyarırsa "Ek bilgi > Yine de çalıştır" de.

2. FileDrop'u aç. Tailscale kurulu değilse, kapalıysa ya da hesabında izin gerekiyorsa panel ne yapılacağını söyler.

İlk açılışta Windows ile başlamaya ayarlanır. Ayarlar'dan kapatılabilir. Dil, Windows'un ve telefonun diline göre Türkçe ya da İngilizce olur.

### iPhone

1. Telefona Tailscale kur, aynı hesapla gir.
2. Bilgisayarda FileDrop > Ayarlar > Telefon ekle'deki kodu kamerayla okut.
3. Paylaş > Ana Ekrana Ekle.
4. Ana ekrandan aç ve "Bir şey gelince bildirim al" düğmesine dokun.

### iPhone paylaş menüsü (isteğe bağlı)

Fotoğraflar'dan veya başka bir uygulamadan doğrudan göndermek için Kestirmeler'de yeni bir kestirme oluştur:

1. Kestirme ayrıntılarından "Paylaşma Sayfasında Göster"i aç.
2. "Her Biri İçin Yinele" ekle, girdisi Kestirme Girdisi olsun.
3. İçine "URL'nin İçeriğini Al" ekle:
   - URL: `https://<bilgisayar-adresi>:8474/api/upload`
   - Yöntem: POST
   - İstek gövdesi: Form
   - Yeni alan: Dosya, anahtar `dosya`, değer Yineleme Öğesi

## Kullanım

- **Paneli aç (bilgisayar):** fareyi masaüstünün sağ üst köşesine götür. Köşeyi bir uygulama örtüyorsa açılmaz. Fare çekilince ya da `Esc` ile kapanır. Tepsi simgesine tıklamak da açar.
- **Gönder:** dosyayı üst kenarın sağına doğru sürükle, panel kendiliğinden açılır, cihazın üstüne bırak. Vazgeçip dosyayı dışarı çekersen, o dosyayı bırakana kadar yeniden açılmaz. Cihaza tıklayıp dosya seçmek ya da `Ctrl+V` ile yapıştırmak da olur. Yazı göndermek için kutuya yaz, sonra cihazı seç.
- **Dışarı al:** gelen dosyayı panelden tutup masaüstüne, bir klasöre ya da başka bir uygulamaya sürükle. Kopyası gelen klasöründe kalır.
- **Telefonda aç:** gelen dosyanın **Aç** düğmesine dokun. Fotoğraf, video, ses, PDF ve yazı dosyaları kaydetmeden açılır; Word, Excel ve PowerPoint'i iPhone'un kendi göstericisi açar.
- **Gezgin'den:** dosyaya sağ tık > Gönder > `FileDrop - cihaz`. Windows 11'de Gönder, "Diğer seçenekleri göster"in altındadır.
- **Bilgisayara gelen** dosya `İndirilenler\FileDrop` klasörüne kaydedilir. Gelen metin panoya kopyalanır.
- **Telefona gönderilen**, telefon alana kadar gönderen bilgisayarda bekler ve 7 gün sonra silinir. O sırada bilgisayarın açık olması gerekir.

Klasör gönderilemez, önce zip yapılmalıdır.

## Nasıl çalışıyor

| Dosya | İş |
| --- | --- |
| `src-tauri/src/net.rs` | Tailscale'den cihaz listesi, `tailscale serve` ile yayın |
| `src-tauri/src/server.rs` | HTTP sunucusu, erişim denetimi, dosya alma |
| `src-tauri/src/send.rs` | Gezgin'in Gönder menüsü |
| `src-tauri/src/push.rs` | iPhone bildirimi |
| `src-tauri/src/store.rs` | Ayarlar ve listeler |
| `src-tauri/src/pick.rs` | Klasör seçme penceresi |
| `src-tauri/src/lang.rs` | Tepsi ve bildirim yazılarının dili |
| `src-tauri/src/panel.rs` | Köşe paneli: ne zaman açılıp kapanacağı |
| `src-tauri/src/main.rs` | Tepsi, Windows bildirimleri, başlatma |
| `ui/island.js` | Bilgisayardaki adanın hareketi: yaylar, su yüzeyi, sahneler |
| `ui/i18n.js` | Diller. Yeni dil buradaki sözlüğe eklenir |
| `ui/icons.js` | Cihaz ve dosya çizimleri |
| `ui/pdf/` | PDF gösterici: pdf.js 4.10.38 (Apache-2.0), değiştirilmeden |
| `ui/` | Arayüz. Bilgisayar ve telefon aynı dosyaları kullanır, derleme adımı yoktur |
| `logo/` | Logonun kaynağı. Simgeleri `python logo/make_icons.py` üretir |

Uygulama yalnızca `127.0.0.1:47474` adresini dinler. Tailscale bunu diğer cihazlara `https://<ad>.ts.net:8474` olarak açar ve isteği hangi cihazın yaptığını bildirir. iPhone bildirimi Apple üzerinden boş gider, içinde dosya adı veya metin olmaz.

Ayarlar ve bekleyen dosyalar `%APPDATA%\dev.lostgate.filedrop` içindedir.

## Geliştirme

Node, Rust ve Visual Studio Build Tools gerekir.

```
npm install
npm test
npm run dev      # önce tepsideki kurulu sürümü kapat
npm run dev -- -- -- --deneme   # diğer cihazlara açılmadan dener
npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'   # kurulum dosyası: src-tauri/target/release/bundle/nsis
```

Yeni sürüm: `package.json`, `src-tauri/Cargo.toml` ve `src-tauri/tauri.conf.json` içindeki numarayı artır, sonra `python tools/release.py --publish NOTLAR.md`. Kurulu uygulamalar günde bir kez GitHub'a bakar ve Ayarlar'da **Güncelle** gösterir. İmza anahtarı `~/.tauri/filedrop.key` dosyasındadır, depoya girmez; kaybolursa kurulu uygulamalar güncellenemez.

Kaldırırken yayını da kapatmak için: `tailscale serve --https=8474 off`

## Lisans

[MIT](LICENSE). PDF gösterici pdf.js, Apache-2.0 ([lisansı](ui/pdf/LICENSE)).
