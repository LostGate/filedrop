"use strict";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
// Bilgisayardaki köşe paneli mi, telefondaki sayfa mı?
const PANEL = location.hostname === "127.0.0.1";
document.documentElement.classList.toggle("panel", PANEL);
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let state = null;
let staged = null; // Hedef cihazı bekleyen dosyalar
let picking = null;
let shown = !PANEL;
const status = new Map(); // cihaz -> {text, progress, busy, done}
const ready = new Map(); // indirilen gönderi -> File
const downloading = new Map(); // gönderi -> yüzde

const size = (b) => {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (b >= 1000 && i < 4) { b /= 1000; i++; }
  return `${b.toLocaleString(navigator.language, { maximumFractionDigits: i > 1 ? 1 : 0 })} ${u[i]}`;
};
const when = (s) => {
  const d = new Date(s * 1000);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(navigator.language, today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });
};
const isLink = (t) => /^https?:\/\/\S+$/i.test((t || "").trim());
const isImage = (n) => /\.(jpe?g|png|gif|webp|avif)$/i.test(n);

let noticeTimer;
function notify(msg, bad = true) {
  $("notice").textContent = msg;
  $("notice").classList.toggle("bad", bad);
  $("notice").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("notice").hidden = true), 7000);
}

async function api(url, opts = {}) {
  if (opts.json) opts = { ...opts, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(opts.json) };
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(t(j.error || "Hata {0}", r.status));
  return j;
}
const act = (url, method = "POST") => api(url, { method }).catch((e) => notify(e.message));

/* ---------- Köşe paneli ---------- */

const holds = new Set();
let holding = false;
/** Bir iş sürerken fare dışarı çıksa da panel kapanmaz. */
function hold(why, on) {
  on ? holds.add(why) : holds.delete(why);
  if (PANEL && holding !== holds.size > 0) {
    holding = holds.size > 0;
    api("/api/panel", { json: { hold: holding } }).catch(() => {});
  }
}

// Uygulama çağırır (panel.rs).
window.filedrop = {
  open() {
    shown = true;
    Island.open();
    refresh();
  },
  close() {
    shown = false;
    holds.clear();
    holding = false;
    endDrag();
    document.activeElement?.blur();
    Island.close();
  },
};
if (PANEL) {
  let resized;
  Island.onheight = (height) => {
    clearTimeout(resized);
    resized = setTimeout(() => api("/api/panel", { json: { height } }).catch(() => {}), 60);
  };
  const watch = new ResizeObserver(() => Island.pose());
  for (const id of ["under", "settings", "add", "setup", "tools", "notice"]) watch.observe($(id));
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (staged || $("text").value) return cancelStage();
    if (chosen) return goBack();
    api("/api/panel", { json: { close: true } }).catch(() => {});
  });
  const typing = () => hold("yazı", document.hasFocus() && !!document.activeElement?.matches("textarea"));
  for (const e of ["focusin", "focusout"]) addEventListener(e, () => setTimeout(typing));
  for (const e of ["focus", "blur"]) addEventListener(e, () => setTimeout(typing));
}

/* Görünümler. Kurulum eksikse ana görünümün yerini eksik adım alır;
   ayarları ve oradan telefon eklemeyi kullanıcı kendisi açar (`chosen`). */
const VIEWS = ["home", "setup", "add", "settings"];
let chosen = false;
let guiding = null; // Hiç cihaz yokken açılan rehber "Bitti" denene kadar kalır.
const STEPS = {
  missing: ["Önce Tailscale gerekli", "Cihazlarını birbirine o bağlar. Kişisel kullanımda ücretsizdir.", "Tailscale'i indir"],
  off: ["Tailscale kapalı", "Açıp giriş yapınca cihazların burada görünür.", "Tailscale'i aç"],
  consent: ["Bir izin kaldı", "Diğer cihazların bağlanabilmesi için Tailscale hesabında bir kez izin ver.", "İzin sayfasını aç"],
};
function view(id) {
  for (const v of VIEWS) $(v).hidden = v !== id;
  if (PANEL) Island.pose();
}
function home() {
  chosen = false;
  if (!PANEL || !state) return view("home");
  const step = STEPS[state.setup];
  if (step) {
    [$("setup-title").textContent, $("setup-text").textContent, $("setup-go").textContent] = step.map((s) => t(s));
    return view("setup");
  }
  guiding ??= !state.devices.length;
  if (!guiding) return view("home");
  renderAdd("Bitti");
  view("add");
}
function goBack() {
  if (!$("add").hidden && chosen) return openSettings();
  if (!chosen) guiding = false;
  home();
}
$("setup-go").onclick = () => {
  $("setup-error").textContent = "";
  api("/api/setup", { method: "POST" }).catch((e) => ($("setup-error").textContent = e.message));
};
function renderAdd(back) {
  if ($("add-close").dataset.label !== back) {
    $("add-close").dataset.label = back;
    $("add-close").replaceChildren(...(back === "Geri" ? [sign("chevron")] : []), t(back));
  }
  $("address").textContent = (state.address ?? "").replace("https://", "");
  if ($("qr").dataset.of !== state.address) { $("qr").dataset.of = state.address; $("qr").src = `/api/qr?${encodeURIComponent(state.address)}`; }
}
$("add-close").onclick = goBack;

/* ---------- Gönderme ---------- */

// Bilgisayara doğrudan gider; telefon için bu bilgisayarda bekletilir.
const target = (d, kind) => (d.url ? `${d.url}/api/${kind}` : `/api/outbox/${kind}`);
const unreachable = (d) => (d.url ? t("{0} yanıt vermiyor. Orada FileDrop açık mı?", pretty(d.name)) : t("Bağlantı koptu"));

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
      let msg = t("Hata {0}", x.status);
      try { msg = t(JSON.parse(x.responseText).error) || msg; } catch {}
      reject(new Error(x.status === 502 ? unreachable(d) : msg));
    };
    x.onerror = () => reject(new Error(unreachable(d)));
    x.send(file);
  });
}

function setStatus(id, s) {
  status.set(id, s);
  renderDevices();
  if (s.failed && !PANEL) shake(id);
  if (!s.busy) setTimeout(() => { if (status.get(id) === s) { status.delete(id); renderDevices(); } }, 2600);
}

const titleOf = (files) => (files.length > 1 ? t("{0} dosya", files.length) : files[0].name);
/** `at` ve `v`: dosyanın bırakıldığı yer ve o andaki hızı. */
async function sendFiles(d, files, at, v) {
  files = [...files];
  if (!files.length) return;
  if (status.get(d.id)?.busy) return notify(t("{0} için süren aktarım bitince tekrar dene", pretty(d.name)));
  const total = files.reduce((s, f) => s + f.size, 0) || 1;
  const title = titleOf(files);
  let done = 0, sent = 0;
  const errors = new Map(); // ileti -> dosya sayısı
  let lock = null;
  setStatus(d.id, { busy: true, progress: 0, text: t("Gönderiliyor") });
  if (PANEL) Island.send(d.id, at === "staged" ? null : portrait(files), title, pretty(d.name), at === "staged" ? null : at, v);
  else fly(files, d.id);
  try { lock = await navigator.wakeLock?.request("screen"); } catch {}
  for (const f of files) {
    const show = (n) => {
      const p = Math.min((done + n) / total, 1);
      const text = percent(Math.round(p * 100));
      setStatus(d.id, { busy: true, progress: p, text });
      if (PANEL) Island.progress(d.id, p, `${pretty(d.name)} · ${text}`);
    };
    try { await upload(d, f, show); sent++; } catch (e) { errors.set(e.message, (errors.get(e.message) ?? 0) + 1); }
    done += f.size;
    show(0);
  }
  lock?.release().catch(() => {});
  const text = errors.size ? (sent ? t("{0}/{1} gitti", sent, files.length) : t("Gitmedi")) : t(d.url ? "Gönderildi" : "Telefonda bekliyor");
  setStatus(d.id, errors.size ? { failed: true, text } : { done: true, text });
  if (PANEL) errors.size ? Island.fail(d.id, title, text) : Island.land(d.id, title, text);
  if (errors.size) notify([...errors].map(([m, n]) => (files.length > 1 ? t("{0} dosya: {1}", n, m) : m)).join("\n"));
  refresh();
}

async function sendText(d, text) {
  const title = text.trim().split("\n")[0];
  if (PANEL) {
    const r = $("text").getBoundingClientRect();
    Island.send(d.id, fileArt(isLink(text) ? "link" : "note"), title, pretty(d.name), { x: r.left + 24, y: r.top + r.height / 2 });
  }
  try {
    await api(target(d, "text"), { json: { text, to: d.id } });
    setStatus(d.id, { done: true, text: t("Gönderildi") });
    if (PANEL) Island.land(d.id, title, t("Gönderildi"));
    if ($("text").value === text) $("text").value = "";
    refresh();
  } catch (e) {
    setStatus(d.id, { failed: true, text: t("Gitmedi") });
    if (PANEL) Island.fail(d.id, title, t("Gitmedi"));
    notify(e instanceof TypeError ? unreachable(d) : e.message); // Yazı kutuda kalır.
  }
  hint();
}

function hint() {
  const text = $("text").value.trim();
  const what = staged ? titleOf(staged) : text ? t("Yazı") : null;
  document.body.classList.toggle("staging", !!what);
  $("cancel").hidden = !what;
  $("hint").textContent = what ? (PANEL ? t("Cihaz seç") : t("{0} hazır, cihaz seç", what.length > 28 ? `${what.slice(0, 27)}…` : what))
    : !state ? "" : !state.tailscale ? t("Tailscale kapalı")
    : !state.devices.length ? t("Tailscale hesabında başka cihaz yok")
    : PANEL ? "" : t("Göndermek için cihaza dokun");
  if (PANEL) Island.pose();
}
function stage(files, at, v) {
  staged = files;
  if (PANEL) Island.stage(files && portrait(files), at, v);
  hint();
}
function cancelStage() {
  $("text").value = "";
  stage(null);
}
$("text").oninput = hint;
$("cancel").onclick = cancelStage;

const device = (id) => state?.devices.find((d) => d.id === id);
const cardOf = (id) => document.querySelector(`.device[data-id="${CSS.escape(id)}"]`);
function shake(id) {
  if (!calm.matches) cardOf(id)?.querySelector(".disc").animate([0, -9, 8, -6, 4, -2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 460, easing: "ease-out" });
}

function choose(d) {
  if (staged) {
    const files = staged;
    staged = null;
    hint();
    return sendFiles(d, files, "staged");
  }
  const text = $("text").value;
  if (text.trim()) return sendText(d, text);
  picking = d;
  $("picker").value = "";
  hold("seçici", true);
  $("picker").click();
}
$("picker").onchange = () => {
  hold("seçici", false);
  if (!picking) return;
  sendFiles(picking, $("picker").files);
};
$("picker").oncancel = () => hold("seçici", false);

/* ---------- Sürükle bırak ---------- */

const hasFiles = (e) => e.dataTransfer?.types.includes("Files");
let over = null;

let trail = null; // Son konum ve hız, piksel/sn

function endDrag() {
  over = trail = null;
  document.body.classList.remove("dragging");
  if (PANEL) Island.leave();
  else for (const c of document.querySelectorAll(".device.over")) c.classList.remove("over");
}
addEventListener("dragover", (e) => {
  if (dragOut) { e.preventDefault(); e.dataTransfer.dropEffect = "none"; return; }
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  if (!document.body.classList.contains("dragging")) {
    document.body.classList.add("dragging");
    home();
  }
  const at = { x: e.clientX, y: e.clientY }, now = performance.now();
  const dt = trail ? (now - trail.now) / 1000 : 0;
  if (!trail || dt > 0.008) {
    const mix = (k) => (dt ? 0.4 * trail.v[k] + 0.6 * (at[k] - trail.at[k]) / dt : 0);
    trail = { at, now, v: { x: mix("x"), y: mix("y") } };
  }
  if (PANEL) over = Island.drag(at);
  else {
    const card = e.target.closest?.(".device:not(.off)");
    over = card?.dataset.id ?? null;
    for (const c of document.querySelectorAll(".device")) c.classList.toggle("over", c === card);
  }
});
addEventListener("dragleave", (e) => { if (!e.relatedTarget) { endDrag(); hint(); } });
addEventListener("drop", (e) => {
  if (!hasFiles(e) || dragOut) return;
  e.preventDefault();
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.());
  const files = [...e.dataTransfer.files].filter((_, i) => !entries[i]?.isDirectory);
  if (files.length < e.dataTransfer.files.length) notify(t("Klasör gönderilemiyor. Önce zip yap, sonra bırak."));
  const d = over && device(over), at = { x: e.clientX, y: e.clientY }, v = trail?.v;
  if (files.length && d) sendFiles(d, files, at, v);
  else if (files.length) stage(files, at, v);
  endDrag();
  hint();
});

/** Dosyanın adadaki görüntüsü: fotoğrafsa kendisi, değilse türü. */
function portrait(files) {
  const top = files[0];
  const box = el("div", { className: files.length > 1 ? "stack" : "" });
  if (isImage(top.name) && top.size < 20e6) {
    const url = URL.createObjectURL(top);
    const img = el("img", { src: url, alt: "" });
    img.onload = img.onerror = (e) => { URL.revokeObjectURL(url); if (e.type === "error") img.replaceWith(fileArt(kindOf(top.name))); };
    box.append(img);
  } else box.append(fileArt(kindOf(top.name)));
  return box;
}

/** Telefonda dosya cihazın içine gider. */
function fly(files, id) {
  const r = cardOf(id)?.getBoundingClientRect();
  if (!r || calm.matches) return;
  const n = el("div", { className: "fly" }, portrait(files));
  document.body.append(n);
  const x = r.left + r.width / 2 - 24, y = r.top + 18;
  n.animate([{ transform: `translate(${x}px, ${y + 96}px)`, opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: `translate(${x}px, ${y}px) scale(.4)`, opacity: 0 }],
    { duration: 420, easing: "cubic-bezier(.77, 0, .175, 1)" }).onfinish = () => n.remove();
}

addEventListener("paste", (e) => {
  const files = [...e.clipboardData.files];
  if (files.length) { e.preventDefault(); return stage(files); }
  if (e.target.closest?.("textarea, input")) return;
  $("text").value = e.clipboardData.getData("text/plain");
  hint();
});

// Gelen dosyayı panelden masaüstüne ya da bir klasöre taşımak. Sayfa yalnızca başlatır;
// dosyayı farenin ucunda Windows taşır (drag.rs), panel de yoldan çekilir.
let dragOut = false;
function draggable(li, i) {
  li.draggable = true;
  li.ondragstart = async (e) => {
    e.preventDefault();
    if (dragOut) return;
    dragOut = true;
    li.classList.add("lifted");
    const r = await act(`/api/received/${i.id}/drag`);
    if (r?.closed) filedrop.close();
    dragOut = false;
    li.classList.remove("lifted");
  };
}

/* ---------- Gelenler ---------- */

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const old = [...button.childNodes];
    button.replaceChildren(button.classList.contains("round") ? sign("done") : t("Kopyalandı"));
    setTimeout(() => button.replaceChildren(...old), 1500);
  } catch { notify(t("Kopyalanamadı")); }
}

const BIG = 300e6; // Üstü belleğe alınmaz, tarayıcının indiricisine bırakılır.

const BOX = "gelenler", LIMIT = 50e6; // sw.js ile aynı. Bu boyuta kadar kendiliğinden iner.
const box = () => ("caches" in window ? caches.open(BOX) : null);
const asFile = (i, blob) => new File([blob], i.name, { type: mime(i.name) });

/** Gelen dosyalar dokunmadan iner; bildirimle önden inmişse hazırdır. */
let loading = false;
async function preload() {
  if (state.local || loading) return;
  loading = true;
  try {
    for (const i of inbox.filter((i) => i.text == null && !ready.has(i.id) && !downloading.has(i.id) && !failed.has(i.id))) {
      const hit = await (await box())?.match(`${i.base}/api/outbox/${i.id}`);
      if (hit) { ready.set(i.id, asFile(i, await hit.blob())); renderInbox(); }
      else if (!i.taken && i.size <= LIMIT) await fetchItem(i, true);
    }
  } finally { loading = false; }
  const id = wanted ?? inbox.find((i) => fresh.has(i.id) && (i.text != null || ready.has(i.id)))?.id;
  const item = inbox.find((i) => i.id === id);
  if (item && (item.text != null || ready.has(id))) { wanted = null; peek(item); }
}
/** Geri alınan ya da süresi dolan dosyanın telefondaki kopyası da silinir. */
async function tidy(base, list) {
  const b = await box();
  for (const r of (await b?.keys()) ?? []) {
    const [from, id] = r.url.split("/api/outbox/");
    if (from === (base || location.origin) && !list.some((i) => i.id === id)) { await b.delete(r); ready.delete(id); }
  }
}

/* Önizleme: gelen şey ekrana kendiliğinden çıkar. */
let wanted = location.hash.slice(1) || null; // Dokunulan bildirimin gönderisi
if (wanted) history.replaceState(null, "", "/");
const fresh = new Set(); // Sayfa açıkken gelenler
const failed = new Set();
let peekEnd = null; // Açık önizlemenin temizliği
const WRITTEN = /\.(txt|md|csv|tsv|json|log|xml|ya?ml|toml|ini|html?|css|jsx?|tsx?|py|rs|c|cpp|h|cs|java|kt|go|php|rb|sql|sh|ps1|bat|lua|luau|srt|vtt)$/i;
const OFFICE = /\.(docx?|xlsx?|pptx?|rtf)$/i, PLAYED = /\.(mp4|m4v|mov|mp3|m4a|aac|wav)$/i;
/** Önizlemek için önce inmesi gerekmeyenler: bilgisayardan doğrudan açılır. */
const direct = (i) => i.text == null && (OFFICE.test(i.name) || PLAYED.test(i.name));
const viewUrl = (i) => `${i.base}/api/outbox/${i.id}/view`;
const cannot = (msg) => el("p", { className: "meta", textContent: msg });

function peek(i) {
  fresh.delete(i.id);
  if ($("peek").open) return;
  const file = ready.get(i.id), box = $("peek-view");
  const kind = i.text != null ? (isLink(i.text) ? "link" : "note") : kindOf(i.name);
  const src = () => {
    if (!file) return viewUrl(i);
    const url = URL.createObjectURL(file);
    peekEnd = () => URL.revokeObjectURL(url);
    return url;
  };
  const art = (msg) => box.replaceChildren(fileArt(kind), ...(msg ? [cannot(msg)] : []));
  const office = i.text == null && OFFICE.test(i.name);
  if (i.text != null) box.replaceChildren(el("p", { className: "words", textContent: i.text }));
  else if (office) art();
  else if (kind === "image" || PLAYED.test(i.name)) {
    const tag = kind === "image" ? "img" : /\.(mp4|m4v|mov)$/i.test(i.name) ? "video" : "audio";
    const n = el(tag, tag === "img" ? { alt: "" } : { controls: true, playsInline: true, preload: "metadata" });
    n.onerror = () => art(t("Bu dosya burada gösterilemedi. Kaydedip açabilirsin."));
    n.src = src();
    box.replaceChildren(n);
  } else if (/\.pdf$/i.test(i.name)) {
    art(t("Açılıyor…"));
    showPdf(box, file).catch((e) => $("peek").open && art(t(e.name === "PasswordException" ? "Bu PDF parolalı. Kaydedip açabilirsin." : "Bu PDF burada gösterilemedi. Kaydedip açabilirsin.")));
  } else if (WRITTEN.test(i.name)) {
    showWritten(box, file).catch(() => art(t("Bu dosya burada gösterilemedi. Kaydedip açabilirsin.")));
  } else art(t("Bu tür burada gösterilemiyor. Kaydedip açabilirsin."));
  $("peek").classList.toggle("tall", /\.pdf$/i.test(i.name));
  $("peek-name").textContent = i.text != null ? "" : i.name;
  $("peek-meta").textContent = [pretty(i.from), i.text == null && size(i.size)].filter(Boolean).join(" · ");
  const keep = () => { if (ready.has(i.id)) return shareItem(i); $("peek").close(); fetchItem(i); };
  $("peek-save").textContent = t(i.text == null && !office ? "Kaydet" : office || isLink(i.text) ? "Aç" : "Kopyala");
  $("peek-save").onclick = (e) => (office ? window.open(viewUrl(i), "_blank") : i.text == null ? keep() : isLink(i.text) ? window.open(i.text.trim(), "_blank", "noopener") : copy(i.text, e.currentTarget));
  $("peek-more").hidden = !office && !isLink(i.text);
  $("peek-more").textContent = t(office ? "Kaydet" : "Kopyala");
  $("peek-more").onclick = (e) => (office ? keep() : copy(i.text, e.currentTarget));
  $("peek").showModal();
}

async function showWritten(box, file) {
  const LONG = 300e3, raw = await file.slice(0, LONG).arrayBuffer();
  let text = new TextDecoder().decode(raw);
  // Eski Türkçe Windows dosyaları UTF-8 değildir. Kesilen son harf sayılmaz.
  if (text.slice(0, -1).includes("\ufffd")) text = new TextDecoder("windows-1254").decode(raw);
  box.replaceChildren(el("pre", { className: "code", textContent: text }));
  if (file.size > LONG) box.append(cannot(t("Yalnızca baş tarafı gösteriliyor.")));
}

/** PDF'in bütün sayfaları. Yalnızca ekrana yakın olanlar çizilir, telefonun belleği dolmaz. */
async function showPdf(box, file) {
  let ended = false, task = null, near = null;
  peekEnd = () => { ended = true; near?.disconnect(); task?.destroy(); };
  const lib = await import("/pdf-4.10.38.mjs");
  lib.GlobalWorkerOptions.workerSrc = "/pdf.worker-4.10.38.mjs";
  const data = await file.arrayBuffer();
  if (ended) return;
  task = lib.getDocument({ data, isEvalSupported: false });
  const doc = await task.promise, one = (await doc.getPage(1)).getViewport({ scale: 1 });
  if (ended) return;
  const sheets = Array.from({ length: doc.numPages }, (_, n) => {
    const c = el("canvas", { className: "sheet", ariaLabel: t("Sayfa {0}", n + 1), role: "img" });
    c.style.aspectRatio = `${one.width} / ${one.height}`;
    return c;
  });
  box.replaceChildren(...sheets);
  const drawing = new Map();
  const paintSheet = async (c) => {
    const job = { stop() {} };
    drawing.set(c, job);
    const page = await doc.getPage(sheets.indexOf(c) + 1);
    if (drawing.get(c) !== job) return;
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (c.clientWidth * Math.min(3, devicePixelRatio)) / base.width });
    c.style.aspectRatio = `${base.width} / ${base.height}`;
    c.width = viewport.width; c.height = viewport.height;
    const r = page.render({ canvasContext: c.getContext("2d"), viewport });
    job.stop = () => r.cancel();
    await r.promise;
  };
  near = new IntersectionObserver((list) => {
    for (const { target: c, isIntersecting } of list) {
      if (isIntersecting && !drawing.has(c)) paintSheet(c).catch(() => {});
      else if (!isIntersecting && drawing.has(c)) { drawing.get(c).stop(); drawing.delete(c); c.width = c.height = 0; }
    }
  }, { root: box, rootMargin: "100% 0px" });
  sheets.forEach((c) => near.observe(c));
}
$("peek-close").onclick = () => $("peek").close();
$("peek").onclick = (e) => { if (e.target === $("peek")) $("peek").close(); };
$("peek").onclose = () => {
  $("peek-view").replaceChildren();
  peekEnd?.();
  peekEnd = null;
};

/** `quiet`: kendiliğinden iniyor; olmazsa düğme kalır, uyarı çıkmaz. */
async function fetchItem(i, quiet = false) {
  const url = `${i.base}/api/outbox/${i.id}`;
  if (!quiet && (i.size > BIG || !navigator.canShare)) { location.href = url; return; }
  downloading.set(i.id, 0);
  renderInbox();
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || t("Hata {0}", r.status));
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
    if (got !== i.size) throw new Error(t("İndirme yarıda kaldı"));
    const file = asFile(i, new Blob(parts));
    ready.set(i.id, file);
    if (i.size <= LIMIT) await (await box())?.put(new URL(url, location.origin).href, new Response(file)).catch(() => {});
  } catch (e) {
    if (quiet) failed.add(i.id);
    else notify(e instanceof TypeError ? t("Bağlantı koptu, tekrar dene") : t(e.message));
  }
  downloading.delete(i.id);
  renderInbox();
  if (!quiet && ready.has(i.id)) peek(i);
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
  try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") notify(t("Kaydetme ekranı açılamadı")); }
}

async function removeItem(i) {
  await act(`${i.base || ""}/api/outbox/${i.id}`, "DELETE");
  ready.delete(i.id);
  refresh();
}

/** Yalnızca işaretten oluşan düğme; adı ipucu olarak görünür. */
const iconButton = (name, label, onclick) => el("button", { className: "round small", title: label, ariaLabel: label, onclick }, sign(name));
const button = (label, onclick, props = {}) => el("button", { textContent: label, onclick, className: "pill", ...props });

const seen = new Set();
const photos = new Map(); // Telefonda inmiş fotoğrafların küçük resim adresi
let first = true;
function row(i, meta, buttons) {
  const thumb = el("div", { className: "thumb" });
  const mine = ready.get(i.id);
  if (i.text != null) thumb.append(fileArt(isLink(i.text) ? "link" : "note"));
  else if (isImage(i.name) && i.size < 20e6 && (mine || (state.local && !i.peerId))) {
    if (mine && !photos.has(i.id)) photos.set(i.id, URL.createObjectURL(mine));
    const img = el("img", { src: photos.get(i.id) ?? `/api/received/${i.id}/file`, alt: "", loading: "lazy", draggable: false });
    img.onerror = () => { thumb.className = "thumb"; thumb.replaceChildren(fileArt(kindOf(i.name))); };
    thumb.classList.add("photo");
    thumb.append(img);
  } else thumb.append(fileArt(kindOf(i.name)));
  const li = el("li", { className: `item${i.taken ? " taken" : ""}${!first && !seen.has(i.id) ? " fresh" : ""}` }, thumb,
    el("div", { className: "body" }, el("div", { className: "name", textContent: i.text ?? i.name }), el("div", { className: "meta", textContent: meta })),
    el("div", { className: "buttons" }, ...buttons));
  seen.add(i.id);
  return li;
}

if (PANEL) {
  $("folder-open").className = "link";
  $("folder-open").textContent = t("Klasörü aç");
  const head = $("folder-open").closest(".head");
  $("lists").firstElementChild.append(el("div", { className: "foot" }, $("folder-open"), $("clear")));
  head.remove();
} else $("folder-open").append(sign("folder"));
let inbox = [];
const drawn = {};
/** Değişmeyen listeyi yeniden çizmez; tıklama, odak ve sürükleme kaybolmaz. */
function draw(id, key, nodes) {
  key = JSON.stringify(key);
  if (drawn[id] === key || dragOut) return;
  drawn[id] = key;
  $(id).replaceChildren(...nodes());
}

function renderInbox() {
  $("inbox-empty").hidden = inbox.length > 0;
  for (const [id, url] of photos) if (!ready.has(id)) { URL.revokeObjectURL(url); photos.delete(id); }
  draw("inbox", [inbox, [...ready.keys()], [...downloading]], () => inbox.map((i) => {
    const meta = [pretty(i.from), i.text == null && size(i.size), when(i.at)].filter(Boolean).join(" · ");
    const open = () => act(`/api/received/${i.id}/open`);
    const b = [];
    if (i.text != null) {
      if (isLink(i.text)) b.push(iconButton("open", t("Aç"), () => (state.local ? open() : window.open(i.text.trim(), "_blank", "noopener"))));
      // Telefonda yer dar: bağlantı açılır, kopyalaması önizlemede.
      if (state.local || !isLink(i.text)) b.push(iconButton("copy", t("Kopyala"), (e) => copy(i.text, e.currentTarget)));
    } else if (state.local) {
      b.push(iconButton("folder", t("Klasörde göster"), open));
    } else if (downloading.has(i.id)) {
      b.push(button(percent(downloading.get(i.id)), null, { disabled: true }));
    } else if (ready.has(i.id)) {
      b.push(button(t("Aç"), () => peek(i), { className: "pill solid" }));
    } else {
      b.push(button(t("Aç"), () => (direct(i) ? peek(i) : fetchItem(i))));
    }
    if (!state.local) b.push(iconButton("trash", t("Sil"), () => removeItem(i)));
    const li = row(i, meta, b);
    if (state.local && i.text == null) draggable(li, i);
    if (!state.local && (i.text != null || ready.has(i.id) || direct(i))) for (const c of [".thumb", ".body"]) li.querySelector(c).onclick = () => peek(i);
    return li;
  }));
}

const RING = `<circle class="track" cx="50" cy="50" r="46.500" pathLength="100"/><circle class="bar" cx="50" cy="50" r="46.500" pathLength="100"/>`;
function renderDevices() {
  if (!state) return;
  const list = $("devices");
  const ids = state.devices.map((d) => d.id).join();
  if (list.dataset.ids !== ids) {
    list.dataset.ids = ids;
    list.replaceChildren(...state.devices.map((d) => {
      const li = el("li", { className: "device" },
        el("button", { className: "pick", onclick: () => choose(device(d.id)) },
          el("span", { className: "disc" }, markup(RING, 100, "ring"), el("span", { className: "face" }, deviceArt(d)), el("span", { className: "ok" }, sign("check", 48))),
          el("strong", { textContent: pretty(d.name), title: d.name }), el("span", { className: "meta" })));
      li.dataset.id = d.id;
      return li;
    }));
  }
  state.devices.forEach((d, n) => {
    const li = list.children[n];
    const s = status.get(d.id);
    const off = !d.online && !d.phone;
    li.classList.toggle("off", off);
    li.classList.toggle("busy", !!s?.busy);
    li.classList.toggle("done", !!s?.done);
    li.style.setProperty("--p", s?.progress ?? 0);
    li.querySelector("button").disabled = off;
    li.querySelector(".meta").textContent = (PANEL ? null : s?.text) ?? (off ? t("Çevrimdışı") : "");
  });
  if (PANEL) Island.devices(state.devices, cardOf);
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
    let list;
    try {
      list = await api(`${base}/api/outbox`, { signal: AbortSignal.timeout(6000) });
      boxes.set(base, list.map((i) => ({ ...i, base: base || location.origin })));
    } catch {
      boxes.delete(base);
    } finally {
      asking.delete(base);
    }
    inbox = [...boxes.values()].flat().sort((a, b) => b.at - a.at);
    if (list) for (const i of list) if (!first && !seen.has(i.id)) fresh.add(i.id);
    renderInbox();
    if (list) tidy(base, list).then(preload).catch(console.warn);
  };
  bases.slice(1).forEach(ask);
  await ask("");
}

function paint(accent) {
  const root = document.documentElement.style;
  root.setProperty("--accent", accent);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  if (PANEL) Water.tint([r, g, b]);
  root.setProperty("--on-accent", r * 0.299 + g * 0.587 + b * 0.114 > 175 ? "#1d1d1f" : "#fff");
}

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    state = await api("/api/state");
    paint(state.accent);
    for (const id of ["settings-open", "folder-open", "more"]) $(id).hidden = !state.local;
    $("update-dot").hidden = !state.newer;
    renderDevices();
    if (!chosen && !document.body.classList.contains("dragging")) home();
    if (!document.body.classList.contains("dragging")) hint();
    if (state.local) {
      const fresh = first ? null : state.received.find((i) => !seen.has(i.id));
      inbox = state.received;
      renderInbox();
      const from = fresh && state.devices.find((d) => d.name === fresh.from);
      if (from && PANEL) Island.arrive(from.id);
    } else {
      await collect();
    }
    $("clear").hidden = !state.local || !inbox.length;
    const waiting = state.waiting ?? [];
    $("waiting-section").hidden = !waiting.length;
    $("badge").textContent = waiting.filter((i) => !i.taken).length;
    $("badge").hidden = $("badge").textContent === "0";
    draw("waiting", waiting, () => waiting.map((i) =>
      row({ ...i, peerId: i.peer }, `${pretty(device(i.peer)?.name ?? t("telefon"))} · ${t(i.taken ? "alındı" : "bekliyor")}`, [iconButton(i.taken ? "trash" : "undo", t(i.taken ? "Listeden kaldır" : "Geri al"), () => removeItem(i))])));
    if (PANEL) Island.pose();
    first = false;
    setupPush();
  } catch (e) {
    $("hint").textContent = e instanceof TypeError ? t("Bilgisayara ulaşılamıyor. Tailscale açık mı?") : e.message;
  } finally {
    refreshing = false;
  }
}

$("more").onclick = () => {
  const all = $("lists").classList.toggle("all");
  if (!all) $("lists").scrollTop = 0;
  $("more").setAttribute("aria-expanded", all);
  Island.pose();
};
$("clear").onclick = () => act("/api/received", "DELETE").then(refresh);
$("folder-open").onclick = () => act("/api/folder/open");

/* ---------- Ayarlar ---------- */

const ACCENTS = { Mavi: "#0a84ff", Mor: "#8e5cf7", Pembe: "#f0427d", Turuncu: "#f5820b", Yeşil: "#22a559", Turkuaz: "#1297ab", Grafit: "#6e6e78" };

function renderSettings() {
  $("folder").textContent = $("folder").title = state.settings.folder;
  $("copy-text").checked = state.settings.copy_text;
  $("autostart").checked = state.autostart;
  $("add-open").disabled = !state.address;
  $("update").hidden = !state.newer;
  $("update-meta").textContent = `FileDrop ${state.newer}`;
  $("version").textContent = `FileDrop ${state.version}`;
  $("settings-error").textContent = "";
  $("accents").replaceChildren(...Object.entries(ACCENTS).map(([name, c]) => {
    const b = el("button", { title: t(name), ariaLabel: t(name), ariaPressed: String(c === state.settings.accent), onclick: () => save({ accent: c }) });
    b.style.setProperty("--c", c);
    return b;
  }));
}
/** Her değişiklik anında kaydedilir. */
async function save(change) {
  const next = { ...state.settings, ...change };
  try {
    await api("/api/settings", { json: next });
    state.settings = next;
    paint(next.accent);
    renderSettings();
  } catch (e) { $("settings-error").textContent = e.message; }
}
function openSettings() {
  if (!state?.settings) return;
  chosen = true;
  renderSettings();
  view("settings");
}
$("settings-open").onclick = openSettings;
$("settings-close").onclick = goBack;
$("add-open").onclick = () => { renderAdd("Geri"); view("add"); };
$("folder-pick").onclick = async () => {
  $("folder-pick").disabled = true;
  hold("klasör", true); // Seçici açıkken panel yerinde kalır.
  try {
    const { folder } = await api("/api/folder/pick", { method: "POST" });
    if (folder) await save({ folder });
  } catch (e) { $("settings-error").textContent = e.message; }
  $("folder-pick").disabled = false;
  hold("klasör", false);
};
$("update-go").onclick = async () => {
  const b = $("update-go");
  b.disabled = true;
  b.textContent = t("İndiriliyor");
  $("settings-error").textContent = "";
  hold("güncelleme", true);
  // Kurulunca uygulama kapanıp yeniden açılır; yanıt gelmemesi hata değildir.
  try { await api("/api/update", { method: "POST" }); }
  catch (e) { if (!(e instanceof TypeError)) $("settings-error").textContent = e.message; }
  hold("güncelleme", false);
  b.disabled = false;
  b.textContent = t("Güncelle");
};
$("autostart").onchange = async () => {
  const on = $("autostart").checked;
  try { await api("/api/autostart", { json: { on } }); state.autostart = on; $("settings-error").textContent = ""; }
  catch (e) { $("autostart").checked = !on; $("settings-error").textContent = e.message; }
};
$("copy-text").onchange = () => save({ copy_text: $("copy-text").checked });
$("address-copy").onclick = (e) => copy(state.address, e.target);

/* ---------- Telefon: ana ekrana ekleme ve bildirim ---------- */

$("inbox-empty").append(...(PANEL ? [t("Dosyayı bir cihazın üstüne bırak ya da cihaza tıkla.")]
  : [el("b", { textContent: t("Henüz bir şey gelmedi") }), el("p", { className: "meta", textContent: t("Bilgisayardan gönderdiklerin burada açılır.") })]));

// iPad kendini Mac diye tanıtır.
const APPLE = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
$("install").hidden = PANEL || !APPLE || !!navigator.standalone || !!localStorage.getItem("install-closed");
$("install-close").onclick = () => { localStorage.setItem("install-closed", "1"); $("install").hidden = true; };

let pushChecked = false;
async function setupPush() {
  if (pushChecked || state.local || !("serviceWorker" in navigator)) return;
  pushChecked = true;
  try {
    await navigator.serviceWorker.register("/sw.js");
    navigator.serviceWorker.onmessage = (e) => { wanted = e.data.show ?? wanted; refresh(); };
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
  } catch (e) { notify(t("Bildirim açılamadı: {0}", e.message)); }
};

document.addEventListener("visibilitychange", () => document.hidden || !shown || refresh());
// Kapalı panel sorgu yapmaz.
setInterval(() => document.hidden || !shown || refresh(), 3000);
refresh();
