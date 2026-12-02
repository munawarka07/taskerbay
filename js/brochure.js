// TaskerBay trip brochure: builds a real PDF file in the browser (no print dialog, no server).
// A small PDF writer (Helvetica, JPEG photos, links) plus the brochure layout.
const WR = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500], WB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,556,278,556,500,1000,556,556,333,1000,667,333,1000,556,611,556,556,278,278,500,500,350,556,1000,333,1000,556,333,944,556,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
const PW = 595.28, PH = 841.89, M = 48;
const C = { ink: "#121a21", mut: "#6b7680", line: "#e5e0d6", paper: "#fbf9f5", teal: "#0e7a74", gold: "#b8933f", navy: "#0f2230", white: "#ffffff", card: "#ffffff" };
const WIN = { 0x20AC: 128, 0x201A: 130, 0x0192: 131, 0x201E: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02C6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017D: 142, 0x2018: 145, 0x2019: 146, 0x201C: 147, 0x201D: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x02DC: 152, 0x2122: 153, 0x0161: 154, 0x203A: 155, 0x0153: 156, 0x017E: 158, 0x0178: 159 };
function enc(str) {
  let out = "";
  for (const ch of String(str ?? "")) {
    let c = ch.codePointAt(0);
    if (c === 0x2010 || c === 0x2011 || c === 0x2012 || c === 0x2212) c = 45; else if (c === 0xA0 || c === 0x202F || c === 0x2009 || c === 0x200A || c === 10 || c === 9) c = 32;
    if (c >= 32 && c < 127) out += String.fromCharCode(c);
    else if (c >= 128 && c <= 255) out += String.fromCharCode(c); // 128-159: already-encoded WinAnsi (text wrapped earlier)
    else if (WIN[c]) out += String.fromCharCode(WIN[c]);
    else { const b = ch.normalize("NFKD").replace(/[̀-ͯ]/g, ""); if (b !== ch && b) out += enc(b); }
  }
  return out.replace(/ {2,}/g, " ").trim();
}
const pesc = s => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const f2 = n => (Math.round(n * 100) / 100).toString();
function rgb(hex) { const n = parseInt(hex.slice(1), 16); return `${f2((n >> 16 & 255) / 255)} ${f2((n >> 8 & 255) / 255)} ${f2((n & 255) / 255)}`; }
function rrPath(x, y, w, h, r) {
  const Y = PH - y - h; r = Math.min(r, w / 2, h / 2); if (!r) return `${f2(x)} ${f2(Y)} ${f2(w)} ${f2(h)} re`;
  const k = 0.5523 * r, X2 = x + w, Y2 = Y + h;
  return [`${f2(x + r)} ${f2(Y)} m`, `${f2(X2 - r)} ${f2(Y)} l`, `${f2(X2 - r + k)} ${f2(Y)} ${f2(X2)} ${f2(Y + r - k)} ${f2(X2)} ${f2(Y + r)} c`, `${f2(X2)} ${f2(Y2 - r)} l`, `${f2(X2)} ${f2(Y2 - r + k)} ${f2(X2 - r + k)} ${f2(Y2)} ${f2(X2 - r)} ${f2(Y2)} c`,
    `${f2(x + r)} ${f2(Y2)} l`, `${f2(x + r - k)} ${f2(Y2)} ${f2(x)} ${f2(Y2 - r + k)} ${f2(x)} ${f2(Y2 - r)} c`, `${f2(x)} ${f2(Y + r)} l`, `${f2(x)} ${f2(Y + r - k)} ${f2(x + r - k)} ${f2(Y)} ${f2(x + r)} ${f2(Y)} c h`].join(" ");
}
class Doc {
  constructor() { this.pages = []; this.imgs = []; this.gs = new Map(); }
  page(bg) { this.p = { ops: [], annots: [] }; this.pages.push(this.p); if (bg) this.rect(0, 0, PW, PH, bg); return this.p; }
  op(s) { this.p.ops.push(s); }
  alpha(a) { if (a == null || a >= 1) return ""; const k = "G" + Math.round(a * 100); this.gs.set(k, Math.round(a * 100) / 100); return `/${k} gs `; }
  rect(x, y, w, h, fill, o = {}) { this.op(`q ${this.alpha(o.a)}${fill ? rgb(fill) + " rg " : ""}${o.stroke ? rgb(o.stroke) + " RG " + (o.lw || 0.6) + " w " : ""}${rrPath(x, y, w, h, o.r || 0)} ${fill && o.stroke ? "B" : fill ? "f" : "S"} Q`); }
  circle(cx, cy, r, fill, o = {}) { this.rect(cx - r, cy - r, 2 * r, 2 * r, fill, { ...o, r }); }
  line(x1, y1, x2, y2, color, lw = 0.6, a) { this.op(`q ${this.alpha(a)}${rgb(color)} RG ${lw} w ${f2(x1)} ${f2(PH - y1)} m ${f2(x2)} ${f2(PH - y2)} l S Q`); }
  tw(e, size, font = "R") { const t = font === "B" ? WB : WR; let s = 0; for (let i = 0; i < e.length; i++) { const c = e.charCodeAt(i); s += c >= 32 && c <= 255 ? t[c - 32] : 556; } return s * size / 1000; }
  width(s, size, font = "R", cs = 0) { const e = enc(s); return this.tw(e, size, font) + cs * Math.max(0, e.length - 1); }
  text(x, y, s, o = {}) {
    const size = o.size || 10, font = o.font || "R", cs = o.cs || 0; let e = enc(o.upper ? String(s).toUpperCase() : s); if (!e) return 0;
    if (o.maxW) while (e.length > 1 && this.tw(e, size, font) + cs * (e.length - 1) > o.maxW) e = e.slice(0, -2).trimEnd() + "\u0085";
    const w = this.tw(e, size, font) + cs * Math.max(0, e.length - 1), X = o.align === "center" ? x - w / 2 : o.align === "right" ? x - w : x;
    this.op(`q ${this.alpha(o.a)}BT /F${font} ${size} Tf ${cs ? cs + " Tc " : ""}${rgb(o.color || C.ink)} rg ${f2(X)} ${f2(PH - y)} Td (${pesc(e)}) Tj ET Q`);
    return w;
  }
  wrap(s, size, font, maxW) {
    const words = enc(s).split(" ").filter(Boolean), lines = []; let cur = "";
    for (const w of words) { const t = cur ? cur + " " + w : w; if (this.tw(t, size, font) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } }
    if (cur) lines.push(cur); return lines;
  }
  para(x, y, s, maxW, o = {}) { const size = o.size || 10, lh = o.lh || size * 1.42; let lines = this.wrap(s, size, o.font || "R", maxW); if (o.max && lines.length > o.max) { lines = lines.slice(0, o.max); lines[o.max - 1] = lines[o.max - 1].replace(/\s*\S*$/, "") + "\u0085"; } lines.forEach((l, i) => this.text(x, y + i * lh, l, { ...o, upper: false })); return y + lines.length * lh; }
  paraH(s, maxW, o = {}) { const size = o.size || 10, lh = o.lh || size * 1.42; let n = this.wrap(s, size, o.font || "R", maxW).length; if (o.max) n = Math.min(n, o.max); return n * lh; }
  image(img, x, y, w, h, o = {}) {
    if (!img) return; let id = this.imgs.indexOf(img); if (id < 0) { this.imgs.push(img); id = this.imgs.length - 1; }
    this.op(`q ${o.r ? rrPath(x, y, w, h, o.r) + " W n " : ""}${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(PH - y - h)} cm /Im${id} Do Q`);
  }
  link(x, y, w, h, url) { if (url) this.p.annots.push({ x, y, w, h, url }); }
  output() {
    const chunks = [], offs = []; let len = 0, n = 0;
    const push = c => { chunks.push(c); len += typeof c === "string" ? c.length : c.length; };
    const obj = body => { n++; offs[n] = len; if (Array.isArray(body)) { push(`${n} 0 obj\n`); body.forEach(push); push("\nendobj\n"); } else push(`${n} 0 obj\n${body}\nendobj\n`); return n; };
    push("%PDF-1.4\n%âãÏÓ\n");
    // reserve ids: 1 catalog, 2 pages
    const ids = { cat: 1, pages: 2 }; n = 2; offs[1] = offs[2] = 0;
    const fR = obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const fB = obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const fI = obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>");
    const gsIds = {}; for (const [k, a] of this.gs) gsIds[k] = obj(`<< /Type /ExtGState /ca ${a} /CA ${a} >>`);
    const imIds = this.imgs.map(im => obj([`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`, im.bytes, "\nendstream"]));
    const res = `<< /Font << /FR ${fR} 0 R /FB ${fB} 0 R /FI ${fI} 0 R >> /ExtGState << ${Object.entries(gsIds).map(([k, v]) => `/${k} ${v} 0 R`).join(" ")} >> /XObject << ${imIds.map((v, i) => `/Im${i} ${v} 0 R`).join(" ")} >> >>`;
    const resId = obj(res), kids = [];
    for (const p of this.pages) {
      const body = p.ops.join("\n"), cs = obj(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      const an = p.annots.map(a => obj(`<< /Type /Annot /Subtype /Link /Rect [${f2(a.x)} ${f2(PH - a.y - a.h)} ${f2(a.x + a.w)} ${f2(PH - a.y)}] /Border [0 0 0] /A << /S /URI /URI (${pesc(enc(a.url))}) >> >>`));
      kids.push(obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources ${resId} 0 R /Contents ${cs} 0 R${an.length ? ` /Annots [${an.map(i => i + " 0 R").join(" ")}]` : ""} >>`));
    }
    // catalog + pages written last, offsets patched
    offs[1] = len; push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
    offs[2] = len; push(`2 0 obj\n<< /Type /Pages /Kids [${kids.map(k => k + " 0 R").join(" ")}] /Count ${kids.length} >>\nendobj\n`);
    const xref = len; let x = `xref\n0 ${n + 1}\n0000000000 65535 f \n`; for (let i = 1; i <= n; i++) x += String(offs[i]).padStart(10, "0") + " 00000 n \n";
    push(x + `trailer\n<< /Size ${n + 1} /Root 1 0 R /Info << /Producer (TaskerBay) >> >>\nstartxref\n${xref}\n%%EOF`);
    const out = new Uint8Array(len); let o = 0;
    for (const c of chunks) { if (typeof c === "string") { for (let i = 0; i < c.length; i++) out[o++] = c.charCodeAt(i) & 255; } else { out.set(c, o); o += c.length; } }
    return out;
  }
}
/* ---------- images ---------- */
const toBytes = cv => new Promise(res => cv.toBlob(b => b ? b.arrayBuffer().then(a => res(new Uint8Array(a))) : res(null), "image/jpeg", 0.86));
async function bitmap(src) { try { const r = await fetch(src, { mode: "cors" }); if (!r.ok) return null; return await createImageBitmap(await r.blob()); } catch { return null; } }
async function photo(src, pw, ph) {
  if (!src) return null; const bm = await bitmap(src); if (!bm) return null;
  try { const cv = document.createElement("canvas"); cv.width = pw; cv.height = ph; const g = cv.getContext("2d"); const s = Math.max(pw / bm.width, ph / bm.height);
    g.drawImage(bm, (pw - bm.width * s) / 2, (ph - bm.height * s) / 2, bm.width * s, bm.height * s); const bytes = await toBytes(cv); return bytes ? { bytes, w: pw, h: ph } : null; } catch { return null; }
}
async function mapImage(pts, W, H, tileUrl) {
  if (!pts.length) return null;
  const wx = (lng, z) => (lng + 180) / 360 * 256 * 2 ** z, wy = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };
  let z = 16; for (; z > 3; z--) { const xs = pts.map(p => wx(p.lng, z)), ys = pts.map(p => wy(p.lat, z)); if (Math.max(...xs) - Math.min(...xs) <= W - 160 && Math.max(...ys) - Math.min(...ys) <= H - 160) break; }
  if (pts.length === 1) z = Math.min(z, 13);
  const xs = pts.map(p => wx(p.lng, z)), ys = pts.map(p => wy(p.lat, z)), ox = (Math.max(...xs) + Math.min(...xs)) / 2 - W / 2, oy = (Math.max(...ys) + Math.min(...ys)) / 2 - H / 2, n = 2 ** z;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d");
  g.fillStyle = "#e9eef0"; g.fillRect(0, 0, W, H);
  const jobs = []; for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + W) / 256); tx++) for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + H) / 256); ty++) if (ty >= 0 && ty < n) jobs.push([tx, ty]);
  let got = 0; const run = async () => { while (jobs.length) { const [tx, ty] = jobs.shift(); const bm = await bitmap(tileUrl(z, ((tx % n) + n) % n, ty)); if (bm) { g.drawImage(bm, tx * 256 - ox, ty * 256 - oy, 256, 256); got++; } } };
  await Promise.all([run(), run(), run(), run()]);
  if (!got) { g.strokeStyle = "rgba(15,34,48,.06)"; g.lineWidth = 1; for (let i = 0; i < W; i += 40) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke(); } for (let i = 0; i < H; i += 40) { g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke(); } }
  g.fillStyle = "rgba(15,34,48,.08)"; g.fillRect(0, 0, W, H);
  for (const p of pts.slice().reverse()) {
    const x = wx(p.lng, z) - ox, y = wy(p.lat, z) - oy, r = 17;
    g.save(); g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = 8; g.shadowOffsetY = 2; g.fillStyle = p.color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.restore();
    g.lineWidth = 3.5; g.strokeStyle = "#fff"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "#fff"; g.font = "bold 16px Helvetica, Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(p.n), x, y + 1);
  }
  g.font = "13px Helvetica, Arial, sans-serif"; g.textAlign = "right"; g.textBaseline = "alphabetic"; const at = "© OpenStreetMap contributors"; const aw = g.measureText(at).width;
  g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(W - aw - 16, H - 24, aw + 12, 20); g.fillStyle = "#333"; g.fillText(at, W - 10, H - 9);
  const bytes = await toBytes(cv); return bytes ? { bytes, w: W, h: H, tiles: got } : null;
}
/* ---------- the brochure ---------- */
export async function buildTripPdf(t, h) {
  const P = t.data.plan, F = t.data.form || {}, img = t.data.img || { items: {} }, place = t.place, prog = h.progress || (() => {});
  const COLORS = h.colors, nd = h.days(t.start_day, t.end_day), tot = (P.budget || []).reduce((n, b) => n + b.amount, 0);
  const dateLong = k => h.parse(k).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const dateShort = k => h.parse(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  // 1) pictures
  prog(5, "Collecting photos");
  const heroSrc = P.days.map(d => d.items.map(x => img.items?.[x.name]).find(Boolean) || null);
  const coverSrc = img.cover || heroSrc.find(Boolean) || null;
  const thumbJobs = []; P.days.forEach(d => d.items.forEach(x => { const s = img.items?.[x.name]; if (s) thumbJobs.push([x.name, s]); }));
  const total = 1 + heroSrc.length + thumbJobs.length; let done = 0; const tick = () => prog(5 + Math.round(++done / total * 60), "Collecting photos");
  const cover = await photo(coverSrc, 1240, 1754); tick();
  const heroes = []; for (const s of heroSrc) { heroes.push(s && s !== coverSrc ? await photo(s, 1240, 520) : s ? await photo(s, 1240, 520) : null); tick(); }
  const thumbs = {}; const q = thumbJobs.slice(); await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) { const [k, s] = q.shift(); thumbs[k] = await photo(s, 300, 225); tick(); } }));
  prog(70, "Drawing the map");
  let num = 0; const pts = []; P.days.forEach((d, di) => d.items.forEach(x => { num++; if (x.lat != null) pts.push({ lat: x.lat, lng: x.lng, n: num, color: COLORS[di % COLORS.length] }); }));
  const map = await mapImage(pts, 1400, 800, h.tile);
  prog(85, "Laying out pages");
  const D = new Doc(); let pageNo = 0;
  const footer = () => { pageNo++; D.line(M, PH - 38, PW - M, PH - 38, C.line, 0.6); D.text(M, PH - 24, P.title, { size: 7.5, color: C.mut, cs: 0.4 }); D.text(PW - M, PH - 24, String(pageNo + 1), { size: 7.5, font: "B", color: C.mut, align: "right" }); D.text(PW / 2, PH - 24, "TASKERBAY", { size: 6.5, font: "B", color: C.gold, cs: 2.2, align: "center" }); };
  const kicker = (x, y, s, color = C.gold) => D.text(x, y, s, { size: 8, font: "B", cs: 2.2, color, upper: true });
  const heading = (y, k, title) => { kicker(M, y, k); D.text(M, y + 30, title, { size: 28, font: "B", color: C.ink, cs: -0.4 }); D.rect(M, y + 42, 36, 2.2, C.gold); return y + 66; };

  // COVER
  D.page(C.navy);
  if (cover) { D.image(cover, 0, 0, PW, PH); for (let i = 0; i < 60; i++) D.rect(0, 330 + i * 8.6, PW, 8.6, C.navy, { a: Math.min(0.9, Math.pow(i / 59, 1.3) * 0.9) }); for (let i = 0; i < 20; i++) D.rect(0, i * 6, PW, 6, C.navy, { a: Math.round((1 - i / 20) * 40) / 100 }); }
  else { D.circle(PW - 40, 180, 230, C.teal, { a: 0.35 }); D.circle(80, 620, 300, C.gold, { a: 0.12 }); D.circle(PW - 120, 760, 160, C.teal, { a: 0.18 }); }
  D.text(M, 62, "TASKERBAY", { size: 10, font: "B", color: C.white, cs: 3.4 });
  D.text(PW - M, 62, "TRAVEL EDITION", { size: 7.5, font: "B", color: C.white, cs: 2.4, align: "right", a: 0.85 });
  let tSize = 46, tl = D.wrap(P.title, tSize, "B", PW - 2 * M); if (tl.length > 3) { tSize = 36; tl = D.wrap(P.title, tSize, "B", PW - 2 * M); }
  const sumL = P.summary ? D.wrap(P.summary, 11, "I", 400).slice(0, 4) : [];
  let y = PH - 64 - sumL.length * 16 - (sumL.length ? 22 : 0) - 26 - 26 - tl.length * tSize * 1.04 - 30;
  D.rect(M, y - 4, 42, 2.4, C.gold); y += 22;
  kicker(M, y, `${F.purpose || "Travel"} guide  ·  ${nd} day${nd === 1 ? "" : "s"}`);
  y += 12 + tSize * 0.86; tl.forEach((l, i) => D.text(M - 1.5, y + i * tSize * 1.04, l, { size: tSize, font: "B", color: C.white, cs: -0.8 }));
  y += (tl.length - 1) * tSize * 1.04 + 30; D.text(M, y, place, { size: 15, color: C.white, a: 0.95 });
  y += 26; D.text(M, y, [`${dateShort(t.start_day)} – ${dateShort(t.end_day)}`, F.who, F.pace ? F.pace[0].toUpperCase() + F.pace.slice(1) + " pace" : ""].filter(Boolean).join("   |   "), { size: 9.5, font: "B", color: C.gold, cs: 0.6 });
  if (sumL.length) { y += 28; sumL.forEach((l, i) => D.text(M, y + i * 16, l, { size: 11, font: "I", color: C.white, a: 0.88 })); }

  // AT A GLANCE
  D.page(C.paper); y = heading(70, "Your journey", "At a glance");
  if (P.summary) y = D.para(M, y, P.summary, PW - 2 * M, { size: 11.5, color: "#3d4750", lh: 17 }) + 12;
  if (map) { const mw = PW - 2 * M, mh = mw * map.h / map.w; D.rect(M - 1, y - 1, mw + 2, mh + 2, C.line, { r: 12 }); D.image(map, M, y, mw, mh, { r: 11 }); y += mh + 22; }
  const facts = [["Where to stay", P.stay], ["Weather", P.notes?.weather], ["Rough budget", tot ? `${P.currency} ${tot.toLocaleString()} for everyone (estimate)` : ""], ["Top tip", P.tip]].filter(f => f[1]);
  const fw = (PW - 2 * M - 14) / 2;
  for (let i = 0; i < facts.length; i += 2) {
    const row = facts.slice(i, i + 2), hh = Math.max(...row.map(f => D.paraH(f[1], fw - 28, { size: 9.8, max: 4, lh: 13.6 }))) + 44;
    if (y + hh > PH - 60) break;
    row.forEach((f, j) => { const x = M + j * (fw + 14); D.rect(x, y, fw, hh, C.white, { r: 10, stroke: C.line, lw: 0.6 }); D.rect(x, y + 14, 3, 12, C.gold); D.text(x + 14, y + 24, f[0], { size: 7.5, font: "B", cs: 1.6, color: C.teal, upper: true }); D.para(x + 14, y + 41, f[1], fw - 28, { size: 9.8, max: 4, lh: 13.6, color: C.ink }); });
    y += hh + 12;
  }
  footer();

  // ITINERARY INDEX
  if (P.days.length) {
    D.page(C.paper); y = heading(70, `${P.days.length} day${P.days.length === 1 ? "" : "s"} in ${place.split(",")[0]}`, "Your itinerary");
    const cw = (PW - 2 * M - 24) / 2, colY = [y, y]; num = 0;
    P.days.forEach((d, di) => {
      const hh = 46 + d.items.length * 15.5; let c = colY[0] <= colY[1] ? 0 : 1; if (colY[c] + hh > PH - 60) { c = 1 - c; if (colY[c] + hh > PH - 60) { footer(); D.page(C.paper); colY[0] = colY[1] = 70; c = 0; } }
      const x = M + c * (cw + 24), col = COLORS[di % COLORS.length]; let yy = colY[c];
      D.circle(x + 11, yy + 11, 11, col); D.text(x + 11, yy + 15, String(di + 1), { size: 10, font: "B", color: C.white, align: "center" });
      D.text(x + 30, yy + 8, `Day ${di + 1}  ·  ${dateShort(d.date)}`, { size: 7.5, font: "B", color: col, cs: 1.2, upper: true });
      D.text(x + 30, yy + 21, d.theme || "Exploring", { size: 11.5, font: "B", color: C.ink, maxW: cw - 30 }); yy += 38;
      d.items.forEach(it => { num++; D.text(x + 30, yy, String(num).padStart(2, "0"), { size: 8, font: "B", color: col }); D.text(x + 48, yy, `${it.time ? it.time + "  " : ""}${it.name}`, { size: 9, color: "#3d4750", maxW: cw - 50 }); yy += 15.5; });
      colY[c] = yy + 14;
    });
    footer();
  }

  // DAYS
  num = 0;
  P.days.forEach((d, di) => {
    const col = COLORS[di % COLORS.length]; D.page(C.paper);
    const HH = 230; if (heroes[di]) { D.image(heroes[di], 0, 0, PW, HH); for (let i = 0; i < 36; i++) D.rect(0, 50 + i * 5, PW, 5, C.navy, { a: Math.min(0.8, Math.pow(i / 35, 1.2) * 0.8) }); } else { D.rect(0, 0, PW, HH, col); D.circle(PW - 60, 30, 150, C.white, { a: 0.08 }); D.circle(PW - 170, HH, 90, C.white, { a: 0.06 }); }
    D.text(M, 60, "TASKERBAY", { size: 7.5, font: "B", color: C.white, cs: 2.6, a: 0.8 });
    D.text(M - 3, HH - 58, String(di + 1).padStart(2, "0"), { size: 64, font: "B", color: C.white, cs: -2 });
    const nx = M + D.width(String(di + 1).padStart(2, "0"), 64, "B", -2) + 14;
    D.text(nx, HH - 98, `Day ${di + 1}  ·  ${dateLong(d.date)}`, { size: 8, font: "B", color: C.gold, cs: 1.6, upper: true });
    D.para(nx, HH - 76, d.theme || "Exploring", PW - nx - M, { size: 21, font: "B", color: C.white, max: 2, lh: 24 });
    D.rect(0, HH, PW, 3, col);
    y = HH + 34; const LX = M + 66;
    d.items.forEach((it, ii) => {
      num++; const th = thumbs[it.name], cw = PW - M - (LX + 18) - (th ? 104 : 0);
      const ty = { sight: "Sight", food: "Food & drink", activity: "Experience", shopping: "Shopping", travel: "Getting there", rest: "Rest" }[it.type] || "Sight";
      const noteH = it.note ? D.paraH(it.note, cw, { size: 9.6, lh: 13.4, max: 3 }) : 0, tipH = it.tip ? D.paraH("Tip: " + it.tip, cw, { size: 9, lh: 12.6, font: "I", max: 2 }) : 0;
      const hh = Math.max(34 + noteH + tipH, th ? 74 : 0) + 16;
      if (y + hh > PH - 56) { footer(); D.page(C.paper); D.text(M, 60, `Day ${di + 1}  ·  continued`, { size: 8, font: "B", color: col, cs: 1.6, upper: true }); D.text(M, 84, d.theme || "", { size: 16, font: "B", color: C.ink }); y = 112; }
      D.text(M, y + 10, it.time || "", { size: 12, font: "B", color: C.ink }); if (it.end) D.text(M, y + 24, `until ${it.end}`, { size: 7.5, color: C.mut });
      if (ii < d.items.length - 1) D.line(LX, y + 6, LX, y + hh + 2, C.line, 1.2);
      D.circle(LX, y + 6, 9, col); D.text(LX, y + 9.2, String(num), { size: 7.5, font: "B", color: C.white, align: "center" });
      const x = LX + 18; D.text(x, y + 8, `${ty}${it.area ? "  ·  " + it.area : ""}`, { size: 7, font: "B", cs: 1.3, color: col, upper: true, maxW: cw });
      D.text(x, y + 24, it.name, { size: 13, font: "B", color: C.ink, maxW: cw }); D.link(x, y + 12, Math.min(cw, D.width(it.name, 13, "B")), 16, h.gmap(it.name, place));
      let yy = y + 40; if (it.note) yy = D.para(x, yy, it.note, cw, { size: 9.6, lh: 13.4, max: 3, color: "#46515b" });
      if (it.tip) D.para(x, yy + 2, "Tip: " + it.tip, cw, { size: 9, lh: 12.6, font: "I", max: 2, color: C.teal });
      if (th) { D.image(th, PW - M - 92, y - 2, 92, 69, { r: 8 }); }
      y += hh;
    });
    const route = h.route(d, place); if (route) { const lbl = "Open this day's route in Google Maps  >"; D.rect(M, y + 2, D.width(lbl, 8.5, "B", 0.6) + 28, 24, C.white, { r: 12, stroke: C.line }); D.text(M + 14, y + 18, lbl, { size: 8.5, font: "B", color: C.teal, cs: 0.6 }); D.link(M, y + 2, D.width(lbl, 8.5, "B", 0.6) + 28, 24, route); }
    footer();
  });

  // RESTAURANTS
  if (P.restaurants.length) {
    D.page(C.paper); y = heading(70, `Taste of ${place.split(",")[0]}`, "Where to eat");
    const cw = (PW - 2 * M - 14) / 2; let i = 0;
    while (i < P.restaurants.length) {
      const row = P.restaurants.slice(i, i + 2);
      const hgt = r => 52 + (r.why ? D.paraH(r.why, cw - 32, { size: 9.4, lh: 13, max: 2 }) : 0) + (r.must_try ? 16 : 0) + (r.hours ? 15 : 0) + 8;
      const hh = Math.max(...row.map(hgt));
      if (y + hh > PH - 60) { footer(); D.page(C.paper); y = heading(70, `Taste of ${place.split(",")[0]}`, "Where to eat (continued)"); }
      row.forEach((r, j) => {
        const x = M + j * (cw + 14); D.rect(x, y, cw, hh, C.white, { r: 12, stroke: C.line });
        D.text(x + 16, y + 24, r.name, { size: 12.5, font: "B", color: C.ink, maxW: cw - 70 }); if (r.price) D.text(x + cw - 16, y + 24, r.price, { size: 11, font: "B", color: C.gold, align: "right", cs: 1 });
        D.text(x + 16, y + 39, [r.cuisine, r.area].filter(Boolean).join("  ·  "), { size: 7.5, font: "B", cs: 1.1, color: C.mut, upper: true, maxW: cw - 32 });
        let yy = y + 56; if (r.why) yy = D.para(x + 16, yy, r.why, cw - 32, { size: 9.4, lh: 13, max: 2, color: "#3d4750" });
        if (r.must_try) { const w0 = D.text(x + 16, yy + 4, "Must try ", { size: 9, font: "B", color: C.teal }); D.text(x + 16 + w0, yy + 4, r.must_try, { size: 9, color: C.ink, maxW: cw - 40 - w0 }); yy += 16; }
        if (r.hours) D.text(x + 16, yy + 4, "Hours  " + r.hours, { size: 8.5, color: C.mut, maxW: cw - 32 });
        D.link(x, y, cw, hh, h.gmap(r.name, place));
      });
      y += hh + 12; i += 2;
    }
    D.text(M, Math.min(y + 8, PH - 50), "Opening hours are typical. Please check before you go, especially on Fridays and public holidays.", { size: 8, font: "I", color: C.mut });
    footer();
  }

  // KNOW BEFORE YOU GO
  const NL = { weather: "Weather", dress: "What to wear", money: "Money & tipping", transport: "Getting around", etiquette: "Local etiquette", safety: "Safety", phrases: "Useful phrases" };
  const notes = Object.entries(P.notes || {}).filter(([, v]) => v);
  if (notes.length) {
    D.page(C.paper); y = heading(70, "Local know-how", "Know before you go");
    const cw = (PW - 2 * M - 24) / 2, colY = [y, y];
    notes.forEach(([k, v]) => { const hh = 26 + D.paraH(v, cw, { size: 10, lh: 14.5 }) + 18; const c = colY[0] <= colY[1] ? 0 : 1, x = M + c * (cw + 24); let yy = colY[c];
      D.text(x, yy + 8, NL[k] || k, { size: 7.5, font: "B", cs: 1.6, color: C.teal, upper: true }); D.line(x, yy + 15, x + cw, yy + 15, C.line); D.para(x, yy + 32, v, cw, { size: 10, lh: 14.5, color: C.ink }); colY[c] = yy + hh; });
    footer();
  }

  // PLAN & PACK
  D.page(C.paper); y = heading(70, "Checklist", "Plan & pack");
  const cw2 = (PW - 2 * M - 30) / 2; let ly = y, ry = y;
  D.text(M, ly, "BEFORE YOU GO", { size: 7.5, font: "B", cs: 1.6, color: C.teal }); ly += 18;
  for (const td of P.todos) { const lines = D.wrap(td.title, 9.8, "R", cw2 - 74); D.rect(M, ly - 9, 10, 10, null, { r: 2, stroke: "#9aa4ad", lw: 0.9 }); lines.slice(0, 2).forEach((l, i) => D.text(M + 18, ly + i * 13, l, { size: 9.8, color: C.ink })); D.text(M + cw2, ly, dateShort(td.due), { size: 8, font: "B", color: C.mut, align: "right" }); ly += Math.min(2, lines.length) * 13 + 9; }
  if (P.budget.length) { ly += 14; D.text(M, ly, `ROUGH BUDGET (${P.currency})`, { size: 7.5, font: "B", cs: 1.6, color: C.teal }); ly += 16;
    for (const b of P.budget) { D.text(M, ly, b.item, { size: 10, color: C.ink }); D.text(M + cw2, ly, b.amount.toLocaleString(), { size: 10, color: C.ink, align: "right" }); D.line(M, ly + 6, M + cw2, ly + 6, C.line); ly += 20; }
    D.rect(M, ly - 6, cw2, 24, C.navy, { r: 6 }); D.text(M + 10, ly + 10, "Total", { size: 10, font: "B", color: C.white }); D.text(M + cw2 - 10, ly + 10, `${P.currency} ${tot.toLocaleString()}`, { size: 10, font: "B", color: C.gold, align: "right" }); ly += 30;
    D.text(M, ly + 4, "An estimate from KAI, not live prices.", { size: 7.5, font: "I", color: C.mut }); }
  const rx = M + cw2 + 30; D.text(rx, ry, "PACKING LIST", { size: 7.5, font: "B", cs: 1.6, color: C.teal }); ry += 18;
  for (const it of P.packing) { if (ry > PH - 70) break; D.rect(rx, ry - 9, 10, 10, null, { r: 2, stroke: "#9aa4ad", lw: 0.9 }); D.text(rx + 18, ry, it, { size: 9.8, color: C.ink, maxW: cw2 - 18 }); ry += 19; }
  footer();

  // BACK COVER
  D.page(C.navy); D.circle(PW / 2, PH / 2 - 60, 260, C.teal, { a: 0.18 }); D.circle(PW / 2, PH / 2 - 60, 180, C.teal, { a: 0.16 });
  D.text(PW / 2, PH / 2 - 70, "Bon voyage", { size: 40, font: "B", color: C.white, align: "center", cs: -0.6 });
  D.rect(PW / 2 - 21, PH / 2 - 44, 42, 2.2, C.gold);
  D.text(PW / 2, PH / 2 - 14, place, { size: 13, color: C.gold, align: "center", cs: 1.2 });
  D.text(PW / 2, PH / 2 + 6, `${dateLong(t.start_day)} – ${dateLong(t.end_day)}`, { size: 9.5, color: C.white, align: "center", a: 0.75 });
  D.para(M + 40, PH - 150, "Suggestions by KAI, TaskerBay's assistant. Places, prices and opening hours change, so please confirm bookings and times before you travel. Photos: Wikipedia / Wikimedia Commons. Map data: © OpenStreetMap contributors.", PW - 2 * M - 80, { size: 8, color: C.white, a: 0.6, lh: 12 });
  D.text(PW / 2, PH - 70, "TASKERBAY", { size: 10, font: "B", color: C.white, cs: 3.4, align: "center" }); D.text(PW / 2, PH - 54, "taskerbay.com", { size: 8, color: C.gold, align: "center" }); D.link(PW / 2 - 50, PH - 64, 100, 14, "https://taskerbay.com");
  prog(97, "Saving");
  return D.output();
}
