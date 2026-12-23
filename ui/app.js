"use strict";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

const ICONS = {
  phone: "M13 4h14a3 3 0 0 1 3 3v26a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM18 31h4",
  pc: "M6 7h28a2 2 0 0 1 2 2v17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM14 34h12M20 28v6",
};
function icon(kind) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const p = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 40 40");
  svg.setAttribute("aria-hidden", "true");
  for (const [k, v] of Object.entries({ d: ICONS[kind], fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" })) p.setAttribute(k, v);
  svg.append(p);
  return svg;
}

let state = null;
let staged = null; // {files} ya da {text}: hedef cihaz seçilmeyi bekliyor
let picking = null;
const status = new Map(); // cihaz kimliği -> {text, progress, busy}
const ready = new Map(); // indirilen gönderi -> File
const downloading = new Map(); // gönderi -> yüzde

const size = (b) => {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (b >= 1000 && i < 4) { b /= 1000; i++; }
  return `${b.toLocaleString("tr", { maximumFractionDigits: i > 1 ? 1 : 0 })} ${u[i]}`;
};
const when = (s) => {
  const d = new Date(s * 1000);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString("tr", today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const isLink = (t) => /^https?:\/\/\S+$/i.test((t || "").trim());

let alertTimer;
function warn(msg) {
  $("alert").textContent = msg;
  $("alert").hidden = false;
  clearTimeout(alertTimer);
  alertTimer = setTimeout(() => ($("alert").hidden = true), 8000);
}

async function api(url, opts = {}) {
  if (opts.json) opts = { ...opts, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(opts.json) };
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Hata ${r.status}`);
  return j;
}

/* ---------- Gönderme ---------- */

// Bilgisayara doğrudan gider; telefon için bu bilgisayarda bekletilir.
const target = (d, kind) => (d.url ? `${d.url}/api/${kind}` : `/api/outbox/${kind}`);

function upload(d, file, onProgress) {
  return new Promise((resolve, reject) => {
    const q = new URLSearchParams({ name: file.name, size: file.size });
    if (!d.url) q.set("to", d.id);
    const x = new XMLHttpRequest();
    x.open("POST", `${target(d, "files")}?${q}`);
    x.setRequestHeader("content-type", "application/octet-stream");
    x.upload.onprogress = (e) => onProgress(e.loaded);
    x.onload = () => {
      if (x.status < 300) return resolve();
      let msg = `Hata ${x.status}`;
      try { msg = JSON.parse(x.responseText).error || msg; } catch {}
      reject(new Error(x.status === 502 ? `${d.name} üzerinde Aktar açık değil` : msg));
    };
    x.onerror = () => reject(new Error(d.url ? `${d.name} ile bağlantı kurulamadı. Orada Aktar açık mı?` : "Bağlantı koptu"));
    x.send(file);
  });
}

function setStatus(id, s) {
  status.set(id, s);
  renderDevices();
  if (!s.busy) setTimeout(() => { if (status.get(id) === s) { status.delete(id); renderDevices(); } }, 5000);
}

async function sendFiles(d, files) {
  files = [...files];
  if (!files.length) return;
  if (status.get(d.id)?.busy) return warn(`${d.name} için süren bir aktarım var, bitince tekrar dene`);
  const total = files.reduce((s, f) => s + f.size, 0) || 1;
  let done = 0, sent = 0;
  const errors = [];
  let lock = null;
  try { lock = await navigator.wakeLock?.request("screen"); } catch {}
  for (const f of files) {
    const show = (n) => {
      const p = Math.min((done + n) / total, 1);
      setStatus(d.id, { busy: true, progress: p, text: `${files.length > 1 ? `${sent + errors.length + 1}/${files.length} ` : ""}gönderiliyor, %${Math.round(p * 100)}` });
    };
    show(0);
    try { await upload(d, f, show); sent++; } catch (e) { errors.push(`${f.name}: ${e.message}`); }
    done += f.size;
  }
  lock?.release().catch(() => {});
  setStatus(d.id, { text: errors.length ? `${sent}/${files.length} gönderildi` : files.length > 1 ? `${sent} dosya gönderildi` : "Gönderildi" });
  if (errors.length) warn(errors.join("\n"));
  refresh();
}

async function sendText(d, text) {
  try {
    await api(target(d, "text"), { json: { text, to: d.id } });
    setStatus(d.id, { text: "Metin gönderildi" });
    refresh();
    return true;
  } catch (e) {
    warn(e instanceof TypeError ? `${d.name} ile bağlantı kurulamadı. Orada Aktar açık mı?` : e.message);
    return false;
  }
}

function stage(s) {
  staged = s;
  $("staged").hidden = !s;
  document.body.classList.toggle("staging", !!s);
  if (s) $("staged-label").textContent = `${s.files ? (s.files.length > 1 ? `${s.files.length} dosya` : s.files[0].name) : "Metin"} hazır. Göndereceğin cihazı seç.`;
}

function choose(d) {
  if (staged) {
    const s = staged;
    stage(null);
    return s.files ? sendFiles(d, s.files) : sendText(d, s.text);
  }
  picking = d;
  $("picker").value = "";
  $("picker").click();
}
$("picker").onchange = () => picking && sendFiles(picking, $("picker").files);
$("staged-cancel").onclick = () => stage(null);

function composeText(d) {
  const dlg = $("text-dialog");
  $("text-title").textContent = `${d.name} cihazına metin gönder`;
  dlg.returnValue = "";
  dlg.onclose = async () => {
    const text = $("text").value;
    if (dlg.returnValue !== "ok" || !text.trim()) return;
    if (await sendText(d, text)) $("text").value = ""; // Hata olursa yazılan kaybolmasın.
  };
  dlg.showModal();
}
$("text").onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $("text-dialog").close("ok"); };

/* ---------- Sürükle bırak ve yapıştır ---------- */

function dropped(dt) {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.());
  const files = [...dt.files].filter((_, i) => !entries[i]?.isDirectory);
  if (files.length < dt.files.length) warn("Klasör gönderilemiyor. Önce zip yap, sonra bırak.");
  return files;
}
const hasFiles = (e) => e.dataTransfer?.types.includes("Files");
addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  const card = e.target.closest?.(".device:not(.off)");
  document.querySelectorAll(".device").forEach((c) => c.classList.toggle("over", c === card));
});
const clearOver = () => document.querySelectorAll(".over").forEach((c) => c.classList.remove("over"));
addEventListener("dragleave", (e) => { if (!e.relatedTarget) clearOver(); });
addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  clearOver();
  const files = dropped(e.dataTransfer);
  if (!files.length) return;
  const d = state?.devices.find((d) => d.id === e.target.closest?.(".device:not(.off)")?.dataset.id);
  d ? sendFiles(d, files) : stage({ files });
});
addEventListener("paste", (e) => {
  if (e.target.closest?.("textarea, input")) return;
  const files = [...e.clipboardData.files];
  const text = e.clipboardData.getData("text/plain");
  if (files.length) stage({ files });
  else if (text.trim()) stage({ text });
});

/* ---------- Gelenler ---------- */

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const old = button.textContent;
    button.textContent = "Kopyalandı";
    setTimeout(() => (button.textContent = old), 1500);
  } catch { warn("Kopyalanamadı"); }
}

const BIG = 300e6; // Üstü belleğe alınmaz, tarayıcının indiricisine bırakılır.

async function fetchItem(i) {
  const url = `${i.base}/api/outbox/${i.id}`;
  if (i.size > BIG || !navigator.canShare) { location.href = url; return; }
  downloading.set(i.id, 0);
  renderInbox();
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Hata ${r.status}`);
    const reader = r.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      downloading.set(i.id, Math.round((got / (i.size || 1)) * 100));
      renderInbox();
    }
    if (got !== i.size) throw new Error("İndirme yarıda kaldı");
    ready.set(i.id, new File(parts, i.name, { type: mime(i.name) }));
  } catch (e) {
    warn(e instanceof TypeError ? "Bağlantı koptu, tekrar dene" : e.message);
  }
  downloading.delete(i.id);
  renderInbox();
}

// iOS "Görüntüyü Kaydet" seçeneğini yalnızca doğru türle gösterir.
const TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", svg: "image/svg+xml",
  mp4: "video/mp4", mov: "video/quicktime", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", pdf: "application/pdf", txt: "text/plain", zip: "application/zip",
};
const mime = (n) => TYPES[n.split(".").pop().toLowerCase()] || "application/octet-stream";

async function shareItem(i) {
  const file = ready.get(i.id);
  if (!navigator.canShare?.({ files: [file] })) {
    const url = URL.createObjectURL(file);
    el("a", { href: url, download: i.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") warn("Kaydetme ekranı açılamadı"); }
}

async function removeItem(i) {
  try { await api(`${i.base || ""}/api/outbox/${i.id}`, { method: "DELETE" }); } catch (e) { warn(e.message); }
  ready.delete(i.id);
  refresh();
}

function button(label, onclick, props = {}) {
  return el("button", { textContent: label, onclick, className: "quiet", ...props });
}
function row(i, meta, buttons) {
  return el("li", { className: `item${i.taken ? " taken" : ""}` },
    el("div", {}, el("div", { className: "name", textContent: i.text ?? i.name }), el("div", { className: "meta", textContent: meta })),
    el("div", { className: "buttons" }, ...buttons));
}

let inbox = [];
let drawn = {};
/** Değişmeyen listeyi yeniden çizmez; tıklama ve odak kaybolmaz. */
function draw(id, key, nodes) {
  key = JSON.stringify(key);
  if (drawn[id] === key) return;
  drawn[id] = key;
  $(id).replaceChildren(...nodes());
}

function renderInbox() {
  $("inbox-empty").hidden = inbox.length > 0;
  $("inbox-empty").textContent = state?.local
    ? "Henüz bir şey gelmedi. Gelen dosyalar burada ve seçtiğin klasörde görünür."
    : "Sana gönderilmiş bir şey yok.";
  draw("inbox", [inbox, [...ready.keys()], [...downloading]], () => inbox.map((i) => {
    const meta = `${i.from}, ${when(i.at)}${i.text == null ? `, ${size(i.size)}` : ""}`;
    const b = [];
    if (i.text != null) {
      b.push(button("Kopyala", (e) => copy(i.text, e.target)));
      if (isLink(i.text)) b.push(button("Aç", () => state.local ? api(`/api/received/${i.id}/open`, { method: "POST" }).catch((e) => warn(e.message)) : window.open(i.text.trim(), "_blank", "noopener")));
    } else if (state.local) {
      b.push(button("Göster", () => api(`/api/received/${i.id}/open`, { method: "POST" }).catch((e) => warn(e.message))));
    } else if (downloading.has(i.id)) {
      b.push(button(`%${downloading.get(i.id)}`, null, { disabled: true }));
    } else if (ready.has(i.id)) {
      b.push(button("Kaydet", () => shareItem(i), { className: "primary" }));
    } else {
      b.push(button("İndir", () => fetchItem(i)));
    }
    if (!state.local) b.push(button("Sil", () => removeItem(i)));
    return row(i, meta, b);
  }));
}

function renderDevices() {
  if (!state) return;
  const list = $("devices");
  const ids = state.devices.map((d) => d.id).join();
  if (list.dataset.ids !== ids) {
    list.dataset.ids = ids;
    list.replaceChildren(...state.devices.map((d) => {
      const li = el("li", { className: "device" },
        el("button", { className: "pick" }, icon(d.phone ? "phone" : "pc"), el("span", {}, el("strong", { textContent: d.name }), el("span", { className: "meta" }))),
        button("Metin", () => composeText(state.devices.find((x) => x.id === d.id)), { className: "write quiet", ariaLabel: `${d.name} cihazına metin gönder` }),
        el("div", { className: "progress" }, el("i")));
      li.dataset.id = d.id;
      li.querySelector(".pick").onclick = () => choose(state.devices.find((x) => x.id === d.id));
      return li;
    }));
  }
  state.devices.forEach((d, n) => {
    const li = list.children[n];
    const s = status.get(d.id);
    const off = !d.online && !d.phone;
    li.classList.toggle("off", off);
    li.querySelectorAll("button").forEach((b) => (b.disabled = off));
    li.querySelector(".meta").textContent = s?.text ?? (off ? "Çevrimdışı" : state.local ? "Dosya bırak ya da seçmek için tıkla" : "Dosya seçmek için dokun");
    li.querySelector("i").style.transform = `scaleX(${s?.busy ? s.progress : 0})`;
  });
}

/* ---------- Durum ---------- */

const boxes = new Map(); // bilgisayar adresi -> oradaki gönderiler
const asking = new Set();

/** Telefon: kendisine bırakılanları çevrimiçi bütün bilgisayarlardan toplar.
 *  Yanıt vermeyen bir bilgisayar diğerlerinin listesini bekletmez. */
async function collect() {
  const bases = ["", ...state.devices.filter((d) => d.url && d.online && d.url !== location.origin).map((d) => d.url)];
  for (const base of boxes.keys()) if (!bases.includes(base)) boxes.delete(base);
  const ask = async (base) => {
    if (asking.has(base)) return;
    asking.add(base);
    try {
      const list = await api(`${base}/api/outbox`, { signal: AbortSignal.timeout(6000) });
      boxes.set(base, list.map((i) => ({ ...i, base })));
    } catch {
      boxes.delete(base);
    } finally {
      asking.delete(base);
    }
    inbox = [...boxes.values()].flat().sort((a, b) => b.at - a.at);
    renderInbox();
  };
  bases.slice(1).forEach(ask);
  await ask("");
}

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    state = await api("/api/state");
    const root = document.documentElement.style;
    root.setProperty("--accent", state.accent);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(state.accent.slice(i, i + 2), 16));
    root.setProperty("--on-accent", r * 0.299 + g * 0.587 + b * 0.114 > 160 ? "#17201e" : "#fff");
    $("me").textContent = !state.tailscale ? "Tailscale kapalı. Açınca cihazların görünür." : state.devices.length ? `Bu cihaz: ${state.me}` : "Tailscale hesabında başka cihaz yok.";
    for (const id of ["settings-open", "folder-open"]) $(id).hidden = !state.local;
    renderDevices();
    if (state.local) {
      inbox = state.received;
      renderInbox();
    } else {
      await collect();
    }
    $("clear").hidden = !state.local || !inbox.length;
    const waiting = state.waiting ?? [];
    $("waiting-section").hidden = !waiting.length;
    draw("waiting", waiting, () => waiting.map((i) => {
      const to = state.devices.find((d) => d.id === i.peer)?.name ?? "Telefon";
      return row(i, `${to}, ${i.taken ? "alındı" : `bekliyor, ${when(i.at)}`}`, [button(i.taken ? "Kaldır" : "Geri al", () => removeItem(i))]);
    }));
    setupPush();
  } catch (e) {
    $("me").textContent = e instanceof TypeError ? "Bilgisayara ulaşılamıyor. Tailscale açık mı?" : e.message;
  } finally {
    refreshing = false;
  }
}

$("clear").onclick = () => api("/api/received", { method: "DELETE" }).then(refresh, (e) => warn(e.message));
$("folder-open").onclick = () => api("/api/folder/open", { method: "POST" }).catch((e) => warn(e.message));

/* ---------- Ayarlar ---------- */

$("settings-open").onclick = () => {
  const f = $("settings-form").elements;
  f.folder.value = state.settings.folder;
  f.copy_text.checked = state.settings.copy_text;
  f.accent.value = state.settings.accent;
  $("address").textContent = state.address ?? "";
  $("phone-address").hidden = !state.address;
  $("settings-error").textContent = "";
  $("settings-dialog").showModal();
};
$("settings-cancel").onclick = () => $("settings-dialog").close();
$("address-copy").onclick = (e) => copy(state.address, e.target);
$("settings-form").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    await api("/api/settings", { json: { folder: f.folder.value.trim(), copy_text: f.copy_text.checked, accent: f.accent.value } });
    $("settings-dialog").close();
    refresh();
  } catch (err) { $("settings-error").textContent = err.message; }
};

/* ---------- Telefon bildirimi ---------- */

let pushChecked = false;
async function setupPush() {
  if (pushChecked || state.local || !("serviceWorker" in navigator)) return;
  pushChecked = true;
  try {
    await navigator.serviceWorker.register("/sw.js");
    // iOS yalnızca ana ekrana eklenmiş uygulamada bildirime izin verir.
    if (!("PushManager" in window)) return;
    if (Notification.permission === "granted") await subscribe();
    else if (Notification.permission === "default") $("push-on").hidden = false;
  } catch (e) { console.warn(e); }
}
async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api("/api/push");
  const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  const old = sub?.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
  if (old && old.join() !== raw.join()) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  await api("/api/push", { json: { endpoint: sub.endpoint } });
}
$("push-on").onclick = async () => {
  try {
    if ((await Notification.requestPermission()) === "granted") await subscribe();
    $("push-on").hidden = true;
  } catch (e) { warn(`Bildirim açılamadı: ${e.message}`); }
};

addEventListener("beforeunload", (e) => { if ([...status.values()].some((s) => s.busy)) e.preventDefault(); });
document.addEventListener("visibilitychange", () => document.hidden || refresh());
setInterval(() => document.hidden || refresh(), 3000);
refresh();
