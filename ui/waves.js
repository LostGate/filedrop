"use strict";
/* Dalgalar. Beş durum, beş ayrı hareket:
   çekim    sürüklerken halkalar hedefe doğru toplanır
   sıçrama  bırakınca su yüzeyi gibi dışa yayılır
   akış     gönderirken cihazdan düzenli yayılır, ışık tanecikleri içeri akar
   bitiş    tek geniş halka ve küçük parıltılar
   geliş    bir şey geldiğinde yumuşak iki halka */
const Waves = (() => {
  const canvas = document.getElementById("waves"), g = canvas.getContext("2d");
  const quiet = matchMedia("(prefers-reduced-motion: reduce)");
  let rings = [], dots = [], frame = 0, last = 0;
  let pull = null; // {x, y, near}
  const flows = new Map(); // cihaz -> {at(): {x, y}, next, dot}
  const glass = document.documentElement.classList;

  const color = () => (glass.contains("panel") ? "120 196 255" : getComputedStyle(canvas).getPropertyValue("--wave").trim());
  const local = (p) => { const r = canvas.getBoundingClientRect(), k = r.width / canvas.offsetWidth || 1; return { x: (p.x - r.left) / k, y: (p.y - r.top) / k }; };

  function wake() {
    if (quiet.matches || frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  /** from→to yarıçap, life sn, power 0..1, width px */
  const ring = (p, o) => { rings.push({ ...local(p), t: 0, delay: 0, ...o }); wake(); };

  function spark(p, n, inward) {
    const c = local(p);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      dots.push({ ...c, a, t: 0, life: 0.55 + Math.random() * 0.5, from: inward ? 90 + Math.random() * 50 : 40, to: inward ? 42 : 70 + Math.random() * 60, size: 1 + Math.random() * 1.6, spin: (Math.random() - 0.5) * (inward ? 1.6 : 0.4) });
    }
    wake();
  }

  let pullClock = 0, idle = null, idleClock = 0;
  function tick(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const w = canvas.offsetWidth, h = canvas.offsetHeight, k = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    const rgb = color();

    if (pull) {
      pullClock -= dt * (1 + pull.near * 1.6);
      if (pullClock <= 0) { pullClock = 0.42; ring(pull, { from: 300, to: 46, life: 1.5, power: 0.45 + pull.near * 0.5, width: 15, inward: true }); }
    }
    if (idle && !pull && !flows.size) {
      idleClock -= dt;
      if (idleClock <= 0) { idleClock = 1.15; ring(idle(), { from: 14, to: 270, life: 4.2, power: 0.42, width: 9 }); }
    }
    for (const f of flows.values()) {
      f.next -= dt; f.dot -= dt;
      if (f.next <= 0) { f.next = 0.5; ring(f.at(), { from: 40, to: 250, life: 1.7, power: 0.62, width: 13 }); }
      if (f.dot <= 0) { f.dot = 0.07; spark(f.at(), 1, true); }
    }

    rings = rings.filter((r) => {
      if (r.delay > 0) { r.delay -= dt; return true; }
      r.t += dt / r.life;
      if (r.t >= 1) return false;
      const e = r.inward ? r.t * r.t * (3 - 2 * r.t) : 1 - (1 - r.t) ** 2.6;
      const radius = r.from + (r.to - r.from) * e;
      const alpha = r.power * (r.inward ? Math.sin(r.t * Math.PI) : Math.min(1, r.t * 9) * (1 - r.t) ** 1.5);
      // Su halkası: parlak sırt, içeride yumuşak ışık, dışta ince gölge
      const half = r.width, inner = Math.max(0, radius - half), outer = radius + half;
      const grad = g.createRadialGradient(r.x, r.y, inner, r.x, r.y, outer);
      grad.addColorStop(0, `rgb(${rgb} / 0)`);
      grad.addColorStop(0.42, `rgb(${rgb} / ${alpha * 0.3})`);
      grad.addColorStop(0.52, `rgb(${rgb} / ${alpha})`);
      grad.addColorStop(0.62, `rgb(${rgb} / ${alpha * 0.16})`);
      grad.addColorStop(0.72, `rgb(0 20 50 / ${alpha * 0.16})`);
      grad.addColorStop(1, "rgb(0 20 50 / 0)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(r.x, r.y, outer, 0, Math.PI * 2);
      g.closePath();
      if (inner > 0) { g.moveTo(r.x + inner, r.y); g.arc(r.x, r.y, inner, 0, Math.PI * 2); g.closePath(); }
      g.fill("evenodd");
      return true;
    });
    dots = dots.filter((d) => {
      d.t += dt / d.life;
      if (d.t >= 1) return false;
      const e = d.to < d.from ? d.t ** 1.8 : 1 - (1 - d.t) ** 3;
      const r = d.from + (d.to - d.from) * e, a = d.a + d.spin * d.t;
      g.fillStyle = `rgb(${rgb} / ${Math.sin(d.t * Math.PI) * 0.9})`;
      g.beginPath();
      g.arc(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r, d.size, 0, 7);
      g.fill();
      return true;
    });
    frame = rings.length || dots.length || pull || idle || flows.size ? requestAnimationFrame(tick) : 0;
  }

  return {
    idle(at) { idle = at; idleClock = 0.25; if (at) wake(); },
    pull(p) { pull = p; if (p) wake(); else rings = rings.filter((r) => !r.inward || r.t > 0.5); },
    splash(p) {
      ring(p, { from: 6, to: 300, life: 1.15, power: 1, width: 22 });
      ring(p, { from: 6, to: 230, life: 1.2, power: 0.6, width: 14, delay: 0.1 });
      ring(p, { from: 6, to: 160, life: 1.2, power: 0.4, width: 10, delay: 0.21 });
    },
    flow(id, at) { if (!flows.has(id)) { flows.set(id, { at, next: 0.35, dot: 0 }); wake(); } },
    stop(id) { flows.delete(id); },
    finish(p) { ring(p, { from: 38, to: 420, life: 1.3, power: 0.95, width: 34 }); spark(p, 22, false); },
    arrive(p) { ring(p, { from: 40, to: 190, life: 1.3, power: 0.6, width: 14 }); ring(p, { from: 40, to: 190, life: 1.3, power: 0.4, width: 12, delay: 0.22 }); },
    clear() { pull = idle = null; flows.clear(); rings = []; dots = []; },
  };
})();
