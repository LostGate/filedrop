"use strict";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
function svg(paths, cls, box = 40) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", `0 0 ${box} ${box}`);
  s.setAttribute("aria-hidden", "true");
  if (cls) s.setAttribute("class", cls);
  for (const [tag, attrs] of paths) {
    const p = document.createElementNS(ns, tag);
    for (const k in attrs) p.setAttribute(k, attrs[k]);
    s.append(p);
  }
  return s;
}
const path = (d) => [["path", { d }]];
const PHONE = path("M14 5h12a3 3 0 0 1 3 3v24a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM18 9h4");
const LAPTOP = path("M10 10h20a2 2 0 0 1 2 2v14H8V12a2 2 0 0 1 2-2zM4 30h32");
const CHECK = path("M11 21l6.5 6.5L30 14");
const TEXT = path("M4 6h12M4 10h12M4 14h7");
const LINK = path("M8.5 11.5l3-3M9.5 6.5l1.6-1.6a3 3 0 0 1 4.2 4.2l-1.6 1.6M10.500 13.500l-1.600 1.600a3 3 0 0 1-4.200-4.200l1.600-1.600");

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
  return `${b.toLocaleString("tr", { maximumFractionDigits: i > 1 ? 1 : 0 })} ${u[i]}`;
};
const when = (s) => {
  const d = new Date(s * 1000);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString("tr", today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });
};
const isLink = (t) => /^https?:\/\/\S+$/i.test((t || "").trim());
const ext = (n) => (n.includes(".") ? n.split(".").pop().slice(0, 4).toUpperCase() : "");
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
  if (!r.ok) throw new Error(j.error || `Hata ${r.status}`);
  return j;
}
const act = (url, method = "POST") => api(url, { method }).catch((e) => notify(e.message));

/* ---------- Yay ---------- */

/** Yarıda yön değiştirebilen yay: hep o anki değerden ve hızdan devam eder. */
function spring(onStep, { response = 0.35, damping = 1 } = {}) {
  let x = 0, v = 0, goal = 0, last = 0, frame = 0;
  const k = (2 * Math.PI / response) ** 2, c = 4 * Math.PI * damping / response;
  const tick = (now) => {
    let dt = Math.min((now - last) / 1000, 0.064);
    last = now;
    for (; dt > 0; dt -= 0.004) {
      const h = Math.min(dt, 0.004);
      v += (k * (goal - x) - c * v) * h;
      x += v * h;
    }
    const rest = Math.abs(goal - x) < 0.001 && Math.abs(v) < 0.01;
    if (rest) { x = goal; v = 0; }
    onStep(x);
    frame = rest ? 0 : requestAnimationFrame(tick);
  };
  return (to) => {
    goal = to;
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
  };
}

/* ---------- Köşe paneli ---------- */

const reveal = spring((x) => {
  const s = $("panel").style;
  s.opacity = Math.min(1, Math.max(0, x * 1.8));
  if (calm.matches) return;
  // Damla gibi köşeden uzar: en ve boy çok az farklı hızda büyür.
  s.transform = `scale(${0.5 + 0.5 * x}, ${0.36 + 0.64 * x})`;
  $("content").style.filter = x > 0.97 ? "none" : `blur(${((1 - x) * 9).toFixed(1)}px)`;
}, { response: 0.4, damping: 0.82 });

/** Kenarda ışığı büken mercek: her piksel, kenara yaklaştıkça içeriden örneklenir. */
function bend() {
  const w = $("panel").offsetWidth, h = $("panel").offsetHeight, k = 2, r = 34, bezel = 30;
  const c = el("canvas", { width: Math.ceil(w / k), height: Math.ceil(h / k) });
  const g = c.getContext("2d"), img = g.createImageData(c.width, c.height);
  for (let j = 0, o = 0; j < c.height; j++) for (let i = 0; i < c.width; i++, o += 4) {
    const x = (i + 0.5) * k - w / 2, y = (j + 0.5) * k - h / 2;
    // Yuvarlatılmış dikdörtgenin kenarına uzaklık ve dışa bakan yön
    const qx = Math.abs(x) - (w / 2 - r), qy = Math.abs(y) - (h / 2 - r);
    const corner = qx > 0 && qy > 0, len = Math.hypot(qx, qy);
    const depth = r - (corner ? len : Math.max(qx, qy));
    let nx = 0, ny = 0;
    if (corner) { nx = (qx / len) * Math.sign(x); ny = (qy / len) * Math.sign(y); }
    else if (qx > qy) nx = Math.sign(x);
    else ny = Math.sign(y);
    const m = Math.max(0, 1 - Math.max(depth, 0) / bezel) ** 2.2;
    img.data[o] = 128 - nx * m * 127;
    img.data[o + 1] = 128 - ny * m * 127;
    img.data[o + 2] = 128;
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const map = $("bend-map");
  map.setAttribute("width", w);
  map.setAttribute("height", h);
  map.setAttribute("href", c.toDataURL());
}

/** Arkası parlaksa cam biraz koyulur; beyaz yazı her duvar kâğıdında okunur. */
async function adapt(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = el("canvas", { width: 12, height: 20 }), g = c.getContext("2d");
  g.drawImage(img, 0, 0, 12, 20);
  const d = g.getImageData(0, 0, 12, 20).data, l = [];
  for (let i = 0; i < d.length; i += 4) l.push((d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) / 255);
  const bright = l.sort((a, b) => a - b)[Math.floor(l.length * 0.85)];
  $("glass").style.setProperty("--dim", Math.min(0.62, Math.max(0.16, bright * 0.66)).toFixed(2));
}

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
window.aktar = {
  open(glass) {
    if (glass) {
      $("glass").style.setProperty("--glass", `url("${glass}")`);
      $("glass").style.setProperty("--glass-h", `${innerHeight}px`);
      adapt(glass).catch(() => {});
    }
    shown = true;
    document.documentElement.classList.add("opening");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => document.documentElement.classList.remove("opening"), 1000);
    reveal(1);
    refresh();
  },
  close() {
    shown = false;
    holds.clear();
    holding = false;
    endDrag();
    document.activeElement?.blur();
    reveal(0);
  },
};
if (PANEL) {
  let resized;
  new ResizeObserver(() => {
    clearTimeout(resized);
    resized = setTimeout(() => {
      bend();
      api("/api/panel", { json: { height: $("panel").offsetHeight } }).catch(() => {});
    }, 60);
  }).observe($("panel"));
  addEventListener("pointermove", (e) => {
    const r = $("panel").getBoundingClientRect(), s = $("glass").style;
    s.setProperty("--lx", `${e.clientX - r.left}px`);
    s.setProperty("--ly", `${e.clientY - r.top}px`);
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (staged || $("text").value) return cancelStage();
    if (!$("settings").hidden) return view("home");
    api("/api/panel", { json: { close: true } }).catch(() => {});
  });
  const typing = () => hold("yazı", document.hasFocus() && !!document.activeElement?.matches("textarea, #folder"));
  for (const e of ["focusin", "focusout"]) addEventListener(e, () => setTimeout(typing));
  for (const e of ["focus", "blur"]) addEventListener(e, () => setTimeout(typing));
}

const FLOW = { duration: 380, easing: "cubic-bezier(.2, .9, .25, 1)" };
/** İçerik değişince panelin boyu zıplamaz, akar. */
function flow(from) {
  const box = $("panel"), to = box.offsetHeight;
  if (PANEL && shown && !calm.matches && Math.abs(from - to) > 1) box.animate([{ height: `${from}px` }, { height: `${to}px` }], FLOW);
}

/** İki görünüm arasında geçer. */
function view(id) {
  const from = $("panel").offsetHeight;
  for (const v of ["home", "settings"]) $(v).hidden = v !== id;
  if (calm.matches) return;
  $(id).animate([{ opacity: 0, transform: `translateX(${id === "home" ? -24 : 24}px)` }, { opacity: 1, transform: "none" }], FLOW);
  flow(from);
}

/* ---------- Gönderme ---------- */

// Bilgisayara doğrudan gider; telefon için bu bilgisayarda bekletilir.
const target = (d, kind) => (d.url ? `${d.url}/api/${kind}` : `/api/outbox/${kind}`);
const unreachable = (d) => (d.url ? `${d.name} yanıt vermiyor. Orada Aktar açık mı?` : "Bağlantı koptu");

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
      reject(new Error(x.status === 502 ? unreachable(d) : msg));
    };
    x.onerror = () => reject(new Error(unreachable(d)));
    x.send(file);
  });
}

function setStatus(id, s) {
  status.set(id, s);
  renderDevices();
  if (!s.busy) setTimeout(() => { if (status.get(id) === s) { status.delete(id); renderDevices(); } }, 2600);
}

async function sendFiles(d, files) {
  files = [...files];
  if (!files.length) return;
  if (status.get(d.id)?.busy) return notify(`${d.name} için süren aktarım bitince tekrar dene`);
  const total = files.reduce((s, f) => s + f.size, 0) || 1;
  let done = 0, sent = 0;
  const errors = new Map(); // ileti -> dosya sayısı
  let lock = null;
  setStatus(d.id, { busy: true, progress: 0, text: "Gönderiliyor" });
  try { lock = await navigator.wakeLock?.request("screen"); } catch {}
  for (const f of files) {
    const show = (n) => {
      const p = Math.min((done + n) / total, 1);
      setStatus(d.id, { busy: true, progress: p, text: `%${Math.round(p * 100)}` });
    };
    try { await upload(d, f, show); sent++; } catch (e) { errors.set(e.message, (errors.get(e.message) ?? 0) + 1); }
    done += f.size;
    show(0);
  }
  lock?.release().catch(() => {});
  setStatus(d.id, errors.size ? { text: sent ? `${sent}/${files.length} gitti` : "Gitmedi" } : { done: true, text: d.url ? "Gönderildi" : "Telefonda bekliyor" });
  if (errors.size) notify([...errors].map(([m, n]) => (files.length > 1 ? `${n} dosya: ${m}` : m)).join("\n"));
  refresh();
}

async function sendText(d, text) {
  try {
    await api(target(d, "text"), { json: { text, to: d.id } });
    setStatus(d.id, { done: true, text: "Gönderildi" });
    if ($("text").value === text) $("text").value = "";
    refresh();
  } catch (e) {
    setStatus(d.id, { text: "Gitmedi" });
    notify(e instanceof TypeError ? unreachable(d) : e.message); // Yazı kutuda kalır.
  }
  hint();
}

function hint() {
  const text = $("text").value.trim();
  const what = staged ? (staged.length > 1 ? `${staged.length} dosya` : staged[0].name) : text ? "Yazı" : null;
  document.body.classList.toggle("staging", !!what);
  $("cancel").hidden = !what;
  $("hint").textContent = what ? `${what.length > 28 ? `${what.slice(0, 27)}…` : what} hazır, cihaz seç`
    : !state ? "" : !state.tailscale ? "Tailscale kapalı"
    : !state.devices.length ? "Tailscale hesabında başka cihaz yok"
    : PANEL ? "Dosyayı bir cihaza bırak" : "Göndermek için cihaza dokun";
}
function stage(files) {
  staged = files;
  hint();
}
function cancelStage() {
  staged = null;
  $("text").value = "";
  hint();
}
$("text").oninput = hint;
$("cancel").onclick = cancelStage;

const device = (id) => state?.devices.find((d) => d.id === id);
const cardOf = (id) => document.querySelector(`.device[data-id="${CSS.escape(id)}"]`);

function choose(d) {
  if (staged) {
    const files = staged;
    stage(null);
    fly(files, d.id);
    return sendFiles(d, files);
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
  fly([...$("picker").files], picking.id);
  sendFiles(picking, $("picker").files);
};
$("picker").oncancel = () => hold("seçici", false);

/* ---------- Sürükle bırak ---------- */

const hasFiles = (e) => e.dataTransfer?.types.includes("Files");
let over = null;

/** Yakındaki cihaz dosyaya doğru uzanır; en yakını hedef olur. */
function attract(x, y) {
  let best = null;
  const cards = [...document.querySelectorAll(".device:not(.off)")].map((c) => {
    // Çekim öncesi yer: ölçüm kendi hareketinden etkilenmez.
    const r = c.getBoundingClientRect();
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + 38);
    const dist = Math.hypot(dx, dy);
    if (!best || dist < best.dist) best = { c, dist };
    return { c, dx, dy, dist };
  });
  for (const { c, dx, dy, dist } of cards) {
    const near = Math.max(0, 1 - dist / 190) * (c === best.c ? 1 : 0.35);
    const pull = near * Math.min(1, 14 / (dist || 1));
    c.style.setProperty("--near", near.toFixed(3));
    c.style.setProperty("--mx", `${(dx * pull).toFixed(1)}px`);
    c.style.setProperty("--my", `${(dy * pull).toFixed(1)}px`);
    c.classList.toggle("over", c === best.c && dist < 130);
  }
  over = best && best.dist < 130 ? best.c.dataset.id : null;
}
function endDrag() {
  over = null;
  document.body.classList.remove("dragging");
  for (const c of document.querySelectorAll(".device")) {
    c.classList.remove("over");
    for (const p of ["--near", "--mx", "--my"]) c.style.removeProperty(p);
  }
}
addEventListener("dragover", (e) => {
  if (!hasFiles(e) || dragOut) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  if (!document.body.classList.contains("dragging")) {
    document.body.classList.add("dragging");
    if (!$("settings").hidden) view("home");
  }
  attract(e.clientX, e.clientY);
  $("hint").textContent = over ? `${device(over).name} cihazına gönder` : "Bir cihazın üstüne bırak";
});
addEventListener("dragleave", (e) => { if (!e.relatedTarget) { endDrag(); hint(); } });
addEventListener("drop", (e) => {
  if (!hasFiles(e) || dragOut) return;
  e.preventDefault();
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.());
  const files = [...e.dataTransfer.files].filter((_, i) => !entries[i]?.isDirectory);
  if (files.length < e.dataTransfer.files.length) notify("Klasör gönderilemiyor. Önce zip yap, sonra bırak.");
  const d = over && device(over);
  endDrag();
  hint();
  if (!files.length) return;
  if (!d) return stage(files);
  fly(files, d.id, { x: e.clientX, y: e.clientY });
  sendFiles(d, files);
});

/** Dosyalar bırakıldığı yerden cihazın içine süzülür. */
function fly(files, id, from) {
  const card = cardOf(id);
  if (!files.length || !card || calm.matches) return;
  const r = card.getBoundingClientRect();
  const to = { x: r.left + r.width / 2, y: r.top + 38 };
  from ??= { x: to.x, y: to.y + 120 };
  const top = files[0];
  const face = el("i", { textContent: ext(top.name) });
  let url = null;
  if (isImage(top.name) && top.size < 20e6) {
    url = URL.createObjectURL(top);
    face.style.backgroundImage = `url("${url}")`;
    face.textContent = "";
  }
  const n = el("div", { className: "fly" }, ...(files.length > 2 ? [el("i")] : []), ...(files.length > 1 ? [el("i")] : []), face);
  document.body.append(n);
  let landed = false;
  const move = spring((t) => {
    const lift = Math.sin(Math.min(t, 1) * Math.PI) * -26; // Hafif bir kavis
    const s = 1 - 0.72 * t;
    n.style.transform = `translate(${from.x + (to.x - from.x) * t - 23}px, ${from.y + (to.y - from.y) * t + lift - 28}px) scale(${s})`;
    n.style.opacity = Math.min(1, (1 - t) * 5);
    if (t > 0.86 && !landed) {
      landed = true;
      card.classList.remove("gulp");
      void card.offsetWidth;
      card.classList.add("gulp");
      setTimeout(() => card.classList.remove("gulp"), 600);
    }
    if (t === 1) { n.remove(); if (url) URL.revokeObjectURL(url); }
  }, { response: 0.42 });
  move(1);
}

addEventListener("paste", (e) => {
  const files = [...e.clipboardData.files];
  if (files.length) { e.preventDefault(); return stage(files); }
  if (e.target.closest?.("textarea, input")) return;
  $("text").value = e.clipboardData.getData("text/plain");
  hint();
});

// Gelen dosyayı panelden masaüstüne ya da bir klasöre taşımak.
let dragOut = false;
function draggable(li, i) {
  li.draggable = true;
  li.ondragstart = (e) => {
    dragOut = true;
    hold("taşıma", true);
    const url = `${location.origin}/api/received/${i.id}/file`;
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("DownloadURL", `application/octet-stream:${i.name}:${url}`);
    const t = li.querySelector(".thumb");
    e.dataTransfer.setDragImage(t, 20, 20);
    setTimeout(() => li.classList.add("lifted"));
  };
  li.ondragend = () => {
    dragOut = false;
    hold("taşıma", false);
    li.classList.remove("lifted");
  };
}

/* ---------- Gelenler ---------- */

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const old = button.textContent;
    button.textContent = "Kopyalandı";
    setTimeout(() => (button.textContent = old), 1500);
  } catch { notify("Kopyalanamadı"); }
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
    notify(e instanceof TypeError ? "Bağlantı koptu, tekrar dene" : e.message);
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
  try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") notify("Kaydetme ekranı açılamadı"); }
}

async function removeItem(i) {
  await act(`${i.base || ""}/api/outbox/${i.id}`, "DELETE");
  ready.delete(i.id);
  refresh();
}

const button = (label, onclick, props = {}) => el("button", { textContent: label, onclick, className: "pill", ...props });

const seen = new Set();
let first = true;
function row(i, meta, buttons) {
  const thumb = el("div", { className: "thumb" });
  if (i.text != null) thumb.append(svg(isLink(i.text) ? LINK : TEXT, "", 20));
  else if (state.local && !i.peerId && isImage(i.name) && i.size < 20e6) {
    const img = el("img", { src: `/api/received/${i.id}/file`, alt: "", loading: "lazy", draggable: false });
    img.onerror = () => thumb.replaceChildren(ext(i.name));
    thumb.append(img);
  } else thumb.append(ext(i.name));
  const li = el("li", { className: `item${i.taken ? " taken" : ""}${!first && !seen.has(i.id) ? " fresh" : ""}` }, thumb,
    el("div", { className: "body" }, el("div", { className: "name", textContent: i.text ?? i.name }), el("div", { className: "meta", textContent: meta })),
    el("div", { className: "buttons" }, ...buttons));
  seen.add(i.id);
  return li;
}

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
  $("inbox-empty").textContent = state?.local ? "Henüz bir şey gelmedi." : "Sana gönderilmiş bir şey yok.";
  draw("inbox", [inbox, [...ready.keys()], [...downloading]], () => inbox.map((i) => {
    const meta = [i.from, when(i.at), i.text == null && size(i.size)].filter(Boolean).join(" · ");
    const open = () => act(`/api/received/${i.id}/open`);
    const b = [];
    if (i.text != null) {
      if (isLink(i.text)) b.push(button("Aç", () => (state.local ? open() : window.open(i.text.trim(), "_blank", "noopener"))));
      b.push(button("Kopyala", (e) => copy(i.text, e.target)));
    } else if (state.local) {
      b.push(button("Göster", open));
    } else if (downloading.has(i.id)) {
      b.push(button(`%${downloading.get(i.id)}`, null, { disabled: true }));
    } else if (ready.has(i.id)) {
      b.push(button("Kaydet", () => shareItem(i), { className: "pill solid" }));
    } else {
      b.push(button("İndir", () => fetchItem(i)));
    }
    if (!state.local) b.push(button("Sil", () => removeItem(i)));
    const li = row(i, meta, b);
    if (state.local && i.text == null) draggable(li, i);
    return li;
  }));
}

function renderDevices() {
  if (!state) return;
  const list = $("devices");
  const ids = state.devices.map((d) => d.id).join();
  if (list.dataset.ids !== ids) {
    list.dataset.ids = ids;
    const circle = (cls) => ["circle", { cx: 44, cy: 44, r: 41, pathLength: 100, class: cls }];
    list.replaceChildren(...state.devices.map((d, n) => {
      const li = el("li", { className: "device" },
        el("button", { className: "pick", onclick: () => choose(device(d.id)) },
          el("span", { className: "disc" }, svg([circle("track"), circle("bar")], "ring", 88), svg(d.phone ? PHONE : LAPTOP, "glyph"), svg(CHECK, "ok")),
          el("strong", { textContent: d.name, title: d.name }), el("span", { className: "meta" })));
      li.dataset.id = d.id;
      li.style.setProperty("--n", n);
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
    li.querySelector(".meta").textContent = s?.text ?? (off ? "Çevrimdışı" : "");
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

function paint(accent) {
  const root = document.documentElement.style;
  root.setProperty("--accent", accent);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  root.setProperty("--on-accent", r * 0.299 + g * 0.587 + b * 0.114 > 175 ? "#1d1d1f" : "#fff");
}

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    state = await api("/api/state");
    paint(state.accent);
    const from = $("panel").offsetHeight;
    for (const id of ["settings-open", "folder-open"]) $(id).hidden = !state.local;
    renderDevices();
    if (!document.body.classList.contains("dragging")) hint();
    if (state.local) {
      inbox = state.received;
      renderInbox();
    } else {
      await collect();
    }
    $("clear").hidden = !state.local || !inbox.length;
    const waiting = state.waiting ?? [];
    $("waiting-section").hidden = !waiting.length;
    draw("waiting", waiting, () => waiting.map((i) =>
      row({ ...i, peerId: i.peer }, `${device(i.peer)?.name ?? "Telefon"} · ${i.taken ? "alındı" : "bekliyor"}`, [button(i.taken ? "Kaldır" : "Geri al", () => removeItem(i))])));
    if (!first) flow(from);
    first = false;
    setupPush();
  } catch (e) {
    $("hint").textContent = e instanceof TypeError ? "Bilgisayara ulaşılamıyor. Tailscale açık mı?" : e.message;
  } finally {
    refreshing = false;
  }
}

$("clear").onclick = () => act("/api/received", "DELETE").then(refresh);
$("folder-open").onclick = () => act("/api/folder/open");

/* ---------- Ayarlar ---------- */

const ACCENTS = { Mavi: "#0a84ff", Mor: "#8e5cf7", Pembe: "#f0427d", Turuncu: "#f5820b", Yeşil: "#22a559", Turkuaz: "#1297ab", Grafit: "#6e6e78" };

function renderSettings() {
  $("folder").value = state.settings.folder;
  $("copy-text").checked = state.settings.copy_text;
  $("address").textContent = state.address ?? "";
  $("address-group").hidden = !state.address;
  $("settings-error").textContent = "";
  $("accents").replaceChildren(...Object.entries(ACCENTS).map(([name, c]) => {
    const b = el("button", { title: name, ariaLabel: name, ariaPressed: String(c === state.settings.accent), onclick: () => save({ accent: c }) });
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
$("settings-open").onclick = () => { if (state?.settings) { renderSettings(); view("settings"); } };
$("settings-close").onclick = () => view("home");
$("folder").onchange = () => save({ folder: $("folder").value.trim() });
$("copy-text").onchange = () => save({ copy_text: $("copy-text").checked });
$("address-copy").onclick = (e) => copy(state.address, e.target);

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
  } catch (e) { notify(`Bildirim açılamadı: ${e.message}`); }
};

document.addEventListener("visibilitychange", () => document.hidden || !shown || refresh());
// Kapalı panel sorgu yapmaz.
setInterval(() => document.hidden || !shown || refresh(), 3000);
refresh();
