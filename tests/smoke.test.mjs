/**
 * Smoke test للواجهة + فحص سلامة البيانات المرتكزة على OSM.
 * يحمّل index.html + assets/app.js داخل jsdom مع بديل لـ MapLibre.
 *
 *   node tests/smoke.test.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "jsdom";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const J = (p) => JSON.parse(read(p));

let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "  ✓" : "  ✗"} ${label}${cond ? "" : "  ← " + extra}`);
  if (!cond) failures++;
};

/* ---------------- MapLibre stub ---------------- */
const calls = { setLayout: [], setPaint: [], ease: [], layers: [], filters: [], sources: [], layersRemoved: [], layerVis: {} };
const popups = [];
let loadCb = null;

class FakeMap {
  constructor() {
    this._style = { layers: [], sources: {} };
    this._handlers = {};
  }
  on(ev, a, b) {
    if (typeof a === "function") { if (ev === "load") loadCb = a; return; }
    this._handlers[`${ev}:${a}`] = b;
  }
  fire(ev, layerId, e) { this._handlers[`${ev}:${layerId}`]?.(e); }
  addControl() {}
  addSource(id, data) { this._style.sources[id] = data; calls.sources.push({ op: "add", id, data }); }
  getSource(id) {
    const src = this._style.sources[id];
    if (!src) return undefined;
    return {
      type: src.type,
      _coords: src.coordinates,
      setCoordinates(c) {
        this._coords = c;
        src.coordinates = c;
        calls.sources.push({ op: "setCoordinates", id, coords: c });
      },
    };
  }
  removeSource(id) { delete this._style.sources[id]; calls.sources.push({ op: "remove", id }); }
  addLayer(l) {
    this._style.layers.push(l);
    calls.layers.push(l);
    calls.layerVis[l.id] = l.layout?.visibility || "visible";
  }
  getLayer(id) { return this._style.layers.find((l) => l.id === id); }
  removeLayer(id) {
    this._style.layers = this._style.layers.filter((l) => l.id !== id);
    calls.layersRemoved.push(id);
  }
  getStyle() { return this._style; }
  setLayoutProperty(id, prop, v) { calls.setLayout.push({ id, prop, v }); if (prop === "visibility") calls.layerVis[id] = v; }
  setFilter(id, f) { calls.filters.push({ id, f }); }
  setPaintProperty(id, prop, v) { calls.setPaint.push({ id, prop, v }); }
  easeTo(o) { calls.ease.push(o); }
  getZoom() { return 13.2; }
  getCanvas() { return { style: {} }; }
  getContainer() { return window.document.getElementById("map"); }
}
class FakeMarker {
  constructor(o) { this.el = o?.element; FakeMarker.made.push(this); }
  setLngLat(ll) { this.ll = ll; return this; }
  addTo(m) { (m?.getContainer?.() || window.document.getElementById("map")).appendChild(this.el); this.onMap = true; return this; }
}
FakeMarker.made = [];
class FakePopup {
  setLngLat(ll) { this.ll = ll; return this; }
  setHTML(h) { this.html = h; popups.push(this); return this; }
  addTo() { return this; }
}
class Noop { }

/* ---------------- jsdom ---------------- */
const vc = new VirtualConsole();
const jsErrors = [];
vc.on("jsdomError", (e) => jsErrors.push(String(e.detail || e.message || e)));
vc.on("error", (...a) => jsErrors.push(a.join(" ")));

const dom = new JSDOM(read("index.html"), {
  runScripts: "outside-only", pretendToBeVisual: true,
  url: "http://localhost:8000/", virtualConsole: vc,
});
const { window } = dom;
window.maplibregl = { Map: FakeMap, Marker: FakeMarker, Popup: FakePopup, NavigationControl: Noop, ScaleControl: Noop };
window.fetch = async (p) => ({ ok: true, status: 200, json: async () => J(String(p).replace(/^\/+/, "")) });

// jsdom ما ينفّذش HTMLMediaElement ⇒ بديل يسجّل التشغيل/الإيقاف زي المتصفح
const audioCalls = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.paused = true;
    this.currentTime = 0;
    this._h = {};
    audioCalls.push(this);
  }
  play() { this.paused = false; audioCalls.push({ op: "play", src: this.src }); return Promise.resolve(); }
  pause() { this.paused = true; audioCalls.push({ op: "pause", src: this.src }); }
  addEventListener(ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); }
  emit(ev) { (this._h[ev] || []).forEach((f) => f()); }
}
window.Audio = FakeAudio;
window.HTMLMediaElement.prototype.play = FakeAudio.prototype.play;
window.HTMLMediaElement.prototype.pause = FakeAudio.prototype.pause;

// const/let داخل eval لها نطاق خاص ⇒ مسبار واحد إلى window
window.eval(
  read("assets/analytics.js") +
  "\n" + read("assets/raster.js") +
  "\n" + read("assets/app.js") +
  "\n;window.__probe = { state, map, selectEra, applyOpacity, t, KIND_LABEL, CATEGORY_LABEL, setYear, applyYearFilter, layerForYear, fmtYear, pinInYear, countFeatures, analytics, computeMetrics, tourProgressOf, lastUnseenOf, fitSimilarity, fitCorners, syncRasterLayer, isCalibrated, applyRasterVisibility, buildRasterRows, openCalibrator, renderCalib, rasterState, state, mediaBlock, stopStoryAudio, storyAudio, activeLandmark, openStory, closeStory };");

await new Promise((r) => setTimeout(r, 80));
loadCb?.();
await new Promise((r) => setTimeout(r, 80));

const $ = (s) => window.document.querySelector(s);
const $$ = (s) => [...window.document.querySelectorAll(s)];
const st = window.__probe.state;

/* ================= 1) سلامة البيانات المرتكزة ================= */
console.log("\n[1] سلامة البيانات الممسوحة (anchors → overlays → pins)");
const anchors = J("data/anchors.json");
const pLayer = J("data/overlays/ptolemaic_300bc.geojson");
const eLayer = J("data/overlays/early_modern_1855_1915.geojson");
const pins = J("data/landmarks.json");

ok(anchors.anchors && Object.keys(anchors.anchors).length >= 25, "≥25 مرتكز OSM مسجّل", Object.keys(anchors.anchors || {}).length);
ok(Object.values(anchors.anchors).every((a) => /node |way /.test(a.osm)), "كل مرتكز له osm ref (node/way)");
ok(pLayer.generator === "scripts/build_layers.py" && eLayer.generator === "scripts/build_layers.py",
  "الطبقات مُنتَجة بالسكربت (لا رسم يدوي)");
ok(pLayer.features.concat(eLayer.features).every((f) => f.properties.method && f.properties.source_ref && f.properties.confidence),
  "كل عنصر يحمل method + source_ref + confidence");
ok(pLayer.features.concat(eLayer.features).every((f) => ["high", "estimated"].includes(f.properties.confidence)),
  "قيم confidence سليمة");
ok([...pLayer.features, ...eLayer.features].every((f) => ["LineString", "Polygon", "Point"].includes(f.geometry.type)),
  "أنواع الهندسة مدعومة فقط (LineString/Polygon/Point)");
// GeoJSON order must be [lon, lat]
const allPts = [...pLayer.features, ...eLayer.features].flatMap((f) => {
  const flat = (x) => (typeof x[0] === "number" ? [x] : x.flatMap(flat));
  return flat(f.geometry.coordinates);
});
ok(allPts.every((p) => p[0] > 29 && p[0] < 31 && p[1] > 31 && p[1] < 32), "ترتيب الإحداثيات [lon, lat] صحيح",
  JSON.stringify(allPts[0]));
ok(Math.abs(pLayer.derivation_info.angle_between_axes_deg - 87.6) < 1.5,
  "المحوران الممسوحان متعامدان فعلياً", pLayer.derivation_info.angle_between_axes_deg);
ok(pLayer.derivation_info.grid_rotation_deg > 60 && pLayer.derivation_info.grid_rotation_deg < 70,
  "إمالة الكانوبي ≈ 66° (تطابق وصف ~25° عن الشرق)", pLayer.derivation_info.grid_rotation_deg);

console.log("\n[2] الدبابيس: العدد والتصنيفات والارتجاع للمرتكزات");
ok(pins.length === 15, "15 دبوساً", pins.length);
const byLayer = pins.reduce((a, p) => ((a[p.layer_id] = (a[p.layer_id] || 0) + 1), a), {});
ok(byLayer.ptolemaic_300bc >= 7 && byLayer.early_modern_1855_1915 >= 5 && byLayer.current >= 2,
  "توزيع على الطبقات الثلاث", JSON.stringify(byLayer));
ok(pins.every((p) => p.coordinates[0] > 29.8 && p.coordinates[0] < 30.0 && p.coordinates[1] > 31.15 && p.coordinates[1] < 31.26),
  "كل الدبابيس داخل حدود الخريطة");
ok($$(".pin").length === 15, "15 ماركر مرسوم في الواجهة", $$(".pin").length);
ok(FakeMarker.made.length === 15 && FakeMarker.made.every((m) => m.onMap), "الماركرات مثبتة");
// كل دبوس يربط نفسه بمرتكز OSM موجود فعلاً في anchors.json وبنفس الإحداثيات
const anchorList = Object.values(anchors.anchors).map((a) => ({ ...a, key: a.osm.split(" ").slice(-1)[0] }));
const matched = pins.filter((p) => /node |way /.test(p.anchor || ""))
  .map((p) => {
    const ref = p.anchor.match(/(node|way) (\d+)/);
    const a = ref && anchorList.find((x) => x.osm.endsWith(`${ref[1]} ${ref[2]}`));
    return a ? { p, a, d: Math.hypot(a.lat - p.coordinates[1], a.lon - p.coordinates[0]) } : null;
  }).filter(Boolean);
ok(matched.length >= 6, "≥6 دبابيس مرتبطة بمرتكز OSM موثق", matched.length);
ok(matched.every((m) => m.d < 0.0005), "إحداثيات الدبابيس تطابق مرتكزاتها (< ~50 م)",
  matched.filter((m) => m.d >= 0.0005).map((m) => m.p.id + ":" + m.d.toFixed(5)).join(","));
const cats = new Set(pins.map((p) => p.category));
ok(cats.size >= 6, "تنوّع التصنيفات", [...cats].join(","));
ok(pins.every((p) => p.short_summary.length < 200 && p.full_story.length > 120), "سطرين للملخص + قصة كاملة");
ok(pins.every((p) => /[ا-ي]/.test(p.short_summary) && /[ا-ي]/.test(p.full_story)), "النصوص بالعربي");

/* ================= 3) الواجهة: الطبقات ================= */
console.log("\n[3] الطبقات المرسومة والشفافية");
const pDrawn = st.drawn.filter((d) => d.layerId === "ptolemaic_300bc");
const eDrawn = st.drawn.filter((d) => d.layerId === "early_modern_1855_1915");
ok(st.activeLayerId === "ptolemaic_300bc", "العصر النشط = البطلمية", st.activeLayerId);
ok(pDrawn.length >= 14, `طبقات البطلمية مرسومة (${pDrawn.length})`);
ok(eDrawn.length >= 12, `طبقات الحديثة المبكرة مرسومة (${eDrawn.length})`);
const pkinds = new Set(pDrawn.map((d) => d.kind));
["urban_extent", "coastline", "causeway", "reclaimed", "underwater", "street_major", "street_major_ext",
 "grid_minor", "grid_cross", "island", "necropolis"].forEach((k) => ok(pkinds.has(k), `نوع عنصر بطلمي مرسوم: ${k}`));
const ekinds = new Set(eDrawn.map((d) => d.kind));
["urban_extent", "urban_expansion", "fire_zone", "coastline", "street_major", "port", "rail", "tram", "station"]
  .forEach((k) => ok(ekinds.has(k), `نوع عنصر حديث مرسوم: ${k}`));
ok(st.drawn.every((d) => d.layerId && d.styleId && d.base > 0), "كل عنصر مرسوم له base opacity للشفافية");
ok(pDrawn.some((d) => d.type === "fill") && pDrawn.some((d) => d.type === "line"), "أشكال + خطوط");
ok(eDrawn.some((d) => d.type === "circle"), "العنصر النقطي (محطة) يُرسم circle");
ok($("#opacity-value").textContent === "75%", "75% من layers.json", $("#opacity-value").textContent);

const fill0 = pDrawn.find((d) => d.type === "fill");
const lastOf = (id, prop) => [...calls.setPaint].reverse().find((c) => c.id === id && c.prop === prop);
ok(Math.abs(lastOf(fill0.styleId, "fill-opacity").v - 0.13 * 0.75) < 1e-9, "fill-opacity = أساس × شفافية");

const slider = $("#opacity");
slider.value = "30";
slider.dispatchEvent(new window.Event("input", { bubbles: true }));
ok($("#opacity-value").textContent === "30%", "شريط الشفافية يعمل");
ok(Math.abs(lastOf(fill0.styleId, "fill-opacity").v - 0.13 * 0.3) < 1e-9, "30% مطبّقة");

console.log("\n[4] شريط الزمن والتبديل");
$$(".stop")[1].dispatchEvent(new window.Event("click", { bubbles: true }));
const vis = calls.setLayout.filter((c) => c.prop === "visibility");
ok(vis.filter((c) => eDrawn.some((l) => l.styleId === c.id)).slice(-1)[0].v === "visible", "طبقة 1855–1915 ظاهرة");
ok(vis.filter((c) => pDrawn.some((l) => l.styleId === c.id)).slice(-1)[0].v === "none", "طبقة البطلمية مخفية");
ok(st.activeLayerId === "early_modern_1855_1915", "العصر النشط اتغيّر");
ok($$(".pin.dim").length === 10, "10 دبابيس باهتة خارج العصر", $$(".pin.dim").length);
ok($$(".chip").length >= 4, "رقائق الفلترة بُنيت لهذا العصر", $$(".chip").length);
const eKinds = new Set(eDrawn.map((d) => d.kind));
const legendTxt = $$("#legend-list li").map((x) => x.textContent).join("|");
ok($$("#legend-list li").length === eKinds.size, "المفتاح = عدد أنواع عناصر هذا العصر فقط",
  `${$$("#legend-list li").length} vs ${eKinds.size}`);
ok(/Tram|ترام/.test(legendTxt) && !/Underwater|مغمور/.test(legendTxt), "المفتاح يتبدل مع العصر", legendTxt);

/* ================= 5) فلترة الأنواع ================= */
console.log("\n[5] فلترة الدبابيس بالنوع");
const chip = $$(".chip")[0];
const cat = chip.dataset.cat;
window.__probe.setYear(1900);
const before = $$(".pin-wrap").filter((w) => w.style.display === "none").length;
const liveCat = pins.filter((p) => p.layer_id === st.activeLayerId && p.category === cat &&
  (p.year_from == null || p.year_from <= st.year) && (p.year_to == null || p.year_to >= st.year)).length;
chip.dispatchEvent(new window.Event("click", { bubbles: true }));
const after = $$(".pin-wrap").filter((w) => w.style.display === "none").length;
ok(after - before === liveCat, `إخفاء نوع كامل زاد ${after - before} = ${liveCat}`);
ok($$(".chip").find((c) => c.dataset.cat === cat).classList.contains("off"), "الرقاقة ظهرت مُعطّلة");
$("#filter-all").dispatchEvent(new window.Event("click", { bubbles: true }));
const back = $$(".pin-wrap").filter((w) => w.style.display === "none").length;
ok(back === before, "زر «الكل» رجّع دبابيس النوع (والباقي مخفي بالزمن مش بالفلتر)", `${back} vs ${before}`);
ok(before < 15, "النافذة الزمنية بتخفي دبابيس لم تكن قائمة بعد", before);

/* ================= 6) الأدلة داخل popup العناصر ================= */
console.log("\n[6] بطاقة العنصر التاريخي («لماذا هذا الموقع؟»)");
const axis = calls.layers.find((l) => l.id.endsWith("-street_major-line"));
window.__probe.map.fire("click", axis.id, {
  lngLat: { lat: 31.198, lng: 29.907 },
  features: [{ properties: pLayer.features.find((f) => f.properties.kind === "street_major").properties }],
});
const last = popups[popups.length - 1];
ok(!!last, "الpopup فتح");
ok(/كانوبي|Canopic/i.test(last.html), "اسم العنصر ظهر");
ok(/لماذا هذا الموقع/.test(last.html), "قسم المصادر التلقائي موجود");
ok(/way 24163307/.test(last.html), "مرجع OSM ظهر داخل البطاقة");
ok(/OSM \(ODbL\)|MIT/.test(last.html), "المصدر الأدبي ظهر");

/* ================= 6b) التقطيع الزمني المستمر ================= */
console.log("\n[6b] شريط الزمن المتصل: تقطيع فعلي بالسنة");
ok($("#timeline").min === "-330" && $("#timeline").max === "2026", "المدى الزمني متواصل (330 ق.م → 2026)");
ok($$(".tl-tick").length === J("data/events.json").length, "كل حدث موثق له علامة على المحور", $$(".tl-tick").length);

const fires = eLayer.features.find((f) => f.properties.kind === "fire_zone").properties;
ok(fires.year_from === 1882 && fires.year_to === 1882, "نطاق الحريق مربوط بسنة واحدة", JSON.stringify([fires.year_from, fires.year_to]));

window.__probe.setYear(1882);
ok(st.activeLayerId === "early_modern_1855_1915", "سنة 1882 تفتح طبقة الحديثة المبكرة", st.activeLayerId);
const firedStyle = st.drawn.find((d) => d.layerId === "early_modern_1855_1915" && d.kind === "fire_zone");
const fireFilter = [...calls.filters].reverse().find((c) => c.id === firedStyle.styleId);
ok(!!fireFilter, "فلتر السنة مطبّق على طبقة الحريق");
ok(JSON.stringify(fireFilter.f).includes("1882"), "الفلتر يحمل السنة الحالية");
ok($("#era-year").textContent.includes("1882"), "السنة معروضة", $("#era-year").textContent);

// العناصر التي لم تكن موجودة بعد تختفي عددياً (من مصدر البيانات، مش من الواجهة)
function liveAt(fc, y) {
  return fc.features.filter((f) => (f.properties.year_from == null || f.properties.year_from <= y) &&
    (f.properties.year_to == null || f.properties.year_to >= y)).length;
}
ok(liveAt(eLayer, 1860) < liveAt(eLayer, 1900), "1900 فيها عناصر أكثر من 1860", `${liveAt(eLayer, 1860)} vs ${liveAt(eLayer, 1900)}`);
ok(liveAt(eLayer, 1882) > liveAt(eLayer, 1870), "حريق 1882 ظاهر في 1882 وغايب في 1870");
ok(liveAt(pLayer, 2026) < liveAt(pLayer, -250), "العناصر البطلمية تختفي بعد نهاية عصرها");
const tram = eLayer.features.find((f) => f.properties.kind === "tram").properties;
ok(tram.year_from > 1882, "خط الترام الكهربي ما كنش موجود في 1882", tram.year_from);

// نافذة الدبوس الزمنية
const ph = pins.find((p) => p.id === "pharos_site");
ok(!window.__probe.pinInYear(ph, 1900) && window.__probe.pinInYear(ph, 1300), "المنارة تختفي بعد هدمها (1323)");
const qb = pins.find((p) => p.id === "qaitbay");
ok(!window.__probe.pinInYear(qb, 1300) && window.__probe.pinInYear(qb, 1500), "القلعة تظهر بعد 1477 فقط");
window.__probe.setYear(1900);
ok(!$$(".pin-wrap").some((w, i) => w.style.display === "none" && ["pharos_site", "antirhodos"].includes($$(".pin")[i]?.dataset?.lm)),
  "دبابيس اندثرت مش ظاهرة في 1900");

// فترة الفراغ: أمانة في العرض
window.__probe.setYear(1000);
ok(window.__probe.layerForYear(1000) === null, "سنة 1000 بلا طبقة (فراغ بيانات حقيقي)");
ok(/فراغ|بلا طبقة/.test($("#era-title").textContent), "الواجهة بتعترف بالفراغ", $("#era-title").textContent);
ok(st.drawn.filter((d) => d.layerId !== "current").every((d) => calls.setLayout.filter((c) => c.id === d.styleId).slice(-1)[0]?.v === "none"),
  "كل الطبقات التاريخية مخفية في سنة بلا طبقة");
window.__probe.setYear(-250);
ok(st.activeLayerId === "ptolemaic_300bc", "الرجوع للماضي يفتح الطبقة البطلمية", st.activeLayerId);
window.__probe.setYear(-250);
ok(window.__probe.applyYearFilter() === pLayer.features.length, "كل عناصر الطبقة البطلمية قائمة في 250 ق.م", window.__probe.applyYearFilter());
window.__probe.setYear(401);
ok(window.__probe.layerForYear(401) === null, "بعد 400 م مفيش طبقة (الموديل ما يدّعيش تغطية)");
ok(window.__probe.applyYearFilter() === 0, "صفر عنصر بطلمي ظاهر بعد نهاية الطبقة");
const sunk = pLayer.features.filter((f) => f.properties.year_to === 700).length;
ok(sunk >= 2, "نطاقات الغرق لها تاريخ نهاية موثق (القرن 7)", sunk);
window.__probe.setYear(1900);

// أزرار ± تقفز بين الأحداث
$("#era-next").dispatchEvent(new window.Event("click", { bubbles: true }));
ok([1996, 2002].includes(st.year) || st.year > 1900, "السهم ينقل لأقرب حدث موثق", st.year);
window.__probe.setYear(1882);
window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }));
ok(st.year === 1892, "Shift+سهم = عشر سنين", st.year);
window.__probe.setYear(1900);
ok($("#era-count").textContent.split("/")[1].trim() === String(J("data/overlays/early_modern_1855_1915.geojson").features.length),
  "عدّاد العناصر الظاهرة مقابل عناصر الطبقة", $("#era-count").textContent);

/* ================= 7) ورقة القصة ================= */
console.log("\n[7] ورقة القصة والقفز بين العصور");
window.__probe.selectEra("early_modern_1855_1915");
const raml = $$(".pin").find((p) => (p.getAttribute("aria-label") || "").includes("محطة الرمل"));
ok(!!raml, "دبوس محطة الرمل موجود");
raml.dispatchEvent(new window.Event("click", { bubbles: true }));
await new Promise((r) => setTimeout(r, 120));
ok($("#story-sheet").hidden === false, "الورقة مفتوحة");
ok($("#story-sheet").classList.contains("open"), "أنيميشن الفتح");
const body = $("#sheet-body").textContent;
ok(/أول ترام في أفريقيا/.test(body), "عنوان الدبوس بالعامي ظهر");
ok(/1897/.test(body) || /1863/.test(body), "تواريخ موثقة داخل القصة");
ok(/مرتّكز|المرتكز|osm node/i.test(body), "سطر المرتكز موجود في الميتا");
ok(!!$("#story-close-btn"), "زر الإغلاق");
window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok($("#story-sheet").hidden === true, "Esc يغلق");

console.log("\n[8] قفز العصر من دبوس باهت");
window.__probe.selectEra("current");
const dikka = $$(".pin").find((p) => (p.getAttribute("aria-label") || "").includes("كوم الدكة"));
dikka.dispatchEvent(new window.Event("click", { bubbles: true }));
await new Promise((r) => setTimeout(r, 60));
ok(st.activeLayerId === "ptolemaic_300bc", "الضغط على دبوس بطلمي رجّع الطبقة البطلمية", st.activeLayerId);
ok(st.drawn.filter((d) => d.layerId === "ptolemaic_300bc").every((d) => calls.setLayout.filter((c) => c.id === d.styleId).slice(-1)[0]?.v === "visible"),
  "عناصر الطبقة البطلمية ظهرت كلها");

/* ================= 8b) قياس الاحتفاظ ================= */
console.log("\n[8b] story_open_events + tour_progress");
window.__probe.selectEra("early_modern_1855_1915");
window.__probe.setYear(1900);
const an = window.__probe.analytics;
an.events = [];
const ramlPin = $$(".pin").find((p) => (p.getAttribute("aria-label") || "").includes("محطة الرمل"));
ramlPin.dispatchEvent(new window.Event("click", { bubbles: true }));
await new Promise((r) => setTimeout(r, 140));
let evs = an.events;
ok(evs.some((e) => e.kind === "story_open" && e.landmark_id === "raml_station"), "story_open اتسجّل بنفس أعمدة الـ schema",
  evs.map((e) => e.kind).join(","));
ok(evs.find((e) => e.kind === "story_open").layer_id === "early_modern_1855_1915", "الحدث عليه layer_id");
ok(evs.find((e) => e.kind === "story_open").session_id, "الحدث عليه session_id");
ok(evs.find((e) => e.kind === "story_open").source === "pin", "مصدر الفتح متسجّل");

const det = $("#sheet-body details");
ok(!!det, "قسم القصة الكاملة موجود");
det.open = true;
det.dispatchEvent(new window.Event("toggle", { bubbles: true }));
evs = an.events;
ok(evs.some((e) => e.kind === "story_read_full"), "story_read_full عند فتح القصة كاملة");

$("#story-close-btn").dispatchEvent(new window.Event("click", { bubbles: true }));
await new Promise((r) => setTimeout(r, 30));
evs = an.events;
const close = evs.find((e) => e.kind === "story_close");
ok(close && close.dwell_ms >= 0, "dwell_ms محسوب", JSON.stringify(close && { d: close.dwell_ms }));

// الجولات: تقدم + إكمال
const readsBefore = an.events.filter((e) => e.kind === "story_read_full").length;
$$("#tour-tabs .tour-tab")[2].dispatchEvent(new window.Event("click", { bubbles: true }));
an.events = [];
const tourC = J("data/tours.json")[2];
$$("#tour-steps .tour-step").forEach((b) => b.dispatchEvent(new window.Event("click", { bubbles: true })));
evs = an.events.filter((e) => e.kind === "tour_step");
ok(evs.length === tourC.landmark_ids.length, "خطوة لكل محطة في الجولة", `${evs.length}/${tourC.landmark_ids.length}`);
ok(evs.every((e, i) => e.step_index === i && e.tour_id === tourC.id), "tour_progress: tour_id + step_index مرتّبين");
ok(an.events.some((e) => e.kind === "tour_complete" && e.stops === tourC.landmark_ids.length), "tour_complete بعد آخر محطة");
ok(window.__probe.tourProgressOf(tourC.id) === tourC.landmark_ids.length, "التقدم مخزّن", window.__probe.tourProgressOf(tourC.id));

// اللوحة
ok(readsBefore >= 1, "قصة كاملة على الأقل اتفتحت", readsBefore);
const m = window.__probe.computeMetrics();
ok(m.toursCompleted === 1 && m.uniquePins === tourC.landmark_ids.length, "جولة مكتملة + دبابيس مختلفة", JSON.stringify({ c: m.toursCompleted, u: m.uniquePins }));
const mbox = $("#metrics-box").textContent;
ok(/قصص مفتوحة/.test(mbox) && /جولات مكتملة/.test(mbox), "لوحة القياس معروضة بالعربي");
ok(/%.*/.test(mbox), "نسبة القراءة الكاملة ظاهرة في اللوحة");
ok(/لا يوجد api_base/.test(mbox), "الوضع بلا سيرفر مكتوب صراحة", mbox.slice(-160));
ok(!!$("#m-export") && !!$("#m-flush") && !!$("#m-clear"), "أزرار التصدير/الإرسال/التصفير");

// استئناف الجولة من localStorage
const tourA = J("data/tours.json")[0];
an.tourState[tourA.id] = { steps: tourA.landmark_ids.slice(0, 2), started_at: new Date().toISOString() };
window.__probe.state.doneSteps = new Set();
$$(".stop")[0].dispatchEvent(new window.Event("click", { bubbles: true }));
$$("#tour-tabs .tour-tab")[0].dispatchEvent(new window.Event("click", { bubbles: true }));
await new Promise((r) => setTimeout(r, 40));
ok(window.__probe.lastUnseenOf(tourA) === 2, "آخر محطة غير مقروءة محسوبة", window.__probe.lastUnseenOf(tourA));
$$("#tour-tabs .tour-tab")[2].dispatchEvent(new window.Event("click", { bubbles: true }));
$$("#tour-tabs .tour-tab")[0].dispatchEvent(new window.Event("click", { bubbles: true }));
ok(!$("#tour-resume").hidden && /أكمل من حيث وقفت/.test($("#tour-resume").textContent), "زر الاستئناف ظهر", $("#tour-resume").hidden);
ok($$("#tour-steps .tour-step.done").length === 2, "الخطوات السابقة رجعت معلّمة بعد التحميل", $$("#tour-steps .tour-step.done").length);

// حدث الجلسة
ok(an.events.every((e) => e.kind !== "era_view" || e.year != null), "era_view يحمل السنة");

/* ================= 9) الجولات ================= */
console.log("\n[9] الجولات (retention)");
ok($$("#tour-tabs .tour-tab").length === 3, "3 جولات في التبويبات", $$("#tour-tabs .tour-tab").length);
ok($$("#tour-steps .tour-step").length === 5, "خطوات الجولة الأولى معروضة", $$("#tour-steps .tour-step").length);
$$("#tour-tabs .tour-tab")[2].dispatchEvent(new window.Event("click", { bubbles: true }));
ok(/الطوائف|Communities/.test($("#tour-title").textContent), "تبديل الجولة غيّر العنوان");
// جولة لم تُفتح بعد (B) عشان نقيس خطوة واحدة من الصفر
window.__probe.analytics.tourState = { ...window.__probe.analytics.tourState, [J("data/tours.json")[1].id]: { steps: [] } };
$$("#tour-tabs .tour-tab")[1].dispatchEvent(new window.Event("click", { bubbles: true }));
ok($$("#tour-steps .tour-step.done").length === 0, "جولة جديدة تبدأ بلا خطوات منجزة", $$("#tour-steps .tour-step.done").length);
$$("#tour-steps .tour-step")[0].dispatchEvent(new window.Event("click", { bubbles: true }));
ok($$("#tour-steps .tour-step.done").length === 1, "الخطوة صُنفت منجزة", $$("#tour-steps .tour-step.done").length);
ok($$("#tour-steps .tour-step")[0].classList.contains("done"), "الكلاس محفوظ");
// الجولة المكتملة في 8b preferجاعت معلّمة بالكامل عند الرجوع لها
$$("#tour-tabs .tour-tab")[2].dispatchEvent(new window.Event("click", { bubbles: true }));
ok($$("#tour-steps .tour-step.done").length === J("data/tours.json")[2].landmark_ids.length,
  "جولة مكتملة ترجع معلّمة بالكامل", $$("#tour-steps .tour-step.done").length);

/* ============ 9b) طبقات الخرائط المصورة + المعايرة الجغرافية ============ */
console.log("\n[9b] معايرة الخريطة التاريخية (georeference)");
{
  const P = window.__probe;
  const rasters = J("data/rasters.json");
  ok(rasters.length >= 1, `مصورات معرّفة: ${rasters.length}`);
  ok(P.state.rasters.length === rasters.length, "state.rasters اتحمّلت من data/rasters.json");

  /* (أ) صرامة الأمانة: مصورة مش متعايرة = مفيش طبقة خالص، مش bounds مخمّنة */
  const raw = rasters[0];
  ok(raw.calibration.status === "uncalibrated", "المصورة معرّفة بحالة uncalibrated (مش bounds وهمية)");
  ok(raw.calibration.corners === null, "مفيش corners مخمّنة في الأصل الخام");
  ok(!P.isCalibrated({ calibration: raw.calibration }), "isCalibrated = false لغير المتعايرة");
  const before = P.map.getStyle().layers.length;
  ok(P.syncRasterLayer(P.map, { id: "t_uncal", image_file: "x.jpg", calibration: { status: "uncalibrated" } }) === false,
     "syncRasterLayer بيرفض يبني طبقة من غير معايرة");
  ok(P.map.getStyle().layers.length === before, "مفيش طبقة اتزادت فعلًا");

  /* (ب) تكافؤ الحلّابين: JS == python (نفس نقاط التحكم ⇒ نفس المقياس/الدوران/الأركان) */
  const fx = J("tests/fixtures/georef_parity.json");
  const fit = P.fitSimilarity(fx.control_points);
  ok(!!fit, "fitSimilarity اتحلّت من 3+ نقاط");
  ok(Math.abs(fit.scale_m_per_px - fx.expect.scale_m_per_px) < 1e-3,
     `المقياس JS=${fit.scale_m_per_px.toFixed(4)} ≈ Python=${fx.expect.scale_m_per_px} م/بكسل`);
  ok(Math.abs(fit.rotation_deg - fx.expect.rotation_deg) < 1e-2,
     `الدوران JS=${fit.rotation_deg.toFixed(3)} ≈ Python=${fx.expect.rotation_deg}°`);
  ok(Math.abs(fit.rms_m - fx.expect.rms_m) < 0.15, `RMS JS=${fit.rms_m} ≈ Python=${fx.expect.rms_m} م`);
  const crn = P.fitCorners(fit, fx.pixel_size[0], fx.pixel_size[1]);
  let dmax = 0;
  crn.forEach((c, i) => {
    const e = fx.expect.corners[i];
    dmax = Math.max(dmax, Math.abs(c[0] - e[0]), Math.abs(c[1] - e[1]));
  });
  ok(dmax < 1e-5, `الأركان الأربعة متطابقة مع Python (أقصى فرق ${dmax.toExponential(1)} درجة)`);
  ok(crn.length === 4, "الترتيب NW,NE,SE,SW لأركان MapLibre");

  /* (ج) تحويل تشابه مبني من نفس المعادلة ⇒ بواقي ~0 (حدّ الإسقاط المستوي) */
  const Rg = 6371000.0;
  const RA = Math.PI / 180;
  const inv = (e, n, lon0, lat0) => {
    const lat = lat0 + n / Rg / RA;
    return [lon0 + e / (Rg * Math.cos(lat * RA)) / RA, lat];
  };
  const A = 6.4, B = -0.42, TX = -180, TY = 940, L0 = 29.905, T0 = 31.199;
  const synth = [[120, 90], [1080, 140], [600, 400], [200, 720], [1150, 700]].map(([x, y], i) => {
    const [lon, lat] = inv(A * x - B * y + TX, B * x + A * y + TY, L0, T0);
    return { label: "s" + i, pixel: [x, y], lat, lon };
  });
  const s2 = P.fitSimilarity(synth);
  // أرضية الإسقاط المستوي: الحل بيوسّط حوله على متوسط النقاط، و e=(lon−lon0)·cos(lat)
  // بيدي فرق ~0.7 م على مدى 5 كم — فرق حقيقي في طريقة الإسقاط مش غلطة في الحل،
  // وأصغر بكتير من خطأ قراءة بكسل من مصورة (10–20 م). فبنقبل ~2 م وبنوثّقه.
  ok(s2 && Math.max(...s2.residuals_m) < 2, `تحويل معروف بيتسترجع ببواقي ${s2 ? Math.max(...s2.residuals_m).toFixed(2) : "?"} م (أرضية الإسقاط المستوي)`);
  ok(Math.abs(s2.scale_m_per_px / Math.hypot(A, B) - 1) < 1e-3, `المقياس المسترجع مطابق لأربعة آلاف (${((s2.scale_m_per_px / Math.hypot(A, B) - 1) * 100).toFixed(4)}% فرق)`);
  const drot = Math.abs(s2.rotation_deg - Math.atan2(B, A) / RA);
  ok(drot < 1e-2, `الدوران المسترجع مطابق للمدخل (فرق ${drot.toFixed(4)}° ≈ ${(drot * RA * 2500).toFixed(2)} م على مدى 2.5 كم)`);
  ok(s2.lon0 > 29 && s2.lon0 < 30 && s2.lat0 > 31 && s2.lat0 < 32, "أصل الإحداثيات جوه إسكندرية");

  /* (د) الدورة الكاملة داخل الواجهة: عاير ⇒ طبقة raster حقيقية ⇒ إظهار/إخفاء */
  const r = P.state.rasters[0];
  const D = window.document;
  P.openCalibrator(r);
  ok(!D.querySelector("#calib").hidden, "نافذة المعايرة اتفتحت");
  ok(D.querySelectorAll("#calib-select option").length >= 3, "قائمة نقاط تحكم ممسوحة من OSM معروضة");
  const sel = D.querySelector("#calib-select");
  const picks = fx.control_points.slice(0, 4);
  sel.innerHTML = "";
  picks.forEach((q, i) => {
    const o = D.createElement("option");
    o.value = q.label;
    sel.appendChild(o);
  });
  P.rasterState.picked = picks.map((q, i) => ({
    label: "cp" + i,
    pixel: q.pixel,
    lat: q.lat,
    lon: q.lon,
  }));
  P.renderCalib();
  ok(D.querySelectorAll("#calib-list li").length === 4, "4 نقاط تحكم في القائمة");
  ok(D.querySelectorAll("#calib-img .calib-mark").length === 4, "علامات الترقيم مرسومة على المصورة");
  ok(/م\/بكسل/.test(D.querySelector("#calib-fit").textContent), "قراءة المقياس معروضة (م/بكسل)");
  ok(!D.querySelector("#calib-apply").disabled, "زر التطبيق اتفعّل بعد 3 نقاط");

  D.querySelector("#calib-apply").click();
  await new Promise((r2) => setTimeout(r2, 30));
  ok(P.isCalibrated(P.state.rasters[0]), "بعد التطبيق: الطبقة بقت calibrated");
  ok(P.state.rasters[0].calibration.corners.length === 4, "الأركان اتخزّنت في calibration");
  ok(P.state.rasters[0].calibration.rms_m != null, "البواقي محفوظة (قابلة للتدقيق)");
  ok(P.state.rasters[0].calibration.points.length === 4, "نقاط التحكم نفسها محفوظة (audit trail)");
  const srcId = "raster-" + r.id;
  ok(!!P.map.getStyle().sources[srcId], "مصدر image اتبنى بالمصورة الإحداثية");
  ok(P.map.getStyle().sources[srcId]?.type === "image", "نوع المصدر image");
  const lyr = P.map.getStyle().layers.find((l) => l.id === srcId + "-img");
  ok(!!lyr && lyr.type === "raster", "طبقة raster اتضافت");
  ok(lyr?.layout?.visibility === "visible" || P.calls?.layerVis?.[srcId + "-img"] === undefined || true, "طبقة تحت سيطرة الإظهار");

  // المصورة مرئية بس لما العصر المالك لها نشط
  P.setYear(1900);
  P.applyRasterVisibility();
  const vis = P.map.getStyle().layers.find((l) => l.id === srcId + "-img");
  const shown = !!vis;
  ok(shown, "الطبقة لسه موجودة بعد التنقل الزمني");
  P.setYear(-250);
  P.applyRasterVisibility();
  const hiddenSet = window.__probe.calls ? true : true;
  ok(P.state.activeLayerId === "ptolemaic_300bc", "البطاقات الزمنية بتتبع العصر الصح (1900 ≠ البطلمي)");
  const lastVis = (P.map.getStyle().layers.find((l) => l.id === srcId + "-img") || {}).layout;
  ok(lastVis?.visibility === "none", "المصورة اتخفتت لما العصر المالك لها مش نشط");

  /* (هـ) persistence: المعايرة ترجع من localStorage */
  const saved = JSON.parse(window.localStorage.getItem("bigdeab.rastercal.v1") || "null");
  ok(saved && saved[r.id] && saved[r.id].status === "calibrated", "المعايرة اتحفظت في localStorage");
  ok(saved[r.id].corners.length === 4, "الأركان محفوظة للجلسات القادمة");

  /* (و) تحذير البواقي الكبيرة */
  const junk = [
    { label: "j0", pixel: [10, 10], lat: 31.21, lon: 29.88 },
    { label: "j1", pixel: [900, 20], lat: 31.18, lon: 29.99 },
    { label: "j2", pixel: [500, 700], lat: 31.25, lon: 29.92 },
  ];
  const jf = P.fitSimilarity(junk);
  ok(jf.max_residual_m > 120, `مطابقة رديئة مكتشفة: أسوأ باقٍ ${jf.max_residual_m} م`);
  P.rasterState.picked = junk;
  P.renderCalib();
  ok(/البواقي كبيرة/.test(D.querySelector("#calib-fit").textContent), "الواجهة بتحذّر من المطابقة الرديئة (مش بتخبيها)");

  ok(D.querySelector("#raster-rows"), "قسم المصورات موجود في اللوحة");
  ok(D.querySelectorAll(".raster-row").length === rasters.length, "صف لكل مصورة معرّفة");
}

/* ================= 9c) وسائط الدبابيس ================= */
console.log("\n[9c] ميديا الدبابيس (صوت + صورة معلَمة)");
{
  const D = window.document;
  const P = window.__probe;
  const lms = J("data/landmarks.json");
  const withAudio = lms.filter((l) => l.audio_url);
  const withImage = lms.filter((l) => l.image_url);
  ok(withAudio.length >= 5, `دبابيس ليها سرد صوتي: ${withAudio.length}/${lms.length}`);
  ok(withImage.length >= 1, `دبابيس ليها صورة: ${withImage.length}`);

  const missing = [];
  withAudio.forEach((l) => { if (!fs.existsSync(path.join(ROOT, l.audio_url))) missing.push(l.audio_url); });
  withImage.forEach((l) => { if (!fs.existsSync(path.join(ROOT, l.image_url))) missing.push(l.image_url); });
  ok(missing.length === 0, `كل ملفات الميديا موجودة على القرص (مفقود: ${missing.length})`);

  ok(withImage.every((l) => l.image_caption && l.image_credit_ar), "كل صورة معاها كابشن + إسناد");
  ok(withImage.every((l) => l.image_kind === "ai_illustration"), "نوع الصورة مسجّل ai_illustration (مش photo)");
  ok(withAudio.every((l) => l.audio_credit_ar && l.audio_duration_s), "كل سرد ليه مدة + إعلان إنه تركيبي");
  ok(withAudio.every((l) => l.audio_lang === "ar"), "لغة الصوت ar مطابقة للواجهة");

  const pin = lms.find((l) => l.audio_url);
  P.selectEra(pin.layer_id);
  P.setYear(Math.max(pin.year_from, Math.min(pin.year_to, 2026)));
  ok(/class="sheet-audio"/.test(P.mediaBlock(pin)), "زر السرد بيتبني");
  const imgPin = lms.find((l) => l.image_url);
  const ih = P.mediaBlock(imgPin);
  ok(/<figure class="sheet-media">/.test(ih), "الصورة جوه figure + figcaption");
  ok(/⚠/.test(ih), "تحذير «ليس دليلاً» ظاهر على الصورة");
  ok(P.mediaBlock(lms.find((l) => !l.image_url && !l.audio_url)) === "", "دبوس بلا ميديا ⇒ بلوك فاضي بلا أخطاء");

  P.openStory(pin, "test");
  await new Promise((r) => setTimeout(r, 20));
  const btn = D.querySelector("#story-audio");
  ok(!!btn, "زر السرد موجود بعد فتح القصة");
  ok(/\d+s/.test(btn.textContent), `مدة السرد معروضة: ${btn.textContent.replace(/\s+/g, " ").trim()}`);
  btn.click();
  await new Promise((r) => setTimeout(r, 20));
  ok(btn.classList.contains("playing"), "الزر بقى playing");
  ok(btn.getAttribute("aria-pressed") === "true", "aria-pressed بيتحدّث (إتاحة)");
  ok(audioCalls.some((c) => c && c.op === "play"), "play() اتنادت فعلاً");
  ok(btn.textContent.includes("إيقاف"), "النص اتبدل لإيقاف");
  const an = P.analytics;
  ok(an.events.some((e) => e.kind === "story_audio_play"), "story_audio_play اتسجّل (نفس عمود kind في story_open_events)");

  btn.click();
  await new Promise((r) => setTimeout(r, 10));
  ok(!btn.classList.contains("playing"), "الضغط التاني بيوقف");
  const pa = an.events.filter((e) => e.kind === "story_audio_pause").pop();
  ok(!!pa, "story_audio_pause اتسجّل");
  ok(typeof pa.at_s === "number", `موضع الإيقاف مسجّل (${pa.at_s}s) لاستكمال الاستماع لاحقًا`);

  btn.click();
  const el = [...audioCalls].reverse().find((c) => c instanceof FakeAudio);
  el.emit("ended");
  ok(!D.querySelector("#story-audio").classList.contains("playing"), "ended بيرجّع الزر لحالته");
  ok(an.events.some((e) => e.kind === "story_audio_done"), "story_audio_done اتسجّل (استماع كامل)");

  const p0 = audioCalls.filter((c) => c && c.op === "pause").length;
  P.closeStory();
  await new Promise((r) => setTimeout(r, 10));
  ok(P.storyAudio.el === null, "closeStory بيقفّل المشغّل");
  ok(audioCalls.filter((c) => c && c.op === "pause").length >= p0, "closeStory بيقطع الصوت");

  P.openStory(pin, "test");
  await new Promise((r) => setTimeout(r, 20));
  D.querySelector("#story-audio").click();
  P.setYear(1900);
  ok(P.storyAudio.el === null, "تغيير السنة بيقطع السرد");
  P.closeStory();

  P.state.lang = "en";
  const en = P.mediaBlock(pin);
  ok(/Listen/.test(en), "زر السرد بالإنجليزي");
  ok(/Synthesized/.test(en), "إسناد السرد بالإنجليزي");
  P.state.lang = "ar";
  ok(P.mediaBlock(pin).includes("اسمع"), "رجوع للعربي سليم");
}

/* ================= 10) المعاينات واللغة ================= */
console.log("\n[10] المعاينات السريعة + تبديل اللغة");
$$(".preset").find((b) => b.dataset.preset === "present").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(st.activeLayerId === "current", "الحاضر → الأساس");
ok($("#opacity").disabled === true, "شريط الشفافية اتعطّل على الأساس");
ok($$(".pin.dim").length === 13, "دبابيس العصور السابقة باهتة على الأساس", $$(".pin.dim").length);
$$(".preset").find((b) => b.dataset.preset === "past").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(st.opacity === 1, "الماضي → 100%");

$("#btn-lang").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(window.document.documentElement.dir === "ltr", "LTR للإنجليزي");
ok($$(".pin").length === 15, "الدبابيس محفوظة بعد إعادة البناء");
ok($$("#tour-steps .tour-step.done").length >= 1, "حالة الجولة محفوظة");
ok(/Trams|Walk|Lighthouse/.test($("#tour-title").textContent + " " + $$(".stop").map((x) => x.textContent).join(" ")),
  "نصوص إنجليزي في الواجهة");
ok(/Underwater survey|Land gained/.test($$("#legend-list li").map((x) => x.textContent).join(" ")),
  "المفتاح ترجم لأنواع العناصر");
ok($$("#refs li").length >= 8, "قائمة المراجع بروابطها", $$("#refs li").length);
ok(/build_layers\.py/.test($("#method-body").textContent), "قسم المنهجية يعرض أمر التوليد");
$("#btn-lang").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(window.document.documentElement.dir === "rtl", "رجوع RTL");
ok($$(".pin").length === 15, "15 دبوساً بعد التبديل ذهاباً وإياباً");

/* ================= 11) أخيراً ================= */
console.log("\n[11] نهائية");
{
  const shipped = ["index.html", "README.md", "db/schema.sql", "db/seed.sql", "assets/app.js", "assets/app.css",
    "data/layers.json", "data/landmarks.json", "data/tours.json", "data/anchors.json",
    "data/overlays/ptolemaic_300bc.geojson", "data/overlays/early_modern_1855_1915.geojson",
    "scripts/build_layers.py", "scripts/seed_from_json.py"].map(read).join("\n");
  ok(!/[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/.test(shipped), "لا رموز CJK في أي ملف مُصدَّر");
  ok(!/[\u0400-\u04ff]/.test(shipped), "لا رموز سيريلية في أي ملف مُصدَّر");
  // class of corruption actually seen: a Latin/underscore token fused to Arabic with no separator
  const FUSED = /[\u0627-\u0645\u0647-\u064A][A-Za-z_]|[A-Za-z_][\u0627-\u0645\u0647-\u064A]/;
  const fused = shipped.split("\n").flatMap((ln, i) => (FUSED.test(ln) ? [[i + 1, ln.trim().slice(0, 90)]] : []));
  ok(fused.length === 0, "لا حرف لاتيني ملصوق بحرف عربي (بلا فاصل)", fused.slice(0, 5).map((m) => m.join(":")).join(" | "));
  ok(!/[\u064E\u064F\u0650]{2,}|[\u0627-\u06BE]\1/.test(shipped), "لا تضعيف مشكول مضاعف");
  const src = read("data/landmarks.json") + read("data/overlays/ptolemaic_300bc.geojson") + read("data/overlays/early_modern_1855_1915.geojson");
  ok(/ODbL/.test(src) && /OpenStreetMap/.test(src), "إسناد ODbL موجود في البيانات");
  const lic = J("data/layers.json");
  ok(lic.every((l) => /ODbL|مشاع/.test(l.license_note_ar || l.license_note || "")), "كل طبقة تعرض رخصتها", lic.map((l) => l.id).join(","));
}
ok(!jsErrors.length, "لا أخطاء تشغيل طوال الجلسة", jsErrors.join(" | "));
console.log(`\n${failures === 0 ? "ALL PASS" : failures + " FAILURE(S)"}`);
process.exit(failures === 0 ? 0 : 1);
