"use strict";
/* Bilgisayardaki ada: bütün hareketi buradan çıkar.
   Üç kural: her şey aynı yay sistemiyle ve aynı saatle hareket eder; hareketi
   her zaman bir olay başlatır (fare, bırakma, gelen bayt), boşta dönen süs yoktur;
   yarıda kesilen hareket o anki yerinden ve hızından sürer. */

const still = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- Yay ---------- */

const live = new Set();
let clock = 0, painter = () => {};
class Spring {
  constructor(x, response = 0.36, damping = 0.86) { Object.assign(this, { x, goal: x, v: 0, response, damping }); }
  to(goal, response = this.response, damping = this.damping) {
    Object.assign(this, { goal, response, damping });
    if (still.matches) { this.x = goal; this.v = 0; }
    live.add(this);
    wake();
  }
  set(x, v = 0) { this.x = this.goal = x; this.v = v; if (v) live.add(this); wake(); }
  /** Yerinde bir itme; aynı noktaya geri döner. */
  kick(v) { if (!still.matches) { this.v += v; live.add(this); wake(); } }
  step(h) {
    const w = 2 * Math.PI / this.response;
    this.v += (w * w * (this.goal - this.x) - 2 * this.damping * w * this.v) * h;
    this.x += this.v * h;
  }
  get rest() { return Math.abs(this.goal - this.x) < 0.002 && Math.abs(this.v) < 0.02; }
}
let last = 0;
function wake() { if (!clock) { last = performance.now(); clock = requestAnimationFrame(tick); } }
function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const n = Math.ceil(dt / 0.004);
  for (const s of live) {
    for (let i = 0; i < n; i++) s.step(dt / n);
    if (s.rest) { s.x = s.goal; s.v = 0; live.delete(s); }
  }
  const wet = Water.step(dt);
  painter();
  clock = live.size || wet ? requestAnimationFrame(tick) : 0;
}

/* ---------- Su ---------- */

/** Adanın yüzeyi: gerçek bir dalga denklemi. Dosya geçtikçe iz bırakır, bırakılınca
 *  halka yayılır. Ada suya açılan bir penceredir; dalga kenarda yansımaz, geçip gider. */
const Water = (() => {
  const CELL = 2, W = 228, H = 112, HZ = 360, SPEED = 0.36, DRAG = 3.2, SHORE = 14;
  const canvas = document.getElementById("water"), g = canvas.getContext("2d");
  canvas.width = W; canvas.height = H;
  const image = g.createImageData(W, H), px = image.data;
  let a = new Float32Array(W * H), b = new Float32Array(W * H);
  let owed = 0, awake = false;
  // Kıyıya yaklaştıkça artan sönüm dalgayı geri göndermez.
  const keep = Float32Array.from({ length: W * H }, (_, k) => {
    const i = k % W, j = (k / W) | 0, edge = Math.max(0, 1 - Math.min(i, j, W - 1 - i, H - 1 - j) / SHORE);
    return Math.exp(-(DRAG + 70 * edge * edge) / HZ);
  });

  return {
    tint([r, gr, bl]) {
      [r, gr, bl].map((c) => Math.round(c * 0.3 + 255 * 0.7)).forEach((c, n) => { for (let o = n; o < px.length; o += 4) px[o] = c; });
    },
    /** (x, y) noktasında yüzeye basar. Çevresi aynı ölçüde kabarır, su eksilmez. */
    press(x, y, r, force) {
      if (still.matches) return;
      const cx = x / CELL, cy = y / CELL, R = (r / CELL) ** 2, reach = Math.ceil(r / CELL * 2.6);
      for (let j = Math.max(1, Math.floor(cy - reach)); j <= Math.min(H - 2, cy + reach); j++)
        for (let i = Math.max(1, Math.floor(cx - reach)); i <= Math.min(W - 2, cx + reach); i++) {
          const q = ((i - cx) ** 2 + (j - cy) ** 2) / R, d = force * (1 - q) * Math.exp(-q);
          a[j * W + i] -= d; b[j * W + i] -= d;
        }
      awake = true;
      wake();
    },
    step(dt) {
      if (!awake) return false;
      for (owed += dt * HZ; owed >= 1; owed--) {
        for (let j = 1; j < H - 1; j++) for (let k = j * W + 1, end = k + W - 2; k < end; k++) {
          const c = a[k];
          b[k] = c + (c - b[k]) * keep[k] + SPEED * (a[k - 1] + a[k + 1] + a[k - W] + a[k + W] - 4 * c);
        }
        [a, b] = [b, a];
      }
      // Işık sol üstten gelir; ona dönen yamaç parlar.
      let peak = 0;
      for (let j = 1; j < H - 1; j++) for (let k = j * W + 1, end = k + W - 2; k < end; k++) {
        const slope = (a[k + 1] - a[k - 1]) * 0.55 + (a[k + W] - a[k - W]) * 0.83, m = Math.abs(slope);
        if (m > peak) peak = m;
        px[k * 4 + 3] = 225 * (1 - Math.exp(-(slope > 0 ? m : m * 0.25) * 2.6));
      }
      if (peak < 0.006) { a.fill(0); b.fill(0); awake = false; g.clearRect(0, 0, W, H); }
      else g.putImageData(image, 0, 0);
      return awake;
    },
  };
})();

/* ---------- Ada ---------- */

const Island = (() => {
  const $ = (id) => document.getElementById(id);
  const BOX = 456; // Kutunun sabit genişliği; görünen kısmı kırpma belirler.
  const PILL = { w: 120, h: 34 };
  const EYE = 60, DRAG_EYE = 76; // Cihaz çizimlerinin orta çizgisi
  const panel = $("panel"), content = $("content"), label = $("label"), fileBox = $("file");

  const w = new Spring(PILL.w, 0.4, 0.8), h = new Spring(PILL.h, 0.44, 0.84), drop = new Spring(-60, 0.36, 0.82);
  const file = { x: new Spring(0), y: new Spring(EYE), s: new Spring(1), o: new Spring(0, 0.2, 1) };
  const actors = new Map(); // cihaz -> {li, x, y, s, o, lit, fill, base}
  let shown = false, scene = "idle", job = null, pointer = null, aim = null, landing = null, sentHeight = 0;

  const centre = () => BOX - w.x / 2;
  const origin = () => ({ x: panel.offsetLeft + centre(), y: panel.offsetTop });
  const onStage = (p) => { const o = origin(); return { x: p.x - o.x, y: p.y - o.y }; };

  painter = () => {
    const W = Math.max(PILL.w * 0.8, w.x), H = Math.max(PILL.h * 0.8, h.x);
    panel.style.clipPath = `inset(0 0 calc(100% - ${H.toFixed(2)}px) ${(BOX - W).toFixed(2)}px round ${Math.min(42, H / 2).toFixed(2)}px)`;
    panel.style.transform = `translateY(${drop.x.toFixed(2)}px)`;
    content.style.transform = `translateX(${(BOX / 2 - W / 2).toFixed(2)}px)`;
    for (const d of actors.values()) {
      d.li.style.transform = `translate(${d.x.x.toFixed(2)}px, ${d.y.x.toFixed(2)}px) scale(${d.s.x.toFixed(4)})`;
      d.li.style.opacity = d.o.x.toFixed(3);
      d.lit.style.opacity = d.light.x.toFixed(3);
      d.level.style.transform = `scaleY(${Math.min(1, Math.max(0, d.fill.x)).toFixed(4)})`;
    }
    let seen = file.o.x;
    if (landing) {
      // Dosya ekrana yaklaştıkça içine girer; değdiği an su ve cihaz yanıt verir.
      const t = landing.actor, gap = Math.hypot(file.x.x - t.x.x, file.y.x - t.y.x);
      seen *= Math.min(1, gap / 34);
      if (gap < 9 && !landing.hit) { landing.hit = true; landing.touch(); }
    }
    fileBox.style.transform = `translate(${file.x.x.toFixed(2)}px, ${file.y.x.toFixed(2)}px) scale(${file.s.x.toFixed(4)})`;
    fileBox.style.opacity = Math.max(0, seen).toFixed(3);
    if (job?.wait && actors.get(job.id)?.fill.x > 0.97) { job.wait(); job.wait = null; }
  };

  const outer = (id) => { const e = $(id); return e.hidden ? 0 : e.offsetHeight; };
  /** Sahnenin hedefini hesaplar; yaylar oraya kendileri gider. */
  function pose() {
    const now = !shown ? "shut" : pointer ? "drag" : job ? "send" : $("home").hidden ? "settings" : document.body.classList.contains("staging") ? "pick" : "idle";
    const changed = now !== scene;
    scene = now;
    panel.dataset.scene = now;
    const list = [...actors.values()], n = list.length;

    if (now === "shut") {
      w.to(PILL.w, 0.26, 1); h.to(PILL.h, 0.26, 1); drop.to(-60, 0.32, 1);
      return;
    }
    const first = document.querySelector("#inbox .item");
    const all = $("lists").classList.contains("all");
    const size = {
      idle: [400, 134 + outer("notice") + outer("tools") + (all ? outer("lists") : first ? first.offsetHeight + 4 : outer("inbox-empty") + 4) + 14],
      drag: [440, 176],
      send: [336, 84],
      settings: [400, outer("settings") + outer("add") + outer("setup")], // Yalnızca biri açıktır
    }[now === "pick" ? "idle" : now];
    drop.to(0, 0.36, 0.82);
    w.to(size[0], 0.4, 0.8);
    h.to(size[1], 0.44, 0.84);
    if (sentHeight !== size[1]) { sentHeight = size[1]; Island.onheight(size[1]); }

    const gap = now === "drag" ? Math.min(224, 400 / n) : now === "pick" && n <= 2 ? 226 : Math.min(132, 372 / n);
    list.forEach((d, i) => {
      const x = n === 1 && now === "pick" ? 84 : (i - (n - 1) / 2) * gap;
      const off = d.li.classList.contains("off");
      let to = { x, y: EYE, s: 1, o: off ? 0.45 : 1, light: off ? 0 : 1 };
      if (now === "drag") {
        const near = off ? 0 : d.near ?? 0, dx = pointer.x - x, dy = pointer.y - DRAG_EYE, far = Math.hypot(dx, dy) || 1;
        to = { x: x + (dx / far) * near * Math.min(9, far * 0.12), y: DRAG_EYE + (dy / far) * near * Math.min(9, far * 0.12), s: 1.1 + near * 0.2, o: off ? 0.25 : aim && aim !== d ? 0.5 : 1, light: off ? 0 : aim === d ? 1 : 0.45 };
      } else if (now === "send") {
        to = d.id === job.id ? { x: 126, y: 42, s: 0.76, o: 1, light: job.failed ? 0 : 0.2 } : { x: x * 0.8, y: 42, s: 0.7, o: 0, light: 0.3 };
      }
      const [r, z] = now === "drag" ? [0.24, 0.9] : [0.38, 0.84];
      d.x.to(to.x, r, z); d.y.to(to.y, r, z); d.s.to(to.s, r, z);
      d.o.to(to.o, 0.22, 1); d.light.to(to.light, 0.3, 1);
      if (now !== "send" || d.id !== job.id) d.fill.to(0, 0.3, 1);
      d.li.classList.toggle("aim", aim === d);
    });

    if (now === "pick" && fileBox.dataset.staged && n <= 2) { file.x.to(n === 1 ? -60 : 0); file.y.to(EYE - 8); file.s.to(1); file.o.to(1); }
    else if (now === "send") { if (!landing) { file.x.to(-126, 0.4, 0.84); file.y.to(42, 0.4, 0.84); file.s.to(0.92); file.o.to(1); } }
    else if (changed || !fileBox.dataset.staged) file.o.to(0);
  }

  const words = (title, sub) => {
    const [t, s] = label.children;
    t.textContent = title;
    if (s.textContent !== sub) s.textContent = sub;
  };
  function face(node, at, v = { x: 0, y: 0 }) {
    fileBox.replaceChildren(node);
    landing = null;
    if (at) {
      const p = onStage(at);
      file.x.set(p.x, v.x); file.y.set(p.y, v.y); file.s.set(1.15); file.o.set(1);
    } else if (file.o.x < 0.05) { file.x.set(0); file.y.set(EYE); file.s.set(0.9); file.o.set(0); }
  }
  const splash = (d, force, r = 13) => Water.press(centre() + d.x.x, d.y.x, r, force);

  return {
    onheight() {},
    pose,
    open() { shown = true; pose(); },
    close() { shown = false; pointer = aim = null; pose(); },
    devices(list, art) {
      for (const [id, d] of actors) if (!list.some((x) => x.id === id)) actors.delete(id);
      for (const x of list) {
        const li = art(x.id), old = actors.get(x.id);
        if (old?.li === li) continue;
        const spring = (v) => new Spring(v);
        const d = old ?? { id: x.id, x: spring(0), y: spring(EYE), s: spring(0.9), o: spring(0), light: spring(0), fill: spring(0) };
        Object.assign(d, { li, lit: li.querySelector(".lit"), level: li.querySelector(".level") });
        actors.set(x.id, d);
      }
      pose();
    },
    /** Dosya adanın üstünde: en yakın cihaz hedeftir. Hedefin kimliğini döndürür. */
    drag(at, v) {
      const p = onStage(at), n = actors.size, gap = Math.min(224, 400 / n);
      const moved = pointer ? Math.hypot(p.x - pointer.x, p.y - pointer.y) : 0;
      pointer = p;
      let best = null, i = 0;
      for (const d of actors.values()) {
        const far = Math.hypot(p.x - (i++ - (n - 1) / 2) * gap, p.y - DRAG_EYE);
        d.near = Math.max(0, 1 - far / 170);
        if (!d.li.classList.contains("off") && far < 150 && (!best || far < best.far)) best = { d, far };
      }
      const was = aim;
      aim = best?.d ?? null;
      if (moved > 1) Water.press(centre() + p.x, p.y, 17, Math.min(1.1, 0.15 + moved * 0.035));
      pose();
      if (aim && aim !== was) splash(aim, 4, 13);
      return aim?.id ?? null;
    },
    leave() { if (!pointer) return; pointer = aim = null; pose(); },
    /** Hedefi seçilmemiş dosya ortada bekler. */
    stage(node, at, v) { if (node) { fileBox.dataset.staged = "1"; face(node, at, v); } else delete fileBox.dataset.staged; pose(); },
    send(id, node, title, sub, at, v) {
      if (node) face(node, at, v);
      delete fileBox.dataset.staged;
      actors.get(id)?.fill.set(0);
      actors.get(id)?.li.classList.remove("got");
      job = { id };
      panel.classList.remove("landed");
      words(title, sub);
      label.classList.remove("bad");
      pose();
    },
    progress(id, p, sub) {
      if (job?.id !== id) return;
      const d = actors.get(id);
      d?.fill.to(p, 0.4, 1);
      label.lastElementChild.textContent = sub;
    },
    /** Dolum bitince dosya cihazın içine girer. */
    async land(id, title, sub) {
      const mine = job, d = actors.get(id);
      if (mine?.id !== id || !d) return;
      d.fill.to(1, 0.4, 1);
      if (!still.matches) await new Promise((r) => { mine.wait = r; wake(); setTimeout(r, 900); });
      if (job !== mine) return;
      const touch = () => {
        splash(d, 11, 13);
        d.s.kick(-2.6);
        d.li.classList.add("got");
        panel.classList.add("landed");
        words(title, sub);
      };
      if (still.matches) { file.o.to(0); touch(); }
      else {
        landing = { actor: d, touch };
        file.x.to(d.x.goal, 0.34, 1); file.y.to(d.y.goal, 0.34, 1); file.s.to(0.4, 0.34, 1);
      }
      setTimeout(() => this.finish(mine, d), 1900);
    },
    fail(id, title, sub) {
      const mine = job, d = actors.get(id);
      if (mine?.id !== id || !d) return;
      mine.failed = true;
      d.fill.to(0, 0.3, 1);
      words(title, sub);
      label.classList.add("bad");
      pose();
      d.x.to(d.x.goal, 0.16, 0.22); d.x.kick(420);
      setTimeout(() => this.finish(mine, d), 2600);
    },
    finish(mine, d) {
      if (job !== mine) return;
      job = null;
      file.o.set(0);
      landing = null;
      d.li.classList.remove("got");
      pose();
    },
    arrive(id) { const d = actors.get(id); if (d && scene === "idle") { splash(d, 7); d.s.kick(1.2); } },
  };
})();
