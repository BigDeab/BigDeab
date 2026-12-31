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
  pin_hint:       ["الدبابيس الباهتة تنتمي لعصر آخر — اضغط عليها للانتقال إليه", "Faded pins belong to another era — tap one to jump there"],
  close:          ["إغلاق", "Close"],
  preset_past:    ["الماضي", "Past"],
  preset_blend:   ["خليط 50%", "Blend 50%"],
  preset_present: ["الحاضر", "Present"],
  locate:         ["موقعي (GPS)", "My location (GPS)"],
  reset_view:     ["إعادة ضبط المنظور", "Reset view"],
};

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
])
  .then(async ([layers, landmarks, tours]) => {
    state.layers = layers;
    state.landmarks = landmarks;
    state.tours = tours;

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
      buildPins();
      buildLegend();
      buildTimeline();
      buildLayerRows();
      bindFilterAll();
      buildSourceNotes();
      buildTour();
      applyStaticI18n();
      syncOpacityControl(state.opacity);
      const firstHistoric = state.timelineOrder.find((l) => !l.is_base);
      selectEra(firstHistoric ? firstHistoric.id : state.layers[0].id);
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

function onPinClick(lm) {
  // دبوس من عصر غير الظاهر ← نقفز للعصر بتاعه الأول
  if (lm.layer_id !== state.activeLayerId && state.layers.find((l) => l.id === lm.layer_id)) {
    selectEra(lm.layer_id, { keepSheet: false });
  }
  openStory(lm);
}

function refreshPinStates() {
  let shown = 0;
  state.markers.forEach(({ el, wrap, lm }) => {
    const isCurrent = lm.layer_id === "current";
    const off = state.hiddenCats.has(lm.category);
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

// رقائق فلترة بأنواع هذا العصر فقط
function buildChips() {
  const box = $("#chips");
  if (!box) return;
  const inEra = state.landmarks.filter((l) => l.layer_id === state.activeLayerId);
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

function openStory(lm) {
  activeLandmark.id = lm.id;
  refreshPinStates();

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

  const goBtn = $("#story-go");
  if (goBtn) {
    goBtn.addEventListener("click", () => {
      selectEra(lm.layer_id);
      openStory(lm);
    });
  }
  $("#story-close-btn").addEventListener("click", closeStory);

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
  state.activeLayerId = layerId;
  const layer = state.layers.find((l) => l.id === layerId);
  buildLegend();

  // الطبقة النشطة تُظهر نفسها، والباقي يخفى (سلوك شريط العصور)
  visibleOverlays().forEach((l) => {
    const on = l.id === layerId;
    state.visible[l.id] = on;
    setLayerVisible(l.id, on);
  });

  if (layer && !layer.is_base) {
    // الشفافية الافتراضية للـ Slider كما هي في جدول layers
    state.opacity = layer.default_opacity ?? state.opacity;
    syncOpacityControl(state.opacity);
    applyOpacity();
  } else if (layer && layer.is_base) {
    // رجوع للحاضر: الأساس المرجعي فقط، والشريط بلا قيمة
    state.opacity = 0;
    syncOpacityControl(0);
    applyOpacity();
  }

  refreshPinStates();
  syncTimeline();
  syncLayerRows();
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
  slider.max = String(order.length - 1);
  slider.min = "0";

  const stops = $("#timeline-stops");
  stops.innerHTML = "";
  order.forEach((l, i) => {
    const b = document.createElement("button");
    b.className = "stop";
    b.dataset.idx = String(i);
    b.innerHTML = `<b>${pick(l, "title")}</b>${l.period_ar || l.period_en || ""}`;
    b.addEventListener("click", () => {
      slider.value = String(i);
      fillTrack(slider, slider.value);
      selectEra(l.id);
    });
    stops.appendChild(b);
  });

  if (!slider.dataset.bound) {
    slider.dataset.bound = "1";
    slider.addEventListener("input", () => {
      fillTrack(slider, slider.value);
      const layer = state.timelineOrder[Number(slider.value)];
      if (layer) selectEra(layer.id);
    });
  }
  fillTrack(slider, slider.value);
  syncTimeline();
}

function syncTimeline() {
  const idx = state.timelineOrder ? state.timelineOrder.findIndex((l) => l.id === state.activeLayerId) : -1;
  const layer = state.layers.find((l) => l.id === state.activeLayerId);
  if (idx >= 0) {
    $("#timeline").value = String(idx);
    fillTrack($("#timeline"), $("#timeline").value);
  }
  $$(".stop").forEach((s) => s.classList.toggle("active", Number(s.dataset.idx) === idx));
  $("#era-year").textContent = layer ? pick(layer, "title") : "";
  $("#era-title").textContent = layer ? layer.period_ar || layer.period_en || "" : "";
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
  steps.forEach((lm, i) => {
    const b = document.createElement("button");
    b.className = "tour-step" + (state.doneSteps.has(lm.id) ? " done" : "");
    b.dataset.lm = lm.id;
    b.innerHTML = `<i>${i + 1}</i> ${pick(lm, "name")}`;
    b.addEventListener("click", () => {
      state.doneSteps.add(lm.id);
      $$(".tour-step").forEach((x) => x.classList.toggle("done", state.doneSteps.has(x.dataset.lm)));
      onPinClick(lm);
    });
    wrap.appendChild(b);
  });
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
  if (!navigator.geolocation) return toast(t("locate_fail"));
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
  if (["1", "2", "3"].includes(ev.key) && state.timelineOrder) {
    const layer = state.timelineOrder[Number(ev.key) - 1];
    if (layer) selectEra(layer.id);
  }
});
