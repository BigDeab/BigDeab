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
const calls = { setLayout: [], setPaint: [], ease: [], layers: [] };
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
  addSource(id, data) { this._style.sources[id] = data; }
  addLayer(l) { this._style.layers.push(l); calls.layers.push(l); }
  getStyle() { return this._style; }
  setLayoutProperty(id, prop, v) { calls.setLayout.push({ id, prop, v }); }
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

// const/let داخل eval لها نطاق خاص ⇒ مسبار واحد إلى window
window.eval(read("assets/app.js") + "\n;window.__probe = { state, map, selectEra, applyOpacity, t, KIND_LABEL, CATEGORY_LABEL };");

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
const inEra = pins.filter((p) => p.layer_id === st.activeLayerId && p.category === cat).length;
chip.dispatchEvent(new window.Event("click", { bubbles: true }));
const hidden = $$(".pin-wrap").filter((w) => w.style.display === "none").length;
ok(hidden === inEra, `إخفاء نوع كامل (${hidden} = ${inEra})`);
ok($$(".chip").find((c) => c.dataset.cat === cat).classList.contains("off"), "الرقاقة ظهرت مُعطّلة");
$("#filter-all")?.dispatchEvent(new window.Event("click", { bubbles: true }));
ok($$(".pin-wrap").filter((w) => w.style.display === "none").length === 0, "زر «الكل» رجّع الدبابيس");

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

/* ================= 9) الجولات ================= */
console.log("\n[9] الجولات (retention)");
ok($$("#tour-tabs .tour-tab").length === 3, "3 جولات في التبويبات", $$("#tour-tabs .tour-tab").length);
ok($$("#tour-steps .tour-step").length === 5, "خطوات الجولة الأولى معروضة", $$("#tour-steps .tour-step").length);
$$("#tour-tabs .tour-tab")[2].dispatchEvent(new window.Event("click", { bubbles: true }));
ok(/الطوائف|Communities/.test($("#tour-title").textContent), "تبديل الجولة غيّر العنوان");
$$("#tour-steps .tour-step")[0].dispatchEvent(new window.Event("click", { bubbles: true }));
ok($$("#tour-steps .tour-step.done").length === 1, "الخطوة صُنفت منجزة");
ok($$("#tour-steps .tour-step")[0].classList.contains("done"), "الكلاس محفوظ");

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
ok($$("#tour-steps .tour-step.done").length === 1, "حالة الجولة محفوظة");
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
