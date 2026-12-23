"use strict";
/* Bütün görseller burada: cihaz çizimleri, dosya simgeleri ve düğme işaretleri. */

const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<linearGradient id="i-titan" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f4f5f7"/><stop offset=".3" stop-color="#8d929c"/><stop offset=".55" stop-color="#d5d8de"/><stop offset="1" stop-color="#70757f"/></linearGradient>
<linearGradient id="i-titan2" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#e3e5ea"/><stop offset="1" stop-color="#7e838d"/></linearGradient>
<linearGradient id="i-glass" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#3a4152"/><stop offset=".6" stop-color="#161a24"/><stop offset="1" stop-color="#0c0e14"/></linearGradient>
<linearGradient id="i-white" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#c9ced8"/></linearGradient>
<linearGradient id="i-sky2" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#7fdcff"/><stop offset="1" stop-color="#2d9bff"/></linearGradient>
<linearGradient id="i-violet" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#c3a6ff"/><stop offset="1" stop-color="#8259ff"/></linearGradient>
<linearGradient id="i-peach" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffd27a"/><stop offset="1" stop-color="#ff9a3d"/></linearGradient>
<linearGradient id="i-neon" gradientUnits="userSpaceOnUse" x1="4" y1="4" x2="52" y2="52"><stop stop-color="#8ff0ff"/><stop offset=".5" stop-color="#4b9dff"/><stop offset="1" stop-color="#b07bff"/></linearGradient>
<linearGradient id="i-page" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#e8ecf2"/></linearGradient>
<linearGradient id="i-fold" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#fff"/><stop offset="1" stop-color="#c3cad6"/></linearGradient>
<linearGradient id="i-sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#5cc2ff"/><stop offset="1" stop-color="#c9f0ff"/></linearGradient>
<linearGradient id="i-film" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#8f7bff"/><stop offset="1" stop-color="#5a3df0"/></linearGradient>
<linearGradient id="i-music" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff6b8b"/><stop offset="1" stop-color="#fa2d55"/></linearGradient>
<linearGradient id="i-link" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#4fc3ff"/><stop offset="1" stop-color="#0a6cff"/></linearGradient>
<linearGradient id="i-note" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffd84d"/><stop offset=".3" stop-color="#ffc91f"/><stop offset=".3" stop-color="#fffdf5"/><stop offset="1" stop-color="#f3efe2"/></linearGradient>
<linearGradient id="i-zip" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffcf6b"/><stop offset="1" stop-color="#f59a1b"/></linearGradient>
</defs></svg>`;
document.body.insertAdjacentHTML("afterbegin", DEFS);

/* Cihaz simgeleri: dört takım, Ayarlar'dan seçilir. */
const DEVICES = {
  // Siyah cam ve titanyum çerçeve
  titan: {
    phone: `<rect x="14.800" y="2" width="26.400" height="52" rx="8" fill="url(#i-titan)"/><rect x="16.300" y="3.500" width="23.400" height="49" rx="6.600" fill="#000"/><rect x="17.100" y="4.300" width="21.800" height="47.400" rx="5.900" fill="url(#i-glass)"/>
      <path fill="#fff" opacity=".1" d="M23 4.300h9.900a5.900 5.900 0 0 1 4.400 1.900L17.100 36V10.200A5.900 5.900 0 0 1 23 4.300z"/><rect x="24" y="6.800" width="8" height="2.500" rx="1.250" fill="#000"/><rect x="24" y="48.600" width="8" height="1.100" rx=".55" fill="#fff" opacity=".85"/>`,
    laptop: `<rect x="8" y="9" width="40" height="29" rx="4" fill="url(#i-titan)"/><rect x="9.300" y="10.300" width="37.400" height="27.700" rx="2.900" fill="#000"/><rect x="10.200" y="11.200" width="35.600" height="24.600" rx="2.100" fill="url(#i-glass)"/><path fill="#fff" opacity=".1" d="M12.300 11.200h24L16 35.800h-3.700a2.100 2.100 0 0 1-2.100-2.100V13.300a2.100 2.100 0 0 1 2.100-2.100z"/>
      <path fill="url(#i-titan2)" d="M2.500 38h51v1.600a4 4 0 0 1-4 4h-43a4 4 0 0 1-4-4z"/><path fill="#5d626c" d="M23 38h10a1.800 1.800 0 0 1-1.800 1.800h-6.400A1.800 1.800 0 0 1 23 38z"/>`,
    desktop: `<path fill="url(#i-titan2)" d="M23 39h10l1.200 8H21.800z"/><rect x="17.500" y="46.200" width="21" height="2.800" rx="1.400" fill="url(#i-titan)"/><rect x="4" y="7" width="48" height="33" rx="4.200" fill="url(#i-titan)"/><rect x="5.300" y="8.300" width="45.400" height="30.400" rx="3" fill="#000"/><rect x="6.200" y="9.200" width="43.600" height="28.600" rx="2.200" fill="url(#i-glass)"/><path fill="#fff" opacity=".1" d="M8.400 9.200h27L12 37.800H8.400a2.200 2.200 0 0 1-2.200-2.200V11.400a2.200 2.200 0 0 1 2.200-2.200z"/>`,
  },
  // Apple'ın sistem simgeleri gibi dolu, beyaz
  dolu: {
    phone: `<path fill="url(#i-white)" fill-rule="evenodd" d="M22.500 4h11a6.500 6.500 0 0 1 6.500 6.500v35a6.500 6.500 0 0 1-6.500 6.500h-11a6.500 6.500 0 0 1-6.500-6.500v-35A6.500 6.500 0 0 1 22.500 4zM25.300 7.600a1.500 1.500 0 0 0 0 3h5.400a1.500 1.500 0 0 0 0-3zM24.500 46.600a.9.900 0 0 0 0 1.800h7a.9.900 0 0 0 0-1.800z"/>`,
    laptop: `<rect x="9" y="11" width="38" height="25.500" rx="4.600" fill="url(#i-white)"/><path fill="url(#i-white)" d="M4.200 39h15.600c.5 0 .9.200 1.200.6.400.6 1 .9 1.700.9h10.600c.7 0 1.300-.3 1.700-.9.300-.4.700-.6 1.200-.6h15.600a1.700 1.700 0 0 1 1.700 1.900 4.600 4.600 0 0 1-4.600 4.100H7.100a4.600 4.600 0 0 1-4.600-4.100A1.700 1.700 0 0 1 4.200 39z"/>`,
    desktop: `<rect x="5" y="8" width="46" height="30.500" rx="5" fill="url(#i-white)"/><path fill="url(#i-white)" d="M24 41h8l.8 4.500h3.700a1.700 1.700 0 0 1 0 3.400h-17a1.700 1.700 0 0 1 0-3.400h3.700z"/>`,
  },
  // Renkli, yumuşak, oyuncak gibi
  seker: {
    phone: `<rect x="14" y="3" width="28" height="50" rx="9" fill="url(#i-sky2)"/><rect x="17.600" y="6.600" width="20.800" height="42.800" rx="5.600" fill="#fff" opacity=".94"/><circle cx="28" cy="25.500" r="1.500" fill="none"/><circle cx="24" cy="26" r="1.700" fill="#23539b"/><circle cx="32" cy="26" r="1.700" fill="#23539b"/><path fill="none" stroke="#23539b" stroke-width="1.900" stroke-linecap="round" d="M25.300 30.500c1.500 1.500 3.900 1.500 5.400 0"/><circle cx="21.400" cy="30" r="1.800" fill="#ff9db5" opacity=".7"/><circle cx="34.600" cy="30" r="1.800" fill="#ff9db5" opacity=".7"/>`,
    laptop: `<rect x="7.500" y="8" width="41" height="30" rx="7" fill="url(#i-violet)"/><rect x="11.200" y="11.700" width="33.600" height="22.800" rx="4" fill="#fff" opacity=".94"/><circle cx="23.500" cy="21.500" r="1.800" fill="#4c3aa8"/><circle cx="32.500" cy="21.500" r="1.800" fill="#4c3aa8"/><path fill="none" stroke="#4c3aa8" stroke-width="1.900" stroke-linecap="round" d="M25.200 26.300c1.600 1.500 4 1.500 5.600 0"/><circle cx="20.300" cy="25.700" r="1.900" fill="#ff9db5" opacity=".7"/><circle cx="35.700" cy="25.700" r="1.900" fill="#ff9db5" opacity=".7"/><rect x="2.500" y="38.500" width="51" height="6.500" rx="3.250" fill="url(#i-violet)"/>`,
    desktop: `<rect x="23" y="38" width="10" height="9" fill="#ffab3d"/><rect x="16.500" y="45" width="23" height="4.600" rx="2.300" fill="url(#i-peach)"/><rect x="4" y="6" width="48" height="34" rx="7" fill="url(#i-peach)"/><rect x="7.700" y="9.700" width="40.600" height="26.600" rx="4" fill="#fff" opacity=".94"/><circle cx="23" cy="21.500" r="1.900" fill="#9a4a12"/><circle cx="33" cy="21.500" r="1.900" fill="#9a4a12"/><path fill="none" stroke="#9a4a12" stroke-width="2" stroke-linecap="round" d="M25 26.500c1.700 1.600 4.300 1.600 6 0"/>`,
  },
  // Işıklı ince çizgi
  neon: {
    phone: `<g fill="none" stroke="url(#i-neon)" stroke-linecap="round"><rect x="16" y="4" width="24" height="48" rx="7.500" stroke-width="2.600" fill="#4fc3ff" fill-opacity=".13"/><path stroke-width="2.600" d="M25.500 9.500h5M25 46.800h6"/></g>`,
    laptop: `<g fill="none" stroke="url(#i-neon)" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.600"><rect x="9.500" y="10.500" width="37" height="26.500" rx="4.500" fill="#4fc3ff" fill-opacity=".13"/><path d="M4 43.500h48M24.500 43.500h7"/></g>`,
    desktop: `<g fill="none" stroke="url(#i-neon)" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.600"><rect x="5.500" y="8.500" width="45" height="30.500" rx="4.500" fill="#4fc3ff" fill-opacity=".13"/><path d="M25 39.500l-1 8M31 39.500l1 8M19 48h18"/></g>`,
  },
};
const LOOKS = { titan: "Titanyum", dolu: "Dolu", seker: "Şeker", neon: "Neon" };
let look = "titan";
try { look = localStorage.getItem("simge") in LOOKS ? localStorage.getItem("simge") : look; } catch {}
function setLook(k) {
  look = k;
  try { localStorage.setItem("simge", k); } catch {}
}

const page = (mark) => `<path fill="url(#i-page)" d="M9.500 2h14L33 11.500V35a3 3 0 0 1-3 3H9.500a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z"/><path fill="url(#i-fold)" d="M23.500 2 33 11.500h-6.500a3 3 0 0 1-3-3z"/>${mark}`;
const tile = (fill, mark) => `<rect x="2" y="2" width="36" height="36" rx="9" fill="${fill}"/>${mark}<rect x="2.400" y="2.400" width="35.200" height="35.200" rx="8.600" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".8"/>`;
const lines = (c, ...w) => w.map((x, i) => `<rect x="11.500" y="${15 + i * 4.2}" width="${x}" height="1.900" rx=".95" fill="${c}"/>`).join("");
const FILES = {
  image: tile("url(#i-sky)", `<clipPath id="i-ci"><rect x="2" y="2" width="36" height="36" rx="9"/></clipPath><g clip-path="url(#i-ci)"><circle cx="27.500" cy="12.500" r="4" fill="#ffd84d"/><path fill="#2fa56b" d="M0 32l11-13 9 10 5-5 15 14v4H0z"/><path fill="#56cf8d" d="M14 40l12-15 14 13v4z"/></g>`),
  video: tile("url(#i-film)", `<path fill="#fff" d="M16 13.600c0-1.300 1.400-2.100 2.500-1.400l9.700 6.300c1 .7 1 2.200 0 2.900l-9.700 6.300c-1.100.7-2.500-.1-2.500-1.400z"/>`),
  audio: tile("url(#i-music)", `<path fill="#fff" d="M27.500 10.200v13.600a3.800 3.300 0 1 1-2.200-3v-5.600l-8.600 1.900v9.200a3.800 3.300 0 1 1-2.200-3V13.500c0-.9.6-1.600 1.500-1.800l9.300-2c1.200-.3 2.200.1 2.200.5z"/>`),
  link: tile("url(#i-link)", `<circle cx="20" cy="20" r="10.500" fill="none" stroke="#fff" stroke-width="1.700"/><path fill="none" stroke="#fff" stroke-width="1.700" d="M9.500 20h21M20 9.500c6 6 6 15 0 21M20 9.500c-6 6-6 15 0 21"/>`),
  note: tile("url(#i-note)", `<g fill="#c9c2ac"><rect x="9" y="18" width="22" height="1.800" rx=".9"/><rect x="9" y="23.500" width="22" height="1.800" rx=".9"/><rect x="9" y="29" width="13" height="1.800" rx=".9"/></g>`),
  pdf: page(`<path fill="none" stroke="#f0372c" stroke-width="2.100" stroke-linejoin="round" stroke-linecap="round" d="M12 31c4-2 8-9 8.300-14 .1-2.200-2.500-2.200-2.300 0 .4 5 5 10 9.500 10.200 2.300 0 2.200-2.300 0-2.400-4.500-.2-10.500 1.800-13.800 4.600"/>`),
  doc: page(lines("#2f7bff", 16, 16, 13, 16, 9)),
  sheet: page(`<rect x="11" y="15.500" width="17.500" height="16" rx="2" fill="#23b161"/><path stroke="#fff" stroke-width="1.300" d="M11 20.800h17.500M11 26.200h17.500M17 15.500v16M22.800 15.500v16"/>`),
  slides: page(`<circle cx="19.500" cy="23.500" r="7.800" fill="#ffb27a"/><path fill="#ff7a1a" d="M20.300 22.700v-8a8 8 0 0 1 8 8z"/><path fill="#ff9a4d" d="M19.500 23.500v7.800a7.800 7.800 0 0 1-7.800-7.800z"/>`),
  zip: page(`<rect x="13.500" y="14" width="12" height="18" rx="3" fill="url(#i-zip)"/><path stroke="#fff" stroke-width="2" stroke-dasharray="1.900 1.700" d="M19.500 14v9"/><rect x="17.500" y="24" width="4" height="5" rx="1.300" fill="#fff"/>`),
  code: page(`<path fill="none" stroke="#7a5cff" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" d="M15.500 18.500 11 23.500l4.500 5M24 18.500l4.500 5-4.500 5M21 17l-2.800 13"/>`),
  app: page(`<rect x="11.500" y="15" width="16" height="16" rx="4.500" fill="url(#i-link)"/><path fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M19.500 18.500v8M16 23.500l3.500 3.500 3.500-3.500"/>`),
  cube: page(`<path fill="#7fd0ff" d="M19.700 14.500l7.500 4.200-7.500 4.200-7.500-4.200z"/><path fill="#3f9dff" d="M12.200 18.700l7.500 4.200v8.600l-7.500-4.200z"/><path fill="#1f6fe0" d="M27.200 18.700l-7.500 4.200v8.600l7.500-4.200z"/>`),
  text: page(lines("#a3acba", 16, 16, 13, 16, 9)),
  other: page(`<circle cx="14" cy="24" r="1.900" fill="#a3acba"/><circle cx="19.700" cy="24" r="1.900" fill="#a3acba"/><circle cx="25.400" cy="24" r="1.900" fill="#a3acba"/>`),
};
const KINDS = {
  image: "jpg jpeg png gif webp avif heic heif bmp tif tiff svg raw dng psd", video: "mp4 mov mkv avi webm m4v", audio: "mp3 m4a wav flac ogg aac",
  pdf: "pdf", doc: "doc docx odt rtf pages", sheet: "xls xlsx csv ods numbers", slides: "ppt pptx odp key", zip: "zip rar 7z tar gz",
  code: "js ts py rs c cpp h ino html css json xml java cs lua sh ps1", app: "exe msi apk dmg iso", cube: "stl step stp obj blend fbx glb gltf 3mf f3d dwg dxf", text: "txt md log",
};
const KIND_OF = Object.fromEntries(Object.entries(KINDS).flatMap(([k, list]) => list.split(" ").map((e) => [e, k])));
const kindOf = (name) => KIND_OF[name.split(".").pop().toLowerCase()] ?? "other";

const SIGNS = {
  check: `<path d="M12.500 24.500l7.500 7.500L36 15.500"/>`,
  cross: `<path d="M15 15l18 18M33 15L15 33"/>`,
  folder: `<path d="M3 6.700A1.700 1.700 0 0 1 4.700 5h2.900c.5 0 .9.200 1.200.5l1 1.100c.3.300.7.500 1.200.500h4.300A1.700 1.700 0 0 1 17 8.800v5.500a1.700 1.700 0 0 1-1.700 1.700H4.700A1.700 1.700 0 0 1 3 14.300z"/>`,
  copy: `<rect x="7.200" y="7.200" width="9.300" height="9.300" rx="2.400"/><path d="M12.800 4.800a2 2 0 0 0-1.900-1.300H5.500a2 2 0 0 0-2 2v5.400a2 2 0 0 0 1.300 1.900"/>`,
  open: `<path d="M8 4.500H6A2.500 2.500 0 0 0 3.500 7v7A2.500 2.500 0 0 0 6 16.500h7a2.500 2.500 0 0 0 2.500-2.500v-2M11.500 3.500h5v5M16.200 3.800L9.500 10.500"/>`,
  undo: `<path d="M7 4L3.500 7.500 7 11M3.800 7.500H12a4.300 4.300 0 0 1 0 8.600H8.500"/>`,
  trash: `<path d="M3.800 5.500h12.400M8 5.300V4.200c0-.7.500-1.200 1.200-1.200h1.600c.7 0 1.200.5 1.200 1.200v1.100M5.200 5.700l.7 9.300c.1 1 .9 1.700 1.800 1.700h4.600c1 0 1.700-.7 1.800-1.700l.7-9.300M8.500 8.700v4.800M11.500 8.700v4.800"/>`,
  done: `<path d="M4.500 10.500l3.800 3.800L15.500 6"/>`,
};
const markup = (html, box, cls = "") => {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 ${box} ${box}" class="${cls}" aria-hidden="true">${html}</svg>`;
  return t.content.firstChild;
};
const deviceArt = (d, set = look) => markup(DEVICES[set][d.phone ? "phone" : /laptop|book|dizustu/i.test(d.name) ? "laptop" : "desktop"], 56, "art");
const fileArt = (kind) => markup(FILES[kind], 40, "art");
const sign = (name, box = 20) => markup(SIGNS[name], box, `sign ${name}`);

/** `iphone-12` → `iPhone 12`, `mert-laptop` → `Mert Laptop` */
const pretty = (name) => (name ?? "").split("-").map((w) =>
  ({ iphone: "iPhone", ipad: "iPad", macbook: "MacBook", imac: "iMac", pc: "PC" })[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
