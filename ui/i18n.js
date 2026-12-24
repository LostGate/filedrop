"use strict";
/* Diller. Kaynak dil Türkçedir; anahtar, kodda geçen yazının kendisidir.
   Yeni dil: aşağıya EN gibi bir sözlük ekle. Sayfa ve bildirim (sw.js) ortak kullanır. */
const EN = {
  // Ana görünüm
  "Cihazlar": "Devices", "Metin": "Text", "Yazı veya bağlantı gönder": "Send text or a link", "Vazgeç": "Cancel",
  "Bütün liste": "Show all", "Ayarlar": "Settings", "Bir şey gelince bildirim al": "Notify me when something arrives",
  "Gelenler": "Received", "Klasörü aç": "Open folder", "Listeyi temizle": "Clear list", "Telefonda bekleyenler": "Waiting for phone",
  "Çevrimdışı": "Offline", "telefon": "phone", "alındı": "picked up", "bekliyor": "waiting", "Listeden kaldır": "Remove from list", "Geri al": "Take back",
  "Sil": "Delete", "Kopyala": "Copy", "Kopyalandı": "Copied", "Kopyalanamadı": "Couldn't copy", "Klasörde göster": "Show in folder",
  "Dosyayı bir cihazın üstüne bırak ya da cihaza tıkla.": "Drop a file on a device, or click the device.",
  "Henüz bir şey gelmedi": "Nothing here yet", "Bilgisayardan gönderdiklerin burada açılır.": "Files you send from your computer open here.",
  // Gönderme
  "Gönderiliyor": "Sending", "Gönderildi": "Sent", "Telefonda bekliyor": "Waiting for phone", "Gitmedi": "Not sent", "{0}/{1} gitti": "{0} of {1} sent",
  "{0} dosya": "{0} files", "{0} dosya: {1}": "{0} failed: {1}", "Yazı": "Text", "Cihaz seç": "Choose a device", "{0} hazır, cihaz seç": "{0} is ready, choose a device",
  "Tailscale kapalı": "Tailscale is off", "Tailscale hesabında başka cihaz yok": "No other devices on your Tailscale account", "Göndermek için cihaza dokun": "Tap a device to send",
  "{0} yanıt vermiyor. Orada FileDrop açık mı?": "{0} isn't responding. Is FileDrop running there?", "Bağlantı koptu": "Connection lost",
  "{0} için süren aktarım bitince tekrar dene": "Try again when the current transfer to {0} finishes", "Klasör gönderilemiyor. Önce zip yap, sonra bırak.": "Folders can't be sent. Zip it first, then drop it.",
  "Bilgisayara ulaşılamıyor. Tailscale açık mı?": "Can't reach the computer. Is Tailscale on?", "Hata {0}": "Error {0}",
  // Önizleme
  "Aç": "Open", "Kaydet": "Save", "Kapat": "Close", "Açılıyor…": "Opening…", "Sayfa {0}": "Page {0}", "Yalnızca baş tarafı gösteriliyor.": "Only the beginning is shown.",
  "Bu dosya burada gösterilemedi. Kaydedip açabilirsin.": "This file couldn't be shown here. You can save it and open it.", "Bu PDF burada gösterilemedi. Kaydedip açabilirsin.": "This PDF couldn't be shown here. You can save it and open it.",
  "Bu PDF parolalı. Kaydedip açabilirsin.": "This PDF has a password. You can save it and open it.", "Bu tür burada gösterilemiyor. Kaydedip açabilirsin.": "This type can't be shown here. You can save it and open it.",
  "İndirme yarıda kaldı": "The download was interrupted", "Bağlantı koptu, tekrar dene": "Connection lost, try again", "Kaydetme ekranı açılamadı": "Couldn't open the save sheet",
  // Kurulum
  "Önce Tailscale gerekli": "First, get Tailscale", "Cihazlarını birbirine o bağlar. Kişisel kullanımda ücretsizdir.": "It connects your devices to each other. Free for personal use.", "Tailscale'i indir": "Download Tailscale",
  "Açıp giriş yapınca cihazların burada görünür.": "Open it and sign in, and your devices will show up here.", "Tailscale'i aç": "Open Tailscale",
  "Bir izin kaldı": "One permission left", "Diğer cihazların bağlanabilmesi için Tailscale hesabında bir kez izin ver.": "Allow it once in your Tailscale account so your other devices can connect.", "İzin sayfasını aç": "Open permission page",
  "Telefon ekle": "Add a phone", "Geri": "Back", "Bitti": "Done", "Telefona Tailscale kur, aynı hesapla gir.": "Install Tailscale on the phone and sign in to the same account.",
  "Kamerayla bu kodu okut.": "Scan this code with the camera.", "Paylaş menüsünden Ana Ekrana Ekle'ye dokun.": "In the Share menu, tap Add to Home Screen.", "Telefonda açılacak adresin kodu": "Code for the address to open on the phone",
  "Adresi kopyala": "Copy address", "Başka bir Windows bilgisayar için oraya da FileDrop kur.": "For another Windows PC, install FileDrop there too.",
  "Ana ekrana ekle": "Add to Home Screen", "Paylaş'a, sonra Ana Ekrana Ekle'ye dokun. Bildirimler ancak böyle gelir.": "Tap Share, then Add to Home Screen. Notifications only work that way.",
  "Bildirim açılamadı: {0}": "Couldn't turn on notifications: {0}",
  // Ayarlar
  "Gelen dosyaların klasörü": "Save received files to", "Değiştir": "Change", "Gelen metni panoya kopyala": "Copy received text to clipboard", "Windows ile başlat": "Start with Windows", "Renk": "Color",
  "Mavi": "Blue", "Mor": "Purple", "Pembe": "Pink", "Turuncu": "Orange", "Yeşil": "Green", "Turkuaz": "Teal", "Grafit": "Graphite",
  "Yeni sürüm hazır": "Update available", "Güncelle": "Update", "İndiriliyor": "Downloading", "Güncellenemedi": "Couldn't update",
  // Bildirim
  "Fotoğraf: {0}": "Photo: {0}", "Video: {0}": "Video: {0}", "Sana bir şey gönderildi": "Something was sent to you", "{0}\nve {1} tane daha": "{0}\nand {1} more",
  // Sunucunun iletileri (server.rs)
  "Diskte yer kalmadı": "The disk is full", "Klasöre yazma izni yok": "No permission to write to the folder", "Dosya hatası": "File error", "Bulunamadı": "Not found",
  "Tailscale çalışmıyor": "Tailscale isn't running", "Geçersiz adres": "Invalid address", "Bu cihaz sana ait görünmüyor": "This device doesn't appear to be yours", "Bu siteden erişime izin yok": "Access from this site isn't allowed",
  "Yalnızca bilgisayarın kendisinden yapılabilir": "This can only be done on the computer itself", "Aktarım yarıda kesildi": "The transfer was interrupted", "Aktarım eksik kaldı": "The transfer is incomplete",
  "Metin boş": "The text is empty", "Metin çok uzun, dosya olarak gönder": "The text is too long, send it as a file", "Alıcı bulunamadı": "Recipient not found", "Bu tür burada açılamıyor": "This type can't be opened here",
  "Dosya artık yerinde değil": "The file is no longer there", "Bu bir bağlantı değil": "This isn't a link", "Sürüklenemedi": "Couldn't drag", "Klasör açılamadı": "Couldn't open the folder", "Klasörü tam yoluyla yaz, örneğin D:\\Gelenler": "Enter the full folder path, for example D:\\Received",
  "Windows bu ayarı değiştirmeye izin vermedi": "Windows didn't allow this setting to change", "Tailscale açılamadı. Başlat menüsünden aç": "Couldn't open Tailscale. Open it from the Start menu", "Kod oluşturulamadı": "Couldn't create the code",
};
const LANG = /^tr\b/i.test(navigator.language) ? "tr" : "en";
/** Yazıyı kullanıcının dilinde verir. `Klasör açılamadı: …` gibi iletilerde yalnızca baş tarafı çevrilir. */
const t = (text, ...parts) => {
  let out = text;
  if (LANG !== "tr") {
    const cut = text.indexOf(": ");
    out = EN[text] ?? (EN[text.slice(0, cut)] ? EN[text.slice(0, cut)] + text.slice(cut) : text);
  }
  return out.replace(/\{(\d)\}/g, (_, n) => parts[n]);
};
const percent = (n) => (LANG === "tr" ? `%${n}` : `${n}%`);

if (typeof document !== "undefined") {
  document.documentElement.lang = LANG;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const s = walk.currentNode.data.trim(); if (s) walk.currentNode.data = walk.currentNode.data.replace(s, () => t(s)); }
  for (const a of ["aria-label", "title", "placeholder", "alt"]) for (const n of document.querySelectorAll(`[${a}]`)) n.setAttribute(a, t(n.getAttribute(a)));
}
