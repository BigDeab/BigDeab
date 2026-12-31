/* ============================================================
   إسكندرية عبر الزمن — MVP
   MapLibre + 3 طبقات زمنية + شريط شفافية + دبابيس قصص + جولة
   البيانات كلها من /data (نفس شكل الـ Schema المخطط)
   ============================================================ */
"use strict";

/* ---------------- الإعدادات ---------------- */

// الخريطة المرجعية الحالية (أساس هادئ الألوان) — OSM/CARTO Positron
const BASE_TILES = [
  "https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
  "https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
  "https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
  "https://d.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
];

const ALEXANDREIA = { center: [29.9065, 31.2075], zoom: 13.2 };
const MAX_BOUNDS = [[29.80, 31.13], [30.03, 31.29]];

// نمط عرض كل نوع عنصر في الطبقات التاريخية
const KIND_STYLE = {
  // طبقات مخطّطة
  urban_extent:    { fill: "#c98a2e", fillOpacity: 0.13, line: "#9a6a17", lineWidth: 1.8, dash: [2, 2] },
  urban_expansion: { fill: "#7d9a5b", fillOpacity: 0.15, line: "#5a7440", lineWidth: 1.5, dash: [3, 3] },
  reclaimed:       { fill: "#d8b98a", fillOpacity: 0.24, line: "#9a6a17", lineWidth: 1.1, dash: [1, 2] },
  necropolis:      { fill: "#8b7f9c", fillOpacity: 0.20, line: "#6b5f7c", lineWidth: 1.2, dash: [2, 2] },
  fire_zone:       { fill: "#c0392b", fillOpacity: 0.16, line: "#922b20", lineWidth: 1.4, dash: [3, 2] },
  underwater:      { fill: "#2f6f95", fillOpacity: 0.30, line: "#1d4f6d", lineWidth: 1.6 },
  island:          { fill: "#d8b98a", fillOpacity: 0.26, line: "#9a6a17", lineWidth: 1.4 },
  port:            { fill: "#3d7ea6", fillOpacity: 0.26, line: "#275a79", lineWidth: 1.5 },
  royal_quarter:   { fill: "#8f6fb0", fillOpacity: 0.20, line: "#6b4c8c", lineWidth: 1.2, dash: [2, 2] },
  quarter:         { fill: "#c07f5a", fillOpacity: 0.14, line: "#9c5734", lineWidth: 1.2, dash: [2, 2] },
  // خطوط
  coastline:       { line: "#1f7a8c", lineWidth: 2.8, dash: [6, 4] },
  causeway:        { line: "#8a5d14", lineWidth: 6.0 },
  street_major:    { line: "#a8452a", lineWidth: 3.4 },
  street_major_ext:{ line: "#a8452a", lineWidth: 2.2, dash: [5, 4], opacity: 0.75 },
  street_minor:    { line: "#b0705c", lineWidth: 1.4, dash: [4, 3] },
  grid_minor:      { line: "#b0705c", lineWidth: 1.15, dash: [4, 3], opacity: 0.8 },
  grid_cross:      { line: "#c58f79", lineWidth: 1.0, dash: [2, 3], opacity: 0.7 },
  tram:            { line: "#1f6f8c", lineWidth: 2.6, dash: [8, 3] },
  rail:            { line: "#2f3b45", lineWidth: 2.6, dash: [7, 4] },
  // نقاط
  station:         { circle: "#2f3b45", radius: 5, stroke: "#fff", strokeWidth: 2 },
};
// مفتاح الخريطة ( Legend ) بالعربي/الإنجليزي
const KIND_LABEL = {
  urban_extent:    ["نطاق المدينة المسوّرة", "Walled city extent"],
  urban_expansion: ["نطاق التوسع العمراني", "Urban expansion"],
  reclaimed:       ["يابسة مستفادة من البحر", "Land gained from the sea"],
  necropolis:      ["مقبرة خارج السور", "Necropolis"],
  fire_zone:       ["نطاق دمار/حريق موثق", "Documented fire damage"],
  underwater:      ["نطاق مسح تحت الماء", "Underwater survey zone"],
  island:          ["جزيرة (نطاق تقديري)", "Island (approx.)"],
  port:            ["ميناء وحوض", "Harbour basin"],
  royal_quarter:   ["حي ملكي", "Royal quarter"],
  quarter:         ["حي / منطقة", "District"],
  coastline:       ["خط ساحل تاريخي", "Historic shoreline"],
  causeway:        ["جسر / ممر أرضي", "Causeway"],
  street_major:    ["محور شارع ممسوح", "Surveyed street axis"],
  street_major_ext:["امتداد على الاستقامة", "Axis extension (derived)"],
  street_minor:    ["شبكة شوارع", "Street grid"],
  grid_minor:      ["شبكة موازية مولّدة", "Generated parallels"],
  grid_cross:      ["شبكة قاطعة مولّدة", "Generated cross-streets"],
  tram:            ["خط ترام موثق", "Documented tram line"],
  rail:            ["سكة حديد", "Railway"],
  station:         ["محطة (نقطة)", "Station (point)"],
};

// تصنيفات الدبابيس
const CATEGORY_LABEL = {
  monument:     ["معلم قائم", "Standing monument"],
  street:       ["شارع / محور", "Street / axis"],
  port:         ["ميناء", "Port"],
  lost_site:    ["موقع اندثر", "Lost site"],
  underwater:   ["تحت الماء", "Underwater"],
  necropolis:   ["مقبرة / جبانة", "Necropolis"],
  square:       ["ميدان", "Square"],
  religious:    ["معبَد", "Place of worship"],
  institution:  ["مؤسسة / ثقافة", "Institution"],
  infrastructure:["بنية نقل", "Transport"],
};
const CATEGORY_ICON = {
  monument: "🏛️",
  street: "🚏",
  port: "⚓",
  lost_site: "🌀",
  underwater: "🌊",
  necropolis: "⚰️",
  square: "⛲",
  religious: "⛪",
  institution: "✒️",
  infrastructure: "🚋",
};

const I18N = {
  app_title:      ["إسكندرية عبر الزمن", "Alexandria Through Time"],
  app_sub:        ["نموذج أولي · 3 طبقات زمنية", "Prototype · 3 time layers"],
  layers:         ["الطبقات", "Layers"],
  opacity:        ["شفافية الطبقة النشطة", "Active layer opacity"],
  legend:         ["مفتاح الخريطة", "Legend"],
  sources:        ["المصادر والرخصة", "Sources & licence"],
  disclaimer:     [
      "تنويه مصداقية: المحاور المرسومة بخط متصل مأخوذة من هندسة شوارع ممسوحة (OpenStreetMap) ومن مرتكزات مواقع أثرية موثقة، أما الشبكات المتقطّعة فمولّدة رياضياً من وحدة الكتلة عند محمود بك الفلكي (≈167 م) وهي تقديرية. كل عنصر يعرض «لماذا هذا الموقع؟» بمصدره.",
      "Credibility note: solid axes come from surveyed street geometry (OpenStreetMap) and documented site anchors; dashed grids are mathematically derived from El-Falaki's ~167 m block module and are estimates. Every feature exposes “Why here?” with its source.",
  ],
  filter:         ["أنواع الدبابيس في هذا العصر", "Pin types in this era"],
  show_all:       ["الكل", "All"],
  method_title:   ["منهجية الرسم", "How this was drawn"],
  method_body:    [
      "لا خط يدوي: كل عنصر مشتق من (1) هندسة شارع ممسوحة، أو (2) مرتكز موقع حقيقي من OpenStreetMap، أو (3) معلمة موثّقة في مصدر. يعيد توليد الطبقات أمر: python3 scripts/build_layers.py من data/anchors.json.",
      "No hand-drawn lines: every feature comes from (1) surveyed street geometry, (2) a real OSM site anchor, or (3) a documented parameter. Regenerate with: python3 scripts/build_layers.py from data/anchors.json.",
  ],
  tours:          ["جولات", "Tours"],
  pins_count:     ["دبوس", "pins"],
  axis_note:      ["المحوران الممسوحان متعامدان بزاوية", "The two surveyed axes meet at"],
  why_here:       ["لماذا هذا الموقع؟", "Why here?"],
  anchor:         ["المرتكز", "Anchor"],
  base_locked:    ["أساس مرجعي — ثابت", "Reference base — locked"],
  read_full:      ["أكمل القصة", "Read the full story"],
  listen:         ["اسمع الحكاية", "Listen"],
  listen_stop:    ["إيقاف", "Stop"],
  listen_ai:      ["سرد تركيبي (آلي) — ليس تسجيلًا بشريًا", "Synthesized (AI) narration — not a human recording"],
  img_ai:         ["رسم توضيحي بالذكاء الاصطناعي — ليس دليلًا أثريًا", "AI illustration — not an archaeological record"],
  source:         ["المصدر", "Source"],
  confidence:     ["دقة الموقع", "Position accuracy"],
  high:           ["مؤكد", "Confirmed"],
  estimated:      ["تقديري", "Estimated"],
  layer:          ["الطبقة", "Layer"],
  go_layer:       ["اذهب إلى هذه الطبقة", "Open this era"],
  tour_steps:     ["محطات الجولة", "Tour stops"],
  locate_ok:      ["تم تحديد موقعك", "Location found"],
  locate_fail:    ["لم يتم السماح بالموقع أو تعذّر تحديده", "Location unavailable or denied"],
  tiles_fail:     ["تعذّر تحميل الخريطة المرجعية — الطبقات التاريخية والدبابيس ما زالت تعمل", "Base map tiles failed to load — historical layers and pins still work"],
  metrics:        ["قياس الاحتفاظ", "Retention metrics"],
  rasters:        ["خرائط تاريخية ممسوحة", "Scanned historic maps"],
  calib_title:    ["معايرة الخريطة التاريخية", "Calibrate the historic map"],
  calib_help:     [
      "اختار نقطة من القائمة (إحداثيها ممسوح من OSM)، بعدين اضغط مكانها بالظبط على المصورة القديمة. بعد تلات نقاط على الأقل بنحلّ التشابه (مقياس + دوران + إزاحة) وبنعرض البواقي بالمتر — لو الباقي أكبر من ~120 م زوّد نقاط بدل ما تقبل المطابقة.",
      "Pick a control point from the list (its coordinates are surveyed from OSM), then click its exact position on the old scan. From three points we solve a similarity (scale + rotation + shift) and show residuals in metres — above ~120 m, add points rather than accept the fit.",
  ],
  calib_point:    ["النقطة المرجعية (إحداثي ممسوح)", "Control point (surveyed)"],
  calib_apply:    ["طبّق المعايرة", "Apply calibration"],
  calib_reset:    ["صفر النقاط", "Clear points"],
  calib_export:   ["تصدير JSON", "Export JSON"],
  raster_need:    ["محتاجة معايرة — مش بنحط حدود مخمّنة", "needs calibration — no guessed bounds"],
  raster_show:    ["إظهار المصورة", "Show scan"],
  calib_click:    ["اضغط على المصورة لتحديد موقع النقطة", "Click the scan to mark the point"],
  resume_tour:    ["أكمل من حيث وقفت", "Resume where you left off"],
  pin_hint:       ["الدبابيس الباهتة تنتمي لعصر آخر — اضغط عليها للانتقال إليه", "Faded pins belong to another era — tap one to jump there"],
  close:          ["إغلاق", "Close"],
  preset_past:    ["الماضي", "Past"],
  preset_blend:   ["خليط 50%", "Blend 50%"],
  preset_present: ["الحاضر", "Present"],
  locate:         ["موقعي (GPS)", "My location (GPS)"],
  reset_view:     ["إعادة ضبط المنظور", "Reset view"],
};

/* مشغّل سرد الدبوس: نسخة واحدة نشطة في مرة */
const storyAudio = { el: null, pin: null };

/* ---------------- الحالة ---------------- */

const state = {
  lang: "ar",
  layers: [],
  landmarks: [],
  tours: [],
  activeLayerId: null,
  opacity: 0.75,
  visible: {},          // layer_id -> bool
  markers: [],          // { marker, el, wrap, lm }
  doneSteps: new Set(),
  hiddenCats: new Set(),
  activeTour: 0,
  rasters: [],
  rasterOn: {},
  year: -330,
  events: [],
  eraAuto: false,
  tilesWarned: false,
};

const t = (key) => I18N[key][state.lang === "ar" ? 0 : 1];
const pick = (obj, field) =>
  state.lang === "ar"
    ? obj[field + "_ar"] || obj[field + "_en"] || obj[field]
    : obj[field + "_en"] || obj[field + "_ar"] || obj[field];

function applyStaticI18n() {
  $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-title]").forEach((el) => { el.title = t(el.dataset.i18nTitle); el.setAttribute("aria-label", t(el.dataset.i18nTitle)); });
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = t("app_title");
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ---------------- تهيئة الخريطة ---------------- */

const map = new maplibregl.Map({
  container: "map",
  center: ALEXANDREIA.center,
  zoom: ALEXANDREIA.zoom,
  maxBounds: MAX_BOUNDS,
  dragRotate: false,
  attributionControl: { compact: false },
  style: {
    version: 8,
    sources: {
      base: {
        type: "raster",
        tiles: BASE_TILES,
        tileSize: 256,
        attribution: "© OpenStreetMap contributors · © CARTO",
      },
    },
    layers: [
      { id: "sea", type: "background", paint: { "background-color": "#c6d8e2" } },
      { id: "base", type: "raster", source: "base", paint: { "raster-opacity": 1, "raster-contrast": 0.05 } },
    ],
  },
});

map.addControl(new maplibregl.NavigationControl({ showCompass: false, visualizePitch: false }), "bottom-right");
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

map.on("error", (e) => {
  if (state.tilesWarned) return;
  const msg = String((e && e.error && e.error.message) || "");
  if (/tile|load|net::|Failed to fetch/i.test(msg)) {
    state.tilesWarned = true;
    toast(t("tiles_fail"));
  }
});

/* ---------------- أدوات مساعدة ---------------- */

let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4200);
}

function fillTrack(input, value) {
  const pct = ((value - input.min) / (input.max - input.min)) * 100;
  input.style.background = `linear-gradient(90deg, var(--accent) ${pct}%, #dfe3e6 ${pct}%)`;
}

/* ---------------- تحميل البيانات ---------------- */

async function loadJSON(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return res.json();
}

Promise.all([
  loadJSON("data/layers.json"),
  loadJSON("data/landmarks.json"),
  loadJSON("data/tours.json"),
  loadJSON("data/events.json").catch(() => []),
  loadJSON("data/rasters.json").catch(() => []),
])
  .then(async ([layers, landmarks, tours, events, rasters]) => {
    state.layers = layers;
    state.landmarks = landmarks;
    state.tours = tours;
    state.events = events || [];
    state.rasters = rasters || [];

    // تحميل ملفات الـ overlay لكل طبقة غير أساسية
    const overlays = await Promise.all(
      layers.map((l) => (l.is_base || !l.overlay_file ? Promise.resolve(null) : loadJSON(l.overlay_file)))
    );
    layers.forEach((l, i) => {
      l._overlay = overlays[i];
      state.visible[l.id] = !l.is_base;
    });

    map.on("load", () => {
      buildOverlayLayers();
      applyYearFilter();
      buildPins();
      buildLegend();
      buildTimeline();
      buildLayerRows();
      bindFilterAll();
      bindEraNav();
      bindRasterUI();
      loadRasterOverrides();
      buildRasterRows();
      applyRasterVisibility();
      if (typeof initAnalytics === "function") initAnalytics(state).then(() => renderMetrics());
      if (typeof track === "function") track("session_view", { year: state.year });
      buildSourceNotes();
      buildTour();
      applyStaticI18n();
      syncOpacityControl(state.opacity);
      const firstHistoric = state.timelineOrder.find((l) => !l.is_base);
      setYear(firstHistoric ? eraAnchorYear(firstHistoric) : 2026);
      setTimeout(() => toast(t("pin_hint")), 1600);
    });
  })
  .catch((err) => {
    console.error(err);
    toast("تعذّر تحميل البيانات: " + err.message);
  });

/* ---------------- طبقات الـ GeoJSON ---------------- */

function styleFor(kind) {
  return KIND_STYLE[kind] || { line: "#a8452a", lineWidth: 2, fill: "#a8452a", fillOpacity: 0.12 };
}

// سجلّ الطبقات المرسومة: { styleId, layerId, kind, type, base }
function buildOverlayLayers() {
  state.drawn = [];

  state.layers
    .filter((l) => l._overlay)
    .forEach((layer) => {
      const srcId = layer.id + "-src";
      map.addSource(srcId, { type: "geojson", data: layer._overlay });

      const kinds = Array.from(new Set(layer._overlay.features.map((f) => f.properties.kind)));

      kinds.forEach((kind) => {
        const s = styleFor(kind);
        const filter = ["==", ["get", "kind"], kind];

        if (s.fill) {
          const styleId = `${srcId}-${kind}-fill`;
          map.addLayer({
            id: styleId,
            type: "fill",
            source: srcId,
            filter,
            paint: { "fill-color": s.fill, "fill-opacity": s.fillOpacity * state.opacity },
          });
          state.drawn.push({ styleId, layerId: layer.id, kind, type: "fill", base: s.fillOpacity });
        }

        if (s.line) {
          const base = s.opacity ?? 0.92;
          const styleId = `${srcId}-${kind}-line`;
          map.addLayer({
            id: styleId,
            type: "line",
            source: srcId,
            filter,
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": s.line,
              "line-width": s.lineWidth,
              "line-opacity": base * state.opacity,
              ...(s.dash ? { "line-dasharray": s.dash } : {}),
            },
          });
          state.drawn.push({ styleId, layerId: layer.id, kind, type: "line", base });
        }

        // عناصر نقطية (محطة ممسوحة)
        if (s.circle) {
          const styleId = `${srcId}-${kind}-circle`;
          map.addLayer({
            id: styleId,
            type: "circle",
            source: srcId,
            filter,
            paint: {
              "circle-color": s.circle,
              "circle-radius": s.radius,
              "circle-stroke-color": s.stroke,
              "circle-stroke-width": s.strokeWidth,
              "circle-opacity": state.opacity,
            },
          });
          state.drawn.push({ styleId, layerId: layer.id, kind, type: "circle", base: 1 });
        }
      });

      // الضغط على عنصر تاريخي يفتح بطاقة تعريفية
      state.drawn
        .filter((d) => d.layerId === layer.id)
        .forEach(({ styleId }) => {
          map.on("click", styleId, (e) => openFeaturePopup(e.features[0], layer, e.lngLat));
          map.on("mouseenter", styleId, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", styleId, () => (map.getCanvas().style.cursor = ""));
        });
    });
}

function openFeaturePopup(feature, layer, lngLat) {
  if (!feature) return;
  const p = feature.properties;
  const ar = state.lang === "ar";
  const est = p.confidence === "estimated";
  const kindLabel = (KIND_LABEL[p.kind] || [p.kind, p.kind])[ar ? 0 : 1];
  const years = p.year_from != null
    ? ` · ${fmtYear(Number(p.year_from))}${p.year_to && p.year_to !== p.year_from ? " → " + fmtYear(Number(p.year_to)) : ""}`
    : "";
  const prov = [];
  if (p.method) prov.push(`<b>${ar ? "رُسم بـ:" : "Drawn by:"}</b> ${p.method}`);
  if (p.anchored_on) prov.push(`<b>${ar ? "مرتّكز على:" : "Anchored on:"}</b> ${p.anchored_on}`);
  if (p.source_ref) prov.push(`<b>${ar ? "المصدر:" : "Source:"}</b> ${p.source_ref}`);

  const html = `
    <div class="ft-name">${ar ? p.name_ar : p.name_en || p.name_ar}</div>
    <div class="ft-kind">${kindLabel}${years}</div>
    <div class="badges" style="margin:4px 0 6px">
      <span class="badge layer">${pick(layer, "title")}</span>
      <span class="badge ${est ? "estimated" : "high"}">${est ? "📐 " + t("estimated") : "✅ " + t("high")}</span>
    </div>
    <div class="ft-note">${ar ? p.note_ar : p.note_en || p.note_ar}</div>
    ${prov.length ? `<details class="prov"><summary>${ar ? "لماذا هذا الموقع؟" : "Why here?"}</summary><div>${prov.join("<br>")}</div></details>` : ""}`;
  new maplibregl.Popup({ maxWidth: "300px", offset: 8 }).setLngLat(lngLat).setHTML(html).addTo(map);
}

function fmtYear(y) {
  if (y == null) return "";
  return y < 0 ? `${Math.abs(y)} ${state.lang === "ar" ? "ق.م" : "BC"}` : `${y} ${state.lang === "ar" ? "م" : "AD"}`;
}

/* ---------------- الدبابيس ---------------- */

const activeLandmark = { id: null };

function buildPins() {
  state.landmarks.forEach((lm) => {
    // MapLibre يكتب transform داخلية على عنصر الماركر نفسه،
    // لذلك نمرّر غلافًا فارغًا ونضع الدبوس بالداخل.
    const wrap = document.createElement("div");
    wrap.className = "pin-wrap";

    const el = document.createElement("button");
    el.className = "pin";
    el.type = "button";
    el.title = pick(lm, "name");
    el.setAttribute("aria-label", pick(lm, "name"));
    if (lm.confidence === "estimated") el.classList.add("estimated");
    el.innerHTML = `<span>${CATEGORY_ICON[lm.category] || "📍"}</span>`;
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onPinClick(lm);
    });
    wrap.appendChild(el);

    const marker = new maplibregl.Marker({ element: wrap, anchor: "bottom" })
      .setLngLat([lm.coordinates[0], lm.coordinates[1]])
      .addTo(map);

    state.markers.push({ el, wrap, marker, lm });
  });
}

function onPinClick(lm, source) {
  // دبوس من عصر غير الظاهر ← نقفز للعصر بتاعه الأول
  if (lm.layer_id !== state.activeLayerId && state.layers.find((l) => l.id === lm.layer_id)) {
    selectEra(lm.layer_id, { keepSheet: false, year: yearForPin(lm) });
  }
  openStory(lm, source || "pin");
}

function refreshPinStates() {
  let shown = 0;
  state.markers.forEach(({ el, wrap, lm }) => {
    const isCurrent = lm.layer_id === "current";
    const off = state.hiddenCats.has(lm.category) || !pinInYear(lm, state.year);
    wrap.style.display = off ? "none" : "";
    el.classList.toggle("dim", lm.layer_id !== state.activeLayerId);
    el.classList.toggle("current", isCurrent);
    el.classList.toggle("active", lm.id === activeLandmark.id);
    if (!off) shown++;
  });
  buildChips();
  syncLayerRows();
  return shown;
}

// هل الدبوس قائم في هذه السنة؟ (fallback: نطاق الطبقة)
function pinInYear(lm, y) {
  const lo = lm.year_from != null ? lm.year_from : (layerYears(lm.layer_id) || [-9999, 9999])[0];
  const hi = lm.year_to != null ? lm.year_to : (layerYears(lm.layer_id) || [-9999, 9999])[1];
  return y >= lo && y <= hi;
}

// سنة تقع داخل نافذة الدبوس ونافذة طبقته معاً
function yearForPin(lm) {
  const ly = layerYears(lm.layer_id) || [-9999, 9999];
  const lo = Math.max(lm.year_from != null ? lm.year_from : ly[0], ly[0]);
  const hi = Math.min(lm.year_to != null ? lm.year_to : ly[1], ly[1]);
  return Math.max(lo, Math.min(hi, state.year));
}

function layerYears(id) {
  const l = (state.layers || []).find((x) => x.id === id);
  return l && l.year_from != null ? [l.year_from, l.year_to == null ? 2100 : l.year_to] : null;
}

// رقائق فلترة بأنواع هذا العصر فقط
function buildChips() {
  const box = $("#chips");
  if (!box) return;
  const inEra = state.landmarks.filter((l) => l.layer_id === state.activeLayerId && pinInYear(l, state.year));
  const cats = Array.from(new Set(inEra.map((l) => l.category)));
  box.innerHTML = "";
  if (!cats.length) {
    const p = document.createElement("span");
    p.className = "chips-empty";
    p.textContent = state.lang === "ar" ? "لا دبابيس في هذا العصر" : "No pins in this era";
    box.appendChild(p);
    return;
  }
  cats.forEach((c) => {
    const n = inEra.filter((l) => l.category === c).length;
    const b = document.createElement("button");
    b.className = "chip" + (state.hiddenCats.has(c) ? " off" : "");
    b.dataset.cat = c;
    b.innerHTML = `${CATEGORY_ICON[c] || "📍"} ${(CATEGORY_LABEL[c] || [c, c])[state.lang === "ar" ? 0 : 1]} <i>${n}</i>`;
    b.addEventListener("click", () => {
      if (state.hiddenCats.has(c)) state.hiddenCats.delete(c);
      else state.hiddenCats.add(c);
      refreshPinStates();
    });
    box.appendChild(b);
  });
}

// أزرار ± سنة: تقفز لأقرب حدث موثق
function bindEraNav() {
  const step = (dir) => {
    const evs = (state.events || []).map((e) => e.year).sort((a, b) => a - b);
    const next = dir > 0 ? evs.find((y) => y > state.year) : [...evs].reverse().find((y) => y < state.year);
    setYear(next != null ? next : state.year + dir);
  };
  const prev = $("#era-prev");
  const next = $("#era-next");
  if (prev) prev.addEventListener("click", () => step(-1));
  if (next) next.addEventListener("click", () => step(1));
}

// زر «الكل» يلغي فلاتر الأنواع
function bindFilterAll() {
  const b = $("#filter-all");
  if (!b) return;
  b.addEventListener("click", () => {
    state.hiddenCats.clear();
    refreshPinStates();
  });
}

/* ---------------- ورقة القصة ---------------- */

/* وسائط الدبوس: صورة معلَمة + سرد صوتي بمدة ظاهرة */

function mediaBlock(lm) {
  const out = [];
  if (lm.image_url) {
    const cap = state.lang === "ar" ? lm.image_caption || "" : lm.image_caption_en || lm.image_caption || "";
    const cr = state.lang === "ar" ? lm.image_credit_ar || "" : lm.image_credit_en || lm.image_credit_ar || "";
    out.push(`<figure class="sheet-media">
        <img src="${lm.image_url}" alt="${pick(lm, "name")}" loading="lazy">
        <figcaption>${cap}${cr ? ` <b class="media-warn">⚠ ${cr}</b>` : ""}</figcaption>
      </figure>`);
  }
  if (lm.audio_url) {
    const secs = lm.audio_duration_s ? ` · ${lm.audio_duration_s}s` : "";
    const tag = state.lang === "ar" ? lm.audio_credit_ar || "" : lm.audio_credit_en || lm.audio_credit_ar || "";
    out.push(`<div class="sheet-audio">
        <button class="audio-btn" id="story-audio" data-pin="${lm.id}" aria-pressed="false">
          <span class="ab-icon">▶</span> ${t("listen")}${secs}
        </button>
        <p class="audio-note">${tag}</p>
      </div>`);
  }
  return out.join("");
}

function bindStoryAudio(lm) {
  const btn = $("#story-audio");
  if (!btn || !lm.audio_url) return;
  let audio = storyAudio.el && storyAudio.pin === lm.id ? storyAudio.el : null;
  if (!audio) {
    audio = new Audio(lm.audio_url);
    storyAudio.el = audio;
    storyAudio.pin = lm.id;
  }
  const label = state.lang === "ar" ? "إيقاف" : "Stop";
  const start = t("listen") + (lm.audio_duration_s ? ` · ${lm.audio_duration_s}s` : "");
  btn.addEventListener("click", () => {
    if (audio.paused) {
      audio.play().catch(() => toast(state.lang === "ar" ? "تشغيل الصوت محتاج ضغطة تانية" : "tap again to play"));
      btn.classList.add("playing");
      btn.setAttribute("aria-pressed", "true");
      btn.innerHTML = `<span class="ab-icon">◼</span> ${label}`;
      if (typeof track === "function") track("story_audio_play", { landmark_id: lm.id });
    } else {
      audio.pause();
      btn.classList.remove("playing");
      btn.setAttribute("aria-pressed", "false");
      btn.innerHTML = `<span class="ab-icon">▶</span> ${start}`;
      if (typeof track === "function") track("story_audio_pause", { landmark_id: lm.id, at_s: Math.round(audio.currentTime) });
    }
  });
  audio.addEventListener("ended", () => {
    btn.classList.remove("playing");
    btn.setAttribute("aria-pressed", "false");
    btn.innerHTML = `<span class="ab-icon">▶</span> ${start}`;
    if (typeof track === "function") track("story_audio_done", { landmark_id: lm.id });
  });
  storyAudio.audio = audio;
}

function stopStoryAudio() {
  if (storyAudio.el) {
    storyAudio.el.pause();
    storyAudio.el.currentTime = 0;
    storyAudio.el = null;
    storyAudio.pin = null;
  }
}

function openStory(lm, source) {
  activeLandmark.id = lm.id;
  refreshPinStates();
  if (typeof storyOpened === "function") storyOpened(lm, source || "pin");

  const layer = state.layers.find((l) => l.id === lm.layer_id) || {};
  const est = lm.confidence === "estimated";
  const catLabel = CATEGORY_LABEL[lm.category] || [lm.category, lm.category];

  $("#sheet-body").innerHTML = `
    <div class="story-card">
      <h2>${pick(lm, "name")}</h2>
      <p class="en-name">${state.lang === "ar" ? lm.name_en || "" : lm.name_ar || ""}</p>
      <div class="badges">
        <span class="badge layer">${pick(layer, "title")} · ${layer.period_ar || layer.period_en || ""}</span>
        <span class="badge">${state.lang === "ar" ? catLabel[0] : catLabel[1]}</span>
        <span class="badge ${est ? "estimated" : "high"}">${est ? "📐 " + t("estimated") : "✅ " + t("high")}</span>
      </div>
      <p class="lede">${pick(lm, "short_summary")}</p>
      ${mediaBlock(lm)}
      ${
        lm.full_story || lm.full_story_en
          ? `<details class="full">
               <summary>▸ ${t("read_full")}</summary>
               <p>${pick(lm, "full_story")}</p>
             </details>`
          : ""
      }
      <div class="meta">
        <div><b>${t("source")}:</b> ${pick(lm, "source_ref") || "—"}</div>
        ${lm.anchor ? `<div><b>${t("anchor")}:</b> ${lm.anchor}</div>` : ""}
        <div><b>${t("confidence")}:</b> ${est ? t("estimated") : t("high")} · ${lm.coordinates[1].toFixed(5)}, ${lm.coordinates[0].toFixed(5)}</div>
      </div>
      <div class="sheet-actions">
        ${lm.layer_id !== state.activeLayerId ? `<button class="btn" id="story-go">${t("go_layer")}</button>` : ""}
        <button class="btn ghost" id="story-close-btn">${t("close")}</button>
      </div>
    </div>`;

  bindStoryAudio(lm);

  // قصة كاملة = فتح تفاصيل «أكمل القصة»
  const det = $("#sheet-body .full details") || $("#sheet-body details.full") || $("#sheet-body .full");
  const dnode = $("#sheet-body").querySelector("details");
  if (dnode) {
    dnode.addEventListener("toggle", () => {
      if (dnode.open && typeof storyReadFull === "function") storyReadFull(lm);
    });
  }
  const goBtn = $("#story-go");
  if (goBtn) {
    goBtn.addEventListener("click", () => {
      selectEra(lm.layer_id, { keepSheet: true });
      openStory(lm, "go_layer");
    });
  }
  $("#story-close-btn").addEventListener("click", closeStory);
  if (typeof renderMetrics === "function") renderMetrics();

  $("#story-sheet").hidden = false;
  $("#sheet-backdrop").hidden = false;
  requestAnimationFrame(() => $("#story-sheet").classList.add("open"));

  map.easeTo({
    center: [lm.coordinates[0], lm.coordinates[1]],
    zoom: Math.max(map.getZoom(), 14.6),
    offset: [0, -40],
    duration: 700,
  });
}

function closeStory() {
  stopStoryAudio();
  if (typeof storyClosed === "function" && activeLandmark.id) {
    const lm = state.landmarks.find((l) => l.id === activeLandmark.id);
    if (lm) storyClosed(lm);
  }
  const sheet = $("#story-sheet");
  sheet.classList.remove("open");
  sheet.hidden = true;
  $("#sheet-backdrop").hidden = true;
  activeLandmark.id = null;
  refreshPinStates();
}

/* ---------------- الطبقات: شريط زمني + مفاتيح + شفافية ---------------- */

function visibleOverlays() {
  return state.layers.filter((l) => !l.is_base && l._overlay);
}

function selectEra(layerId, opts = {}) {
  const layer = (state.layers || []).find((l) => l.id === layerId);
  if (!layer) return;
  setYear(opts.year != null ? opts.year : eraAnchorYear(layer));
  if (!opts.keepSheet) closeStory();
}

function setLayerVisible(layerId, on) {
  (state.drawn || [])
    .filter((d) => d.layerId === layerId)
    .forEach((d) => map.setLayoutProperty(d.styleId, "visibility", on ? "visible" : "none"));
}

// شريط الشفافية يخصّ الطبقة النشطة فقط
function applyOpacity() {
  const isBase = (state.layers.find((l) => l.id === state.activeLayerId) || {}).is_base;
  const k = isBase ? 0 : state.opacity;

  (state.drawn || [])
    .filter((d) => d.layerId === state.activeLayerId)
    .forEach((d) => {
      const s = styleFor(d.kind);
      if (d.type === "fill") map.setPaintProperty(d.styleId, "fill-opacity", (s.fillOpacity ?? 0.14) * k);
      if (d.type === "line") map.setPaintProperty(d.styleId, "line-opacity", d.base * k);
      if (d.type === "circle") map.setPaintProperty(d.styleId, "circle-opacity", k);
    });

  if (typeof applyRasterVisibility === "function") applyRasterVisibility();
  $("#opacity").disabled = !!isBase;
  $("#opacity-value").textContent = Math.round(k * 100) + "%";
}

function syncOpacityControl(v) {
  const input = $("#opacity");
  input.value = Math.round(v * 100);
  fillTrack(input, input.value);
  $("#opacity-value").textContent = Math.round(v * 100) + "%";
}

/* ---------------- واجهة اللوحة ---------------- */

function buildTimeline() {
  const order = state.layers.slice().sort((a, b) => a.sort_order - b.sort_order).reverse(); // الأقدم أولاً
  state.timelineOrder = order;

  const slider = $("#timeline");
  const domain = yearDomain();
  slider.min = String(domain[0]);
  slider.max = String(domain[1]);
  slider.step = "1";

  // وقفات العصور = قفزات سريعة لنقطة تمثيل داخل العصر
  const stops = $("#timeline-stops");
  stops.innerHTML = "";
  order.forEach((l, i) => {
    const b = document.createElement("button");
    b.className = "stop";
    b.dataset.idx = String(i);
    b.dataset.year = String(eraAnchorYear(l));
    b.innerHTML = `<b>${pick(l, "title")}</b>${l.period_ar || l.period_en || ""}`;
    b.addEventListener("click", () => setYear(eraAnchorYear(l)));
    stops.appendChild(b);
  });

  // علامات الأحداث الموثقة على المحور الزمني
  const ticks = $("#tl-ticks");
  ticks.innerHTML = "";
  (state.events || []).forEach((ev) => {
    const t = document.createElement("button");
    t.className = "tl-tick" + (ev.year === state.year ? " at" : "");
    t.style.left = yearPct(ev.year) + "%";
    t.dataset.year = String(ev.year);
    t.dataset.ev = ev.id;
    t.title = `${fmtYear(ev.year)} · ${pick(ev, "title")}`;
    t.innerHTML = `<span>${pick(ev, "title")}</span>`;
    t.addEventListener("click", () => {
      setYear(ev.year);
      if (ev.landmark_id) {
        const lm = state.landmarks.find((x) => x.id === ev.landmark_id);
        if (lm) setTimeout(() => onPinClick(lm), 60);
      }
    });
    ticks.appendChild(t);
  });

  if (!slider.dataset.bound) {
    slider.dataset.bound = "1";
    slider.addEventListener("input", () => setYear(Number(slider.value), { fromSlider: true }));
  }
  syncTimeline();
}

// مدى السنوات: من أقدم طبقة/حدث لآخر سنة
function yearDomain() {
  let lo = -330;
  let hi = 2026;
  (state.layers || []).forEach((l) => {
    if (l.year_from != null) lo = Math.min(lo, l.year_from);
    if (l.year_to != null) hi = Math.max(hi, l.year_to);
  });
  if (hi < 2026) hi = 2026;
  return [lo, hi];
}

function yearPct(y) {
  const [lo, hi] = yearDomain();
  return Math.max(0, Math.min(100, ((y - lo) / (hi - lo)) * 100));
}

// نقطة تمثيل العصر عند القفز إليه
function eraAnchorYear(l) {
  if (l.is_base) return 2026;
  if (l.id === "ptolemaic_300bc") return -250;
  if (l.id === "early_modern_1855_1915") return 1900;
  return Math.round(((l.year_from || 0) + (l.year_to || l.year_from || 0)) / 2);
}

// الطبقة المالكة للسنة (null = فترة بلا طبقة في النموذج)
function layerForYear(y) {
  const hist = (state.layers || []).filter((l) => !l.is_base && l._overlay);
  const hit = hist.find((l) => (l.year_from == null || y >= l.year_from) && (l.year_to == null || y <= l.year_to));
  if (hit) return hit;
  if (y > 1915) return (state.layers || []).find((l) => l.is_base) || null;
  return null;
}

// ===== القلب: تقطيع زمني حقيقي =====
function setYear(y, opts = {}) {
  const [lo, hi] = yearDomain();
  state.year = Math.max(lo, Math.min(hi, Math.round(y)));
  const owner = layerForYear(state.year);

  if (owner && owner.id !== state.activeLayerId) {
    // نبدّل الطبقة من غير ما نقفل ورقة القصة ولا نصفّر الشفافية مرتين
    state.activeLayerId = owner.id;
    state.visibleOverlaysOnly(owner.id);
    if (!owner.is_base) {
      state.opacity = owner.default_opacity ?? state.opacity;
      syncOpacityControl(state.opacity);
      applyOpacity();
    } else {
      state.opacity = 0;
      syncOpacityControl(0);
      applyOpacity();
    }
    buildLegend();
  } else if (!owner && state.activeLayerId !== "__gap__") {
    // سنة بلا طبقة في النموذج: نخبّي كل الإعيدات التاريخية بدل عرض طبقة خطأ
    state.activeLayerId = "__gap__";
    state.visibleOverlaysOnly(null);
    state.opacity = 0;
    syncOpacityControl(0);
    applyOpacity();
    buildLegend();
  }
  state.gapEra = !owner;

  applyYearFilter();
  refreshPinStates();
  syncTimeline();
  syncLayerRows();
  stopStoryAudio();
  if (typeof applyRasterVisibility === "function") applyRasterVisibility();
  if (typeof track === "function") {
    clearTimeout(state._eraT);
    state._eraT = setTimeout(() => track("era_view", { layer_id: state.activeLayerId, year: state.year }), 700);
  }
  if (!opts.fromSlider) $("#timeline").value = String(state.year);
  fillTrack($("#timeline"), String(state.year));
  return state.year;
}

// يخفي طبقة ويظهر أخرى (بلا إعادة بناء)
state.visibleOverlaysOnly = function (layerId) {
  (state.layers || []).filter((l) => l._overlay).forEach((l) => {
    const on = l.id === layerId;
    state.visible[l.id] = on;
    setLayerVisible(l.id, on);
  });
};

// فلتر السنة على كل عنصر مرسوم: year_from <= year <= year_to
function applyYearFilter() {
  const y = state.year;
  (state.drawn || []).forEach((d) => {
    const f = [
      "all",
      ["==", ["get", "kind"], d.kind],
      ["any", ["<=", ["get", "year_from"], y], ["!", ["has", "year_from"]]],
      ["any", [">=", ["get", "year_to"], y], ["!", ["has", "year_to"]]],
    ];
    map.setFilter(d.styleId, f);
  });
  let live = 0;
  const seen = new Set();
  (state.layers || []).forEach((l) => {
    if (!l._overlay) return;
    l._overlay.features.forEach((ft) => {
      const p = ft.properties;
      const ok = (p.year_from == null || p.year_from <= y) && (p.year_to == null || p.year_to >= y);
      if (ok && !seen.has(p.id) && p.layer === state.activeLayerId) {
        seen.add(p.id);
        live++;
      }
    });
  });
  const box = $("#era-count");
  if (box) box.textContent = `${live} / ${(state.drawn || []).filter((d) => d.layerId === state.activeLayerId).length ? countFeatures(state.activeLayerId) : 0}`;
  return live;
}

function countFeatures(layerId) {
  const l = (state.layers || []).find((x) => x.id === layerId);
  return l && l._overlay ? l._overlay.features.length : 0;
}

function syncTimeline() {
  const slider = $("#timeline");
  if (slider) slider.value = String(state.year);
  const owner = layerForYear(state.year);
  const idx = owner ? (state.timelineOrder || []).findIndex((l) => l.id === owner.id) : -1;
  $$(".stop").forEach((sp) => sp.classList.toggle("active", Number(sp.dataset.idx) === idx));
  $$(".tl-tick").forEach((tk) => tk.classList.toggle("at", Number(tk.dataset.year) === state.year));

  const yb = $("#era-year");
  const tb = $("#era-title");
  if (yb) yb.textContent = fmtYear(state.year);
  if (tb) {
    tb.textContent = owner && !owner.is_base
      ? pick(owner, "title")
      : state.gapEra
        ? (state.lang === "ar" ? "فترة بلا طبقة في النموذج (فراغ بيانات)" : "No layer in this model (data gap)")
        : (state.lang === "ar" ? "الخريطة المرجعية الحالية" : "Current reference base");
  }
}


function buildLayerRows() {
  const wrap = $("#layer-rows");
  wrap.innerHTML = "";

  state.layers
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .forEach((l) => {
      const row = document.createElement("div");
      row.className = "layer-row" + (l.is_base ? " locked" : "");
      row.dataset.layer = l.id;
      const nPins = state.landmarks.filter((x) => x.layer_id === l.id).length;

      const sw = document.createElement("span");
      sw.className = "swatch";
      sw.style.background = l.is_base ? "#8fa3b0" : KIND_STYLE.urban_extent.fill;
      if (l.id === "ptolemaic_300bc") sw.style.background = "#c98a2e";
      if (l.id === "early_modern_1855_1915") sw.style.background = "#7d9a5b";

      row.innerHTML = `
        <div class="lr-top">
          ${sw.outerHTML}
          <span class="lr-name">${pick(l, "title")}</span>
          <span class="lr-year">${l.period_ar || l.period_en || (l.is_base ? (state.lang === "ar" ? "أساس" : "base") : "")}</span>
          <span class="lr-count" title="${nPins} ${t("pins_count")}">${nPins} 📍</span>
          <span class="switch ${l.is_base ? "on" : ""}" data-switch="${l.id}"></span>
        </div>
        <p class="lr-sub">${l.is_base ? t("base_locked") : pick(l, "source_name")}</p>`;

      if (!l.is_base) {
        row.addEventListener("click", () => selectEra(l.id));
        row.querySelector("[data-switch]").addEventListener("click", (ev) => {
          ev.stopPropagation();
          state.visible[l.id] = !state.visible[l.id];
          setLayerVisible(l.id, state.visible[l.id]);
          if (state.visible[l.id]) {
            state.activeLayerId = l.id;
            refreshPinStates();
            syncTimeline();
          }
          syncLayerRows();
        });
      }
      wrap.appendChild(row);
    });
  syncLayerRows();
}

function syncLayerRows() {
  $$(".layer-row").forEach((row) => {
    const id = row.dataset.layer;
    row.classList.toggle("active", id === state.activeLayerId);
    const sw = row.querySelector("[data-switch]");
    if (sw) sw.classList.toggle("on", id === "current" ? true : !!state.visible[id]);
  });
}

function buildLegend() {
  const ul = $("#legend-list");
  ul.innerHTML = "";
  const layer = state.layers.find((l) => l.id === state.activeLayerId);
  const present = layer && layer._overlay
    ? Array.from(new Set(layer._overlay.features.map((f) => f.properties.kind)))
    : [];
  if (!present.length) {
    const li = document.createElement("li");
    li.innerHTML = `<span class="key"></span><span>${
      state.lang === "ar" ? "الأساس الحالي — بلا طبقة مخططة فوقه" : "Modern base — no planned overlay"
    }</span>`;
    ul.appendChild(li);
    return;
  }
  present.forEach((kind) => {
    const s = styleFor(kind);
    const li = document.createElement("li");
    const key = document.createElement("span");
    if (s.fill) {
      key.className = "key fill";
      key.style.background = s.fill;
      if (s.line) key.style.border = `1px solid ${s.line}`;
    } else {
      key.className = "key";
      key.style.borderTopColor = s.line;
      if (s.dash) key.style.borderTopStyle = "dashed";
    }
    li.appendChild(key);
    const label = document.createElement("span");
    label.textContent = state.lang === "ar" ? KIND_LABEL[kind][0] : KIND_LABEL[kind][1];
    li.appendChild(label);
    ul.appendChild(li);
  });
}

function buildSourceNotes() {
  const box = $("#source-notes");
  box.innerHTML = "";
  state.layers.forEach((l) => {
    const div = document.createElement("div");
    div.className = "src";
    div.innerHTML = `<b>${pick(l, "title")}</b> — ${pick(l, "source_name") || ""}${l.license_note ? `<br>${l.license_note}` : ""}`;
    box.appendChild(div);
  });

  // المنهجية من داخل ملف الطبقة (provenance) + مقياس التحقق المحسوب
  const mb = $("#method-body");
  if (mb) {
    const layer = state.layers.find((l) => l._overlay);
    const prov = (layer && layer._overlay.provenance) || {};
    const info = layer && layer._overlay.derivation_info;
    let extra = "";
    if (info && info.grid_rotation_deg != null) {
      extra = `<br>${t("axis_note")} <b>${info.angle_between_axes_deg}°</b> · ${state.lang === "ar" ? "إمالة المحور" : "axis bearing"} <b>${info.grid_rotation_deg}°</b>.`;
    }
    mb.innerHTML = `${prov.method_ar || t("method_body")}<br><code>python3 scripts/build_layers.py</code>${extra}`;
  }

  // قائمة المراجع بروابط
  const refsBox = $("#refs");
  if (refsBox) {
    refsBox.innerHTML = "";
    const seen = new Set();
    state.layers
      .filter((l) => l._overlay)
      .forEach((l) => ((l._overlay.provenance || {}).references || []).forEach((r) => {
        if (seen.has(r.id)) return;
        seen.add(r.id);
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = r.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = r.label_ar;
        li.appendChild(a);
        refsBox.appendChild(li);
      }));
  }
}

/* ---------------- الخرائط المصورة + المعايرة ---------------- */

function buildRasterRows() {
  const box = $("#raster-rows");
  if (!box) return;
  box.innerHTML = "";
  const list = state.rasters || [];
  if (!list.length) {
    const p2 = document.createElement("p");
    p2.className = "chips-empty";
    p2.textContent = state.lang === "ar" ? "لا توجد مصورات معرّفة" : "No scans defined";
    box.appendChild(p2);
    return;
  }
  list.forEach((r) => {
    const row = document.createElement("div");
    row.className = "raster-row" + (isCalibrated(r) ? " ready" : " pending");
    row.dataset.raster = r.id;
    const ok = isCalibrated(r);
    row.innerHTML = `
      <div class="lr-top">
        <span class="swatch raster"></span>
        <span class="lr-name">${pick(r, "title")}</span>
        <span class="badge ${ok ? "high" : "estimated"}">${ok ? "✅" : "📐"}</span>
      </div>
      <p class="lr-sub">${rasterStatusText(r, state.lang)}</p>
      <div class="raster-btns"></div>`;
    const btns = row.querySelector(".raster-btns");

    if (ok) {
      const tg = document.createElement("button");
      tg.className = "mini-btn" + (state.rasterOn[r.id] ? " on" : "");
      tg.textContent = state.lang === "ar" ? (state.rasterOn[r.id] ? "إخفاء" : "إظهار المصورة") : state.rasterOn[r.id] ? "Hide" : "Show";
      tg.addEventListener("click", () => {
        state.rasterOn[r.id] = !state.rasterOn[r.id];
        applyRasterVisibility();
        buildRasterRows();
        if (typeof track === "function") track("raster_toggle", { raster_id: r.id, on: !!state.rasterOn[r.id] });
      });
      btns.appendChild(tg);
    }

    const cal = document.createElement("button");
    cal.className = "mini-btn";
    cal.textContent = state.lang === "ar" ? (ok ? "أعد المعايرة" : "عاير الآن") : ok ? "Re-calibrate" : "Calibrate";
    cal.addEventListener("click", () => openCalibrator(r));
    btns.appendChild(cal);
    box.appendChild(row);
  });
}

// المصورة تظهر فقط لو الطبقة المالكة لها نشطة والمستخدم شغّلها
function applyRasterVisibility() {
  if (typeof syncRasterLayer !== "function") return;
  (state.rasters || []).forEach((r) => {
    const on = !!state.rasterOn[r.id] && r.layer_id === state.activeLayerId && !state.gapEra;
    syncRasterLayer(map, r);
    setRasterVisible(map, r, on, state.opacity || 1);
  });
}

let calibRaster = null;

function openCalibrator(raster) {
  if (typeof fitSimilarity !== "function") return;
  calibRaster = raster;
  rasterState.calibrating = raster.id;
  rasterState.picked = (((raster.calibration || {}).points) || []).map((q) => ({ ...q }));

  $("#calib").hidden = false;
  $("#calib-backdrop").hidden = false;
  $("#calib-sub").textContent = `${pick(raster, "title")} · ${raster.source_name_ar || raster.source_name || ""}`;

  const host = $("#calib-img");
  host.innerHTML = "";
  const img = document.createElement("img");
  img.src = raster.image_file;
  img.alt = pick(raster, "title");
  img.className = "calib-image";
  img.addEventListener("click", (ev) => {
    const sel = $("#calib-select");
    const ref = sel.value ? state.landmarks.find((l) => l.id === sel.value) : null;
    if (!ref) return toast(t("calib_point"));
    const bx = img.getBoundingClientRect();
    const ps = raster.calibration.pixel_size || [1000, 724];
    const natW = img.naturalWidth || ps[0];
    const natH = img.naturalHeight || ps[1];
    if (!bx.width || !bx.height) return;
    const px = Math.round(((ev.clientX - bx.left) / bx.width) * natW);
    const py = Math.round(((ev.clientY - bx.top) / bx.height) * natH);
    const rec = { label: ref.id, pixel: [px, py], lat: ref.coordinates[1], lon: ref.coordinates[0] };
    const ex = rasterState.picked.findIndex((q) => q.label === ref.id);
    if (ex >= 0) rasterState.picked[ex] = rec;
    else rasterState.picked.push(rec);
    renderCalib();
  });
  img.addEventListener("error", () => {
    host.innerHTML = `<div class="calib-missing">
      <b>${state.lang === "ar" ? "ملف المصورة مش موجود في المستودع" : "Scan file not in repo"}</b>
      <p>${state.lang === "ar" ? "المسحة التجارية مستثناة من Git. حطّ نسخة مرخّصة في نفس المسار (مثلاً David Rumsey Sheet 21 – Alexandria 1915) وبعدين كمّل المعايرة." : "The commercial thumbnail is excluded from Git. Drop a licensed scan at the same path (e.g. David Rumsey Sheet 21 – Alexandria 1915) and continue calibrating."}</p>
      <code>${raster.image_file}</code>
    </div>`;
  });
  host.appendChild(img);

  // قائمة المراجع: دبابيس العصر اللي إحداثياتها ممسوحة
  const sel = $("#calib-select");
  sel.innerHTML = "";
  const refs = state.landmarks.filter((l) => l.layer_id === raster.layer_id || l.confidence === "high");
  refs.forEach((lm) => {
    const o = document.createElement("option");
    o.value = lm.id;
    o.textContent = `${pick(lm, "name")} · ${lm.coordinates[1].toFixed(5)}, ${lm.coordinates[0].toFixed(5)}`;
    sel.appendChild(o);
  });
  if (!sel.value && sel.options.length) sel.value = sel.options[0].value;
  renderCalib();
}

function renderCalib() {
  const list = $("#calib-list");
  const fit = rasterState.picked.length >= 3 ? fitSimilarity(rasterState.picked) : null;
  list.innerHTML = "";
  rasterState.picked.forEach((q, i) => {
    const li = document.createElement("li");
    const lm = state.landmarks.find((l) => l.id === q.label);
    li.innerHTML = `<b>${i + 1}. ${lm ? pick(lm, "name") : q.label}</b> <code>${Math.round(q.pixel[0])},${Math.round(
      q.pixel[1]
    )}</code>${fit && fit.residuals_m ? ` <em>${fit.residuals_m[i]} م</em>` : ""}`;
    const del = document.createElement("button");
    del.className = "mini-btn";
    del.textContent = "×";
    del.addEventListener("click", () => {
      rasterState.picked.splice(i, 1);
      renderCalib();
    });
    li.appendChild(del);
    list.appendChild(li);
  });

  const ps = (calibRaster && calibRaster.calibration.pixel_size) || [1000, 724];
  $$("#calib-img .calib-mark").forEach((m) => m.remove());
  rasterState.picked.forEach((q, i) => {
    const mk = document.createElement("span");
    mk.className = "calib-mark";
    mk.style.left = (q.pixel[0] / ps[0]) * 100 + "%";
    mk.style.top = (q.pixel[1] / ps[1]) * 100 + "%";
    mk.textContent = String(i + 1);
    $("#calib-img").appendChild(mk);
  });

  const box = $("#calib-fit");
  if (fit) {
    box.innerHTML = `
      <div class="m-row"><span>${state.lang === "ar" ? "المقياس" : "scale"}</span><b>${fit.scale_m_per_px.toFixed(3)} م/بكسل</b></div>
      <div class="m-row"><span>${state.lang === "ar" ? "الدوران" : "rotation"}</span><b>${fit.rotation_deg.toFixed(2)}°</b></div>
      <div class="m-row"><span>${state.lang === "ar" ? "متوسط الباقي" : "RMS"}</span><b>${fit.rms_m} م</b></div>
      <div class="m-row"><span>${state.lang === "ar" ? "أسوأ باقٍ" : "max residual"}</span><b>${fit.max_residual_m} م</b></div>
      ${
        fit.max_residual_m > 120
          ? `<p class="m-note warn">${
              state.lang === "ar"
                ? "البواقي كبيرة: زوّد نقاط تحكم أو استخدم مصورة أعلى دقة — المطابقة دي تتحسب تقديرية مش مؤكدة."
                : "Residuals are large: add control points or use a sharper scan — this fit stays flagged as estimated."
            }</p>`
          : ""
      }`;
  } else {
    box.innerHTML = `<p class="m-note">${
      state.lang === "ar" ? `عالأقل 3 نقاط (عندك ${rasterState.picked.length})` : `need at least 3 points (have ${rasterState.picked.length})`
    }</p>`;
  }
  $("#calib-apply").disabled = !fit;
}

function closeCalibrator() {
  $("#calib").hidden = true;
  $("#calib-backdrop").hidden = true;
  rasterState.calibrating = null;
}

function bindRasterUI() {
  const c = $("#calib-close");
  if (c) c.addEventListener("click", closeCalibrator);
  const bk = $("#calib-backdrop");
  if (bk) bk.addEventListener("click", closeCalibrator);

  const ap = $("#calib-apply");
  if (ap)
    ap.addEventListener("click", () => {
      const cal = applyCalibration(calibRaster);
      if (!cal) return toast(state.lang === "ar" ? "المطابقة فشلت" : "fit failed");
      if (cal.max_residual_m > 120)
        toast(state.lang === "ar" ? `مطبّقة لكن البواقي ${cal.max_residual_m} م — عليها علامة تقديري` : `applied, but ${cal.max_residual_m} m residual`);
      else toast(state.lang === "ar" ? `اتعايرت · بواقي ${cal.rms_m} م` : `calibrated · ${cal.rms_m} m residual`);
      state.rasterOn[calibRaster.id] = true;
      applyRasterVisibility();
      buildRasterRows();
      if (typeof track === "function") track("raster_calibrate", { raster_id: calibRaster.id, rms_m: cal.rms_m, points: cal.points.length });
      closeCalibrator();
    });

  const rs = $("#calib-reset");
  if (rs)
    rs.addEventListener("click", () => {
      rasterState.picked = [];
      renderCalib();
    });

  const ex = $("#calib-export");
  if (ex)
    ex.addEventListener("click", () => {
      const payload = JSON.stringify({ id: calibRaster && calibRaster.id, calibration: calibRaster && calibRaster.calibration }, null, 2);
      const blob = new Blob([payload], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = (calibRaster ? calibRaster.id : "raster") + "-calibration.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    });
}

/* ---------------- الجولة (retention) ---------------- */

function buildTour() {
  const strip = $("#tour-strip");
  const tours = (state.tours || []).filter((t) => t && t.landmark_ids && t.landmark_ids.length);
  if (!tours.length) {
    strip.hidden = true;
    return;
  }
  if (state.activeTour >= tours.length) state.activeTour = 0;
  strip.hidden = false;

  const tabs = $("#tour-tabs");
  tabs.innerHTML = "";
  tours.forEach((tour, i) => {
    const b = document.createElement("button");
    b.className = "tour-tab" + (i === state.activeTour ? " active" : "");
    b.innerHTML = `🚶 ${pick(tour, "title")}`;
    b.addEventListener("click", () => {
      state.activeTour = i;
      buildTour();
    });
    tabs.appendChild(b);
  });

  const tour = tours[state.activeTour];
  const steps = tour.landmark_ids.map((id) => state.landmarks.find((l) => l.id === id)).filter(Boolean);
  const durLabel = state.lang === "ar" ? "دقيقة" : "min";
  const stopLabel = state.lang === "ar" ? "محطات" : "stops";
  $("#tour-title").innerHTML = `<b>${pick(tour, "title")}</b> <span>· ${tour.duration_min} ${durLabel} · ${stopLabel} ${steps.length}</span>`;

  const wrap = $("#tour-steps");
  wrap.innerHTML = "";
  const resume = typeof lastUnseenOf === "function" ? lastUnseenOf(tour) : 0;
  // استرجاع الخطوات المنجزة من tour_progress المحفوظة (المستخدم يكمل من حيث وقف)
  if (typeof tourProgressOf === "function") {
    const done = tourProgressOf(tour.id);
    if (done) tour.landmark_ids.slice(0, done).forEach((id) => state.doneSteps.add(id));
  }
  steps.forEach((lm, i) => {
    const b = document.createElement("button");
    b.className = "tour-step" + (state.doneSteps.has(lm.id) ? " done" : "");
    b.dataset.lm = lm.id;
    b.innerHTML = `<i>${i + 1}</i> ${pick(lm, "name")}`;
    b.addEventListener("click", () => {
      state.doneSteps.add(lm.id);
      if (typeof tourStarted === "function") tourStarted(tour, i, lm);
      $$(".tour-step").forEach((x) => x.classList.toggle("done", state.doneSteps.has(x.dataset.lm)));
      onPinClick(lm, "tour");
    });
    wrap.appendChild(b);
  });

  const rbox = $("#tour-resume");
  if (rbox) {
    if (resume > 0 && resume < steps.length) {
      rbox.hidden = false;
      rbox.innerHTML = `<button class="mini-btn" id="tour-resume-btn">▶ ${t("resume_tour")} (${resume}/${steps.length})</button>`;
      rbox.querySelector("#tour-resume-btn").addEventListener("click", () => onPinClick(steps[resume], "resume"));
    } else {
      rbox.hidden = true;
      rbox.innerHTML = "";
    }
  }
}

/* ---------------- التحكم ---------------- */

$("#opacity").addEventListener("input", (ev) => {
  state.opacity = Number(ev.target.value) / 100;
  fillTrack(ev.target, ev.target.value);
  applyOpacity();
});

$$(".preset").forEach((btn) =>
  btn.addEventListener("click", () => {
    const p = btn.dataset.preset;
    $$(".preset").forEach((b) => b.classList.toggle("active", b === btn));
    if (typeof track === "function") track("preset", { preset: p });
    if (p === "present") {
      selectEra("current");
      syncOpacityControl(0);
    } else if (p === "past") {
      selectEra("ptolemaic_300bc");
      state.opacity = 1;
      syncOpacityControl(1);
      applyOpacity();
    } else {
      selectEra("ptolemaic_300bc");
      state.opacity = 0.5;
      syncOpacityControl(0.5);
      applyOpacity();
    }
  })
);

$("#sheet-close").addEventListener("click", closeStory);
$("#sheet-backdrop").addEventListener("click", closeStory);

$("#btn-reset").addEventListener("click", () => {
  map.easeTo({ center: ALEXANDREIA.center, zoom: ALEXANDREIA.zoom, duration: 600 });
});

$("#btn-locate").addEventListener("click", () => {
  if (typeof track === "function") track("gps_click", {});
  if (!navigator.geolocation) {
    if (typeof track === "function") track("gps_fail", {});
    return toast(t("locate_fail"));
  }
  $("#btn-locate").classList.add("on");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { longitude, latitude } = pos.coords;
      if (!state._userMarker) {
        const el = document.createElement("div");
        el.className = "user-dot";
        state._userMarker = new maplibregl.Marker({ element: el }).setLngLat([longitude, latitude]).addTo(map);
      } else {
        state._userMarker.setLngLat([longitude, latitude]);
      }
      map.easeTo({ center: [longitude, latitude], zoom: 15, duration: 900 });
      toast(t("locate_ok"));
      $("#btn-locate").classList.remove("on");
    },
    () => {
      $("#btn-locate").classList.remove("on");
      toast(t("locate_fail"));
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
});

// اللوحة على الموبايل
$("#panel-close").addEventListener("click", () => $("#panel").classList.add("hidden"));
$("#panel-open").addEventListener("click", () => $("#panel").classList.toggle("hidden"));
if (window.innerWidth <= 860) $("#panel").classList.add("hidden");

// اللغة
$("#btn-lang").addEventListener("click", () => {
  state.lang = state.lang === "ar" ? "en" : "ar";
  if (typeof track === "function") track("lang_switch", { lang: state.lang });
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  $("#btn-lang").textContent = state.lang === "ar" ? "EN" : "ع";
  applyStaticI18n();
  buildTimeline();
  buildLayerRows();
  buildLegend();
  buildSourceNotes();
  buildTour();
  refreshPinStates();
  if (activeLandmark.id) {
    const lm = state.landmarks.find((l) => l.id === activeLandmark.id);
    if (lm) openStory(lm);
  }
});

// اختصارات الكيبورد
window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") closeStory();
  if (ev.key === "ArrowLeft") { setYear(state.year - (ev.shiftKey ? -10 : -1)); ev.preventDefault(); return; }
  if (ev.key === "ArrowRight") { setYear(state.year + (ev.shiftKey ? 10 : 1)); ev.preventDefault(); return; }
  if (["1", "2", "3"].includes(ev.key) && state.timelineOrder) {
    const layer = state.timelineOrder[Number(ev.key) - 1];
    if (layer) selectEra(layer.id);
  }
});
