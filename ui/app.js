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
  return `${b.toLocaleString("tr", { maximumFractionDigits: i > 1 ? 1 : 0 })} ${u[i]}`;
};
const when = (s) => {
  const d = new Date(s * 1000);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString("tr", today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });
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

// Ada köşede küçük bir hap olarak doğar ve kendi boyuna uzar.
const PILL = { w: 128, h: 36 };
const reveal = spring((x) => {
  const p = $("panel"), s = p.style, k = Math.min(1, Math.max(0, x));
  if (calm.matches) { s.opacity = k; return; }
  s.opacity = Math.min(1, Math.max(0, x * 7));
  s.clipPath = x > 0.995 && x < 1.001 ? "none" : `inset(0 0 ${(1 - x) * (p.offsetHeight - PILL.h)}px ${(1 - x) * (p.offsetWidth - PILL.w)}px round ${18 + 26 * k}px)`;
  s.transform = `scale(${1 + Math.max(0, x - 1) * 0.55})`;
  const c = $("content").style, t = Math.min(1, Math.max(0, (x - 0.35) / 0.5));
  c.opacity = t;
  c.filter = t === 1 ? "none" : `blur(${((1 - t) * 10).toFixed(1)}px)`;
  c.transform = `scale(${0.8 + 0.2 * t})`;
}, { response: 0.42, damping: 0.76 });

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
  open() {
    shown = true;
    reveal(1);
    Waves.idle(orb);
    refresh();
  },
  close() {
    shown = false;
    holds.clear();
    holding = false;
    endDrag();
    Waves.clear();
    document.activeElement?.blur();
    reveal(0);
  },
};
if (PANEL) {
  let resized;
  new ResizeObserver(() => {
    clearTimeout(resized);
    resized = setTimeout(() => api("/api/panel", { json: { height: $("panel").offsetHeight } }).catch(() => {}), 60);
  }).observe($("panel"));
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

const boxOf = () => ({ w: $("panel").offsetWidth, h: $("panel").offsetHeight });
let morph = null;
/** İçerik ya da durum değişince ada zıplamaz, esneyerek yeni boyuna akar. */
function flow(from) {
  if (!PANEL || !shown || calm.matches) return;
  morph?.cancel();
  const to = boxOf();
  if (Math.abs(from.w - to.w) + Math.abs(from.h - to.h) < 2) return;
  const px = (b) => ({ width: `${b.w}px`, height: `${b.h}px` });
  morph = $("panel").animate([px(from), px(to)], { duration: 620, easing: getComputedStyle(document.documentElement).getPropertyValue("--pop") });
}
/** Adanın hali: "" sakin, "drag" büyür, "busy" toparlanır, "done" bir an genişler. */
function mode(m) {
  const p = $("panel");
  if (!PANEL || (p.dataset.mode ?? "") === m) return;
  const from = boxOf();
  p.dataset.mode = m;
  flow(from);
}
const orb = () => { const r = $("orb").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

/** İki görünüm arasında geçer. */
function view(id) {
  const from = boxOf();
  for (const v of ["home", "settings"]) $(v).hidden = v !== id;
  Waves.idle(PANEL && id === "home" ? orb : null);
  if (!calm.matches) $(id).animate([{ opacity: 0, transform: `translateX(${id === "home" ? -24 : 24}px)` }, { opacity: 1, transform: "none" }], { duration: 380, easing: "cubic-bezier(.2, .9, .25, 1)" });
  flow(from);
}

/* ---------- Gönderme ---------- */

// Bilgisayara doğrudan gider; telefon için bu bilgisayarda bekletilir.
const target = (d, kind) => (d.url ? `${d.url}/api/${kind}` : `/api/outbox/${kind}`);
const unreachable = (d) => (d.url ? `${pretty(d.name)} yanıt vermiyor. Orada Aktar açık mı?` : "Bağlantı koptu");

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

/** Adanın halini süren işlere göre belirler. */
function settle() {
  const all = [...status.values()];
  mode(document.body.classList.contains("dragging") ? "drag" : all.some((s) => s.busy) ? "busy" : all.some((s) => s.done) ? "done" : "");
}
function setStatus(id, s) {
  const was = status.get(id);
  status.set(id, s);
  renderDevices();
  const at = () => center(id);
  settle();
  hint();
  if (s.busy) Waves.flow(id, at);
  else {
    Waves.stop(id);
    if (s.done) Waves.finish(at());
    else if (s.failed) shake(id);
  }
  if (!s.busy) setTimeout(() => { if (status.get(id) === s) { status.delete(id); renderDevices(); settle(); hint(); } }, 2600);
}

async function sendFiles(d, files) {
  files = [...files];
  if (!files.length) return;
  if (status.get(d.id)?.busy) return notify(`${pretty(d.name)} için süren aktarım bitince tekrar dene`);
  const total = files.reduce((s, f) => s + f.size, 0) || 1;
  const began = performance.now();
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
  // Küçük dosya anında gider; hareket yine de anlaşılacak kadar görünsün.
  if (!errors.size && !calm.matches) await new Promise((r) => setTimeout(r, Math.max(0, 1300 - (performance.now() - began))));
  setStatus(d.id, errors.size ? { failed: true, text: sent ? `${sent}/${files.length} gitti` : "Gitmedi" } : { done: true, text: d.url ? "Gönderildi" : "Telefonda bekliyor" });
  if (errors.size) notify([...errors].map(([m, n]) => (files.length > 1 ? `${n} dosya: ${m}` : m)).join("\n"));
  refresh();
}

async function sendText(d, text) {
  Waves.splash(center(d.id));
  try {
    await api(target(d, "text"), { json: { text, to: d.id } });
    setStatus(d.id, { done: true, text: "Gönderildi" });
    if ($("text").value === text) $("text").value = "";
    refresh();
  } catch (e) {
    setStatus(d.id, { failed: true, text: "Gitmedi" });
    notify(e instanceof TypeError ? unreachable(d) : e.message); // Yazı kutuda kalır.
  }
  hint();
}

function hint() {
  const text = $("text").value.trim();
  const what = staged ? (staged.length > 1 ? `${staged.length} dosya` : staged[0].name) : text ? "Yazı" : null;
  document.body.classList.toggle("staging", !!what);
  $("cancel").hidden = !what;
  // Adada ortadaki yazı süren işi de anlatır.
  const live = PANEL ? [...status].find(([, s]) => s.busy) ?? [...status].at(-1) : null;
  $("bar").style.setProperty("--p", live?.[1].busy ? live[1].progress : live?.[1].done ? 1 : 0);
  $("mid").classList.toggle("left", !!live && state?.devices[0]?.id === live[0]);
  $("hint").textContent = live ? live[1].text
    : what ? (PANEL ? "Cihaz seç" : `${what.length > 28 ? `${what.slice(0, 27)}…` : what} hazır, cihaz seç`)
    : !state ? "" : !state.tailscale ? "Tailscale kapalı"
    : !state.devices.length ? "Tailscale hesabında başka cihaz yok"
    : PANEL ? "Dosyayı bırak" : "Göndermek için cihaza dokun";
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
/** Cihaz görselinin ortası, ekran konumu. */
function center(id) {
  const r = cardOf(id)?.getBoundingClientRect();
  return r ? { x: r.left + r.width / 2, y: r.top + (PANEL ? 46 : 42) } : { x: innerWidth / 2, y: 120 };
}
function shake(id) {
  if (!calm.matches) cardOf(id)?.querySelector(".disc").animate([0, -9, 8, -6, 4, -2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 460, easing: "ease-out" });
}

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
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + 46);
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
  const aim = best && best.dist < 130 ? best.c.dataset.id : null;
  if (aim && aim !== over) best.c.querySelector(".disc").animate([{ scale: 1 }, { scale: 1.07 }, { scale: 1 }], { duration: 320, easing: "ease-out" });
  over = aim;
  Waves.pull(best ? { ...center(best.c.dataset.id), near: Math.max(0, 1 - best.dist / 240) } : null);
}
function endDrag() {
  over = null;
  Waves.pull(null);
  document.body.classList.remove("dragging");
  for (const c of document.querySelectorAll(".device")) {
    c.classList.remove("over");
    for (const p of ["--near", "--mx", "--my"]) c.style.removeProperty(p);
  }
  settle();
}
addEventListener("dragover", (e) => {
  if (!hasFiles(e) || dragOut) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  if (!document.body.classList.contains("dragging")) {
    document.body.classList.add("dragging");
    if (!$("settings").hidden) view("home");
    settle();
  }
  attract(e.clientX, e.clientY);
  $("hint").textContent = over ? "Şimdi bırak" : "Cihaza yaklaştır";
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
  const to = center(id);
  from ??= { x: to.x, y: to.y + 120 };
  const top = files[0];
  const face = el("i", {}, fileArt(kindOf(top.name)));
  let url = null;
  if (isImage(top.name) && top.size < 20e6) {
    url = URL.createObjectURL(top);
    face.style.backgroundImage = `url("${url}")`;
    face.className = "photo";
    face.replaceChildren();
  }
  const n = el("div", { className: "fly" }, ...(files.length > 2 ? [el("i", {}, fileArt(kindOf(files[2].name)))] : []), ...(files.length > 1 ? [el("i", {}, fileArt(kindOf(files[1].name)))] : []), face);
  document.body.append(n);
  let landed = false;
  const move = spring((t) => {
    const lift = Math.sin(Math.min(t, 1) * Math.PI) * -26; // Hafif bir kavis
    const s = 1 - 0.72 * t;
    n.style.transform = `translate(${from.x + (to.x - from.x) * t - 28}px, ${from.y + (to.y - from.y) * t + lift - 28}px) scale(${s})`;
    n.style.opacity = Math.min(1, (1 - t) * 5);
    if (t > 0.86 && !landed) {
      landed = true;
      Waves.splash(to);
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
    const old = [...button.childNodes];
    button.replaceChildren(button.classList.contains("round") ? sign("done") : "Kopyalandı");
    setTimeout(() => button.replaceChildren(...old), 1500);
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

/** Yalnızca işaretten oluşan düğme; adı ipucu olarak görünür. */
const iconButton = (name, label, onclick) => el("button", { className: "round small", title: label, ariaLabel: label, onclick }, sign(name));
const button = (label, onclick, props = {}) => el("button", { textContent: label, onclick, className: "pill", ...props });

const seen = new Set();
let first = true;
function row(i, meta, buttons) {
  const thumb = el("div", { className: "thumb" });
  if (i.text != null) thumb.append(fileArt(isLink(i.text) ? "link" : "note"));
  else if (state.local && !i.peerId && isImage(i.name) && i.size < 20e6) {
    const img = el("img", { src: `/api/received/${i.id}/file`, alt: "", loading: "lazy", draggable: false });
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

$("folder-open").append(sign("folder"));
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
    const meta = [pretty(i.from), when(i.at), i.text == null && size(i.size)].filter(Boolean).join(" · ");
    const open = () => act(`/api/received/${i.id}/open`);
    const b = [];
    if (i.text != null) {
      if (isLink(i.text)) b.push(iconButton("open", "Aç", () => (state.local ? open() : window.open(i.text.trim(), "_blank", "noopener"))));
      b.push(iconButton("copy", "Kopyala", (e) => copy(i.text, e.currentTarget)));
    } else if (state.local) {
      b.push(iconButton("folder", "Klasörde göster", open));
    } else if (downloading.has(i.id)) {
      b.push(button(`%${downloading.get(i.id)}`, null, { disabled: true }));
    } else if (ready.has(i.id)) {
      b.push(button("Kaydet", () => shareItem(i), { className: "pill solid" }));
    } else {
      b.push(button("İndir", () => fetchItem(i)));
    }
    if (!state.local) b.push(iconButton("trash", "Sil", () => removeItem(i)));
    const li = row(i, meta, b);
    if (state.local && i.text == null) draggable(li, i);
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
    list.replaceChildren(...state.devices.map((d, n) => {
      const li = el("li", { className: "device" },
        el("button", { className: "pick", onclick: () => choose(device(d.id)) },
          el("span", { className: "disc" }, markup(RING, 100, "ring"), el("span", { className: "face" }, deviceArt(d)), el("span", { className: "ok" }, sign("check", 48))),
          el("strong", { textContent: pretty(d.name), title: d.name }), el("span", { className: "meta" })));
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
    const from = boxOf();
    for (const id of ["settings-open", "folder-open", "more"]) $(id).hidden = !state.local;
    renderDevices();
    if (!document.body.classList.contains("dragging")) hint();
    if (state.local) {
      const fresh = first ? null : state.received.find((i) => !seen.has(i.id));
      inbox = state.received;
      renderInbox();
      const from = fresh && state.devices.find((d) => d.name === fresh.from);
      if (from) Waves.arrive(center(from.id));
    } else {
      await collect();
    }
    $("clear").hidden = !state.local || !inbox.length;
    const waiting = state.waiting ?? [];
    $("waiting-section").hidden = !waiting.length;
    $("badge").textContent = waiting.filter((i) => !i.taken).length;
    $("badge").hidden = $("badge").textContent === "0";
    draw("waiting", waiting, () => waiting.map((i) =>
      row({ ...i, peerId: i.peer }, `${pretty(device(i.peer)?.name ?? "telefon")} · ${i.taken ? "alındı" : "bekliyor"}`, [iconButton(i.taken ? "trash" : "undo", i.taken ? "Listeden kaldır" : "Geri al", () => removeItem(i))])));
    if (!first) flow(from);
    first = false;
    setupPush();
  } catch (e) {
    $("hint").textContent = e instanceof TypeError ? "Bilgisayara ulaşılamıyor. Tailscale açık mı?" : e.message;
  } finally {
    refreshing = false;
  }
}

$("more").onclick = () => {
  const from = boxOf();
  const all = $("lists").classList.toggle("all");
  $("more").setAttribute("aria-expanded", all);
  flow(from);
};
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
  renderLooks();
  $("accents").replaceChildren(...Object.entries(ACCENTS).map(([name, c]) => {
    const b = el("button", { title: name, ariaLabel: name, ariaPressed: String(c === state.settings.accent), onclick: () => save({ accent: c }) });
    b.style.setProperty("--c", c);
    return b;
  }));
}
function renderLooks() {
  $("looks").replaceChildren(...Object.entries(LOOKS).map(([k, name]) => el("button", {
    title: name, ariaLabel: name, ariaPressed: String(k === look),
    onclick: () => { setLook(k); renderLooks(); $("devices").dataset.ids = ""; renderDevices(); },
  }, deviceArt({ phone: true, name: "" }, k), deviceArt({ name: "laptop" }, k))));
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
