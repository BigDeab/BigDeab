/**
 * Smoke test للواجهة: يحمّل index.html + assets/app.js داخل jsdom
 * مع بديل (stub) لـ MapLibre، ويتأكد أن الطبقات والدبابيس وشريط الزمن
 * والشفافية وتبديل اللغة تعمل بلا أخطاء تشغيل.
 *
 *   node tests/smoke.test.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "jsdom";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "  ✓" : "  ✗"} ${label}${cond ? "" : "  ← " + extra}`);
  if (!cond) failures++;
};

/* ---------------- MapLibre stub ---------------- */

const calls = { setLayout: [], setPaint: [], ease: [] };
let loadCb = null;

class FakeMap {
  constructor() {
    this._style = { layers: [], sources: {} };
  }
  on(ev, a, b) {
    if (typeof a === "function") {
      if (ev === "load") loadCb = a;
      return;
    }
    (this._handlers ||= {});
    this._handlers[`${ev}:${a}`] = b;
  }
  fire(ev, layerId, e) {
    this._handlers?.[`${ev}:${layerId}`]?.(e);
  }
  addControl() {}
  addSource(id, data) { this._style.sources[id] = data; }
  addLayer(l) { this._style.layers.push(l); }
  getStyle() { return this._style; }
  setLayoutProperty(id, prop, v) { calls.setLayout.push({ id, prop, v }); }
  setPaintProperty(id, prop, v) { calls.setPaint.push({ id, prop, v }); }
  easeTo(o) { calls.ease.push(o); }
  getZoom() { return 13.2; }
  getCanvas() { return { style: {} }; }
}
class FakeMarker {
  constructor(o) { this.el = o?.element; FakeMarker.made.push(this); }
  setLngLat(ll) { this.ll = ll; return this; }
  addTo(m) {
    // MapLibre الحقيقي يُلحق عنصر الماركر بمحتوي الخريطة — نحاكي ذلك
    m?.getContainer?.()?.appendChild(this.el) || window.document.getElementById("map").appendChild(this.el);
    this.onMap = true; return this;
  }
}
FakeMarker.made = [];
class FakePopup {
  setLngLat() { return this; }
  setHTML(h) { this.html = h; return this; }
  addTo() { return this; }
}

/* ---------------- jsdom ---------------- */

const vc = new VirtualConsole();
const jsErrors = [];
vc.on("jsdomError", (e) => jsErrors.push(String(e.detail || e.message || e)));
vc.on("error", (...a) => jsErrors.push(a.join(" ")));

const dom = new JSDOM(read("index.html"), {
  runScripts: "outside-only",
  pretendToBeVisual: true,
  url: "http://localhost:8000/",
  virtualConsole: vc,
});
const { window } = dom;

window.maplibregl = { Map: FakeMap, Marker: FakeMarker, Popup: FakePopup, NavigationControl: class {}, ScaleControl: class {} };
window.fetch = async (p) => {
  const body = read(String(p).replace(/^\/+/, ""));
  return { ok: true, status: 200, json: async () => JSON.parse(body) };
};
// نحاكي viewport الموبايل؟ نتركه desktop (1024) وهو الوضع الافتراضي في jsdom

// const/let داخل eval لها نطاق خاص، لذا نخرج بمسبار واحد إلى window
window.eval(read("assets/app.js") + "\n;window.__probe = { state, map, selectEra, applyOpacity, t };");

/* انتهِ من سلسلة الوعد + map load */
await new Promise((r) => setTimeout(r, 60));
loadCb?.();
await new Promise((r) => setTimeout(r, 60));

const $ = (s) => window.document.querySelector(s);
const $$ = (s) => [...window.document.querySelectorAll(s)];

/* ---------------- Assertions ---------------- */

console.log("\n[1] التحميل الأولي");
ok($$(".pin").length === 3, "ثلاثة دبابيس مرسومة", `${$$(".pin").length}`);
ok(FakeMarker.made.length === 3 && FakeMarker.made.every((m) => m.onMap), "الماركرات مثبتة على الخريطة");
ok($$(".layer-row").length === 3, "ثلاثة صفوف طبقات", `${$$(".layer-row").length}`);
ok($$(".stop").length === 3, "ثلاث وقفات على شريط الزمن", `${$$(".stop").length}`);
ok($$("#legend-list li").length >= 8, "مفتاح الخريطة مملوء", `${$$("#legend-list li").length}`);
ok($$("#source-notes .src").length === 3, "ثلاثة مصادر معروضة");
ok($$("#tour-strip .tour-step").length === 3, "خطوات الجولة الثلاثة معروضة");
ok($("#tour-strip").hidden === false, "شريط الجولة ظاهر");
ok(window.document.querySelectorAll("#map").length === 1, "حاوية الخريطة موجودة");
ok(!jsErrors.length, "لا أخطاء JavaScript", jsErrors.join(" | "));

console.log("\n[2] الطبقات المرسومة والشفافية الافتراضية");
const pLayers = window.__probe.state.drawn.filter((d) => d.layerId === "ptolemaic_300bc");
const eLayers = window.__probe.state.drawn.filter((d) => d.layerId === "early_modern_1855_1915");
ok(pLayers.length >= 6, `طبقات البطلمية (${pLayers.length})`);
ok(eLayers.length >= 6, `طبقات الحديثة المبكرة (${eLayers.length})`);
ok(window.__probe.state.activeLayerId === "ptolemaic_300bc", "العصر النشط = البطلمية", window.__probe.state.activeLayerId);
ok($("#opacity-value").textContent === "75%", "الشفافية الافتراضية 75% من layers.json", $("#opacity-value").textContent);
const fill0 = pLayers.find((d) => d.type === "fill");
const lastFill = [...calls.setPaint].reverse().find((c) => c.id === fill0.styleId && c.prop === "fill-opacity");
ok(Math.abs(lastFill.v - 0.15 * 0.75) < 1e-9, "fill-opacity = أساس × الشفافية", `${lastFill?.v}`);

console.log("\n[3] شريط الشفافية");
const slider = $("#opacity");
slider.value = "20";
slider.dispatchEvent(new window.Event("input", { bubbles: true }));
ok($("#opacity-value").textContent === "20%", "التحديث النصي", $("#opacity-value").textContent);
const after = [...calls.setPaint].reverse().find((c) => c.id === fill0.styleId && c.prop === "fill-opacity");
ok(Math.abs(after.v - 0.15 * 0.2) < 1e-9, "20% = 0.03", `${after?.v}`);

console.log("\n[4] التبديل بين العصور");
$$(".stop")[1].dispatchEvent(new window.Event("click", { bubbles: true }));
const visibleNow = calls.setLayout.filter((c) => c.prop === "visibility");
const emVisible = visibleNow.filter((c) => eLayers.some((l) => l.styleId === c.id)).slice(-1)[0];
const ptHidden = visibleNow.filter((c) => pLayers.some((l) => l.styleId === c.id)).slice(-1)[0];
ok(emVisible?.v === "visible", "طبقة 1855–1915 صارت ظاهرة", emVisible?.v);
ok(ptHidden?.v === "none", "طبقة البطلمية اختفت", ptHidden?.v);
ok($$(".pin.dim").length === 2, "دبوسان باهتان في عصر المحطة", `${$$(".pin.dim").length}`);
ok(!$$(".pin.dim").some((p) => p.textContent.includes("🚏")), "دبوس محطة الرمل ليس باهتًا");

console.log("\n[5] النقر على دبوس من عصر آخر");
const ramlPin = $$(".pin").find((p) => (p.getAttribute("aria-label") || "").includes("الرمل"));
ok(!!ramlPin, "دبوس محطة الرمل موجود");
ramlPin.dispatchEvent(new window.Event("click", { bubbles: true }));
// انتظار إطار رسم واحد (jsdom ~16ms) لأن كلاس .open يُضاف داخل requestAnimationFrame
await new Promise((r) => setTimeout(r, 120));
ok($("#story-sheet").hidden === false, "ورقة القصة مفتوحة");
ok(($("#sheet-body").textContent || "").includes("محطة الرمل"), "العنوان داخل الورقة");
ok($("#story-sheet").classList.contains("open"), "أنيميشن الفتح مفعّل");
ok(window.__probe.state.activeLayerId === "early_modern_1855_1915", "القفز لعصر الدبوس", window.__probe.state.activeLayerId);
ok(calls.ease.length >= 1, "الكاميرا تحركت للدبوس");
ok(!!$("#story-close-btn"), "زر الإغلاق موجود");

console.log("\n[6] القصة الكاملة والخطوات");
const det = $("details.full");
ok(!!det, "قسم «أكمل القصة» موجود");
ok((det?.textContent || "").length > 80, "نص القصة الكاملة موجود");
$$(".tour-step")[0].dispatchEvent(new window.Event("click", { bubbles: true }));
ok($$(".tour-step.done").length === 1, "الخطوة الأولى صُنفت منجزة", `${$$(".tour-step.done").length}`);
window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok($("#story-sheet").hidden === true, "Esc يغلق الورقة");

console.log("\n[7] أزرار المعاينة السريعة والأساس الحالي");
$$(".preset").find((b) => b.dataset.preset === "present").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(window.__probe.state.activeLayerId === "current", "preset الحاضر → الأساس المرجعي");
ok($("#opacity").disabled === true, "شريط الشفافية معطّل على الأساس");
ok($("#opacity-value").textContent === "0%", "الشفافية صفر على الحاضر", $("#opacity-value").textContent);
ok($$(".pin.dim").length === 3, "كل الدبابيس باهتة في الأساس الحالي", `${$$(".pin.dim").length}`);
$$(".preset").find((b) => b.dataset.preset === "past").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(window.__probe.state.opacity === 1, "preset الماضي → شفافية 100%");

console.log("\n[8] تبديل اللغة");
$("#btn-lang").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(window.document.documentElement.dir === "ltr", "الاتجاه LTR للإنجليزي");
ok($$(".pin").length === 3, "الدبابيس لم تُفقَد عند التبديل");
ok($$(".layer-row").length === 3, "صفوف الطبقات معاد بناؤها");
ok($$(".tour-step.done").length === 1, "حالة الجولة محفوظة بعد إعادة البناء");
const firstStopText = $$(".stop")[0].textContent;
ok(/Ptolemaic/.test(firstStopText), "وقفات شريط الزمن بالإنجليزي", firstStopText);
ok($$("#source-notes .src")[0].textContent.length > 10, "المصادر معاد توليدها");
$("#btn-lang").dispatchEvent(new window.Event("click", { bubbles: true }));
ok(window.document.documentElement.dir === "rtl", "الرجوع إلى RTL");
ok($$(".pin").length === 3, "الدبابيس سليمة بعد التبديل ذهابًا وإيابًا");

console.log("\n[9] بيانات سليمة ومصادر معروضة");
const feats = window.__probe.state.layers.flatMap((l) => (l._overlay?.features || []));
ok(feats.length === 16, "16 عنصرًا مخططًا في الطبقتين", `${feats.length}`);
ok(feats.every((f) => f.properties.confidence && f.properties.kind), "كل عنصر فيه kind + confidence");
ok(feats.every((f) => (f.properties.note_ar || "").length > 20), "كل عنصر فيه ملاحظة مصدر/توضيح");
ok(!/[\u4e00-\u9fff]/.test(JSON.stringify(feats)), "لا رموز صينية في النصوص العربية");
ok(!jsErrors.length, "لا أخطاء تشغيل طوال الجلسة", jsErrors.join(" | "));

console.log(`\n${failures === 0 ? "ALL PASS" : failures + " FAILURE(S)"}`);
process.exit(failures === 0 ? 0 : 1);
