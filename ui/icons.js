"use strict";
/* Bütün görseller burada: cihaz çizimleri, dosya simgeleri ve düğme işaretleri. */

const DEFS = `<svg width="0" height="0" class="defs" aria-hidden="true"><defs>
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

/* Cihazlar önden, düz. Ekran üç katman: kapalı, açık (.lit) ve gönderirken alttan dolan (.level). */
const screen = (x, y, w, h, r, id) => `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/></clipPath><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#15161a"/>
  <g clip-path="url(#${id})"><g class="lit"><rect class="paper" x="${x}" y="${y}" width="${w}" height="${h}"/><circle class="hill" cx="${x + w * 0.9}" cy="${y + h * 1.12}" r="${Math.max(w, h) * 0.62}"/></g><rect class="level" x="${x}" y="${y}" width="${w}" height="${h}"/></g>`;
const checkOn = (x, y, s) => `<path class="tick" pathLength="1" d="M${x - 4.6 * s} ${y + 0.3 * s}l${3.2 * s} ${3.3 * s} ${6.2 * s}-${7 * s}"/>`;
const DEVICES = {
  phone: `<rect x="15.500" y="2" width="25" height="52" rx="6.800" fill="#a9adb5"/><rect x="16.300" y="2.800" width="23.400" height="50.400" rx="6" fill="#000"/>${screen(17.6, 4.1, 20.8, 47.8, 4.8, "i-sp")}<path fill="#000" d="M22.800 4h10.400c-.6 0-.9.400-.9 1v.3a1.600 1.600 0 0 1-1.600 1.600h-5.400a1.600 1.600 0 0 1-1.600-1.600V5c0-.6-.3-1-.9-1z"/>${checkOn(28, 28.5, 1.15)}`,
  laptop: `<rect x="8.500" y="10" width="39" height="27.500" rx="2.800" fill="#a9adb5"/><rect x="9.200" y="10.700" width="37.600" height="26.800" rx="2.200" fill="#000"/>${screen(10.4, 11.9, 35.2, 23.2, 1.2, "i-sl")}<path fill="#c6c9cf" d="M3 37.500h50v1.300a2.600 2.600 0 0 1-2.600 2.600H5.600A2.600 2.600 0 0 1 3 38.800z"/><path fill="#8c9098" d="M23.500 37.500h9a1.300 1.300 0 0 1-1.300 1.300h-6.400a1.300 1.300 0 0 1-1.300-1.300z"/>${checkOn(28, 23.5, 1.25)}`,
  desktop: `<path fill="#8c9098" d="M24 40h8l.7 7h-9.400z"/><rect x="18.500" y="46.500" width="19" height="1.900" rx=".9" fill="#c6c9cf"/><rect x="4.500" y="9" width="47" height="31.500" rx="2.800" fill="#a9adb5"/><rect x="5.200" y="9.700" width="45.600" height="30.100" rx="2.200" fill="#000"/>${screen(6.4, 10.9, 43.2, 27.7, 1.2, "i-sd")}${checkOn(28, 24.7, 1.4)}`,
};

const page = (mark) => `<path fill="url(#i-page)" stroke="#1c2433" stroke-opacity=".16" stroke-width=".7" d="M9.500 2h14L33 11.500V35a3 3 0 0 1-3 3H9.500a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z"/><path fill="url(#i-fold)" d="M23.500 2 33 11.500h-6.500a3 3 0 0 1-3-3z"/>${mark}`;
const tile = (fill, mark) => `<rect x="2" y="2" width="36" height="36" rx="9" fill="${fill}"/>${mark}`;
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
  chevron: `<path d="M12 4l-6 6 6 6"/>`,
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
const deviceArt = (d) => markup(DEVICES[d.phone ? "phone" : /laptop|book|dizustu/i.test(d.name) ? "laptop" : "desktop"], 56, "art");
const fileArt = (kind) => markup(FILES[kind], 40, "art");
const sign = (name, box = 20) => markup(SIGNS[name], box, `sign ${name}`);

/** `iphone-12` → `iPhone 12`, `mert-laptop` → `Mert Laptop` */
const pretty = (name) => (name ?? "").split("-").map((w) =>
  ({ iphone: "iPhone", ipad: "iPad", macbook: "MacBook", imac: "iMac", pc: "PC" })[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
