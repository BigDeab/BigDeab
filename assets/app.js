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
  urban_extent:    { fill: "#c98a2e", fillOpacity: 0.15, line: "#9a6a17", lineWidth: 1.8, dash: [2, 2] },
  urban_expansion: { fill: "#7d9a5b", fillOpacity: 0.17, line: "#5a7440", lineWidth: 1.5, dash: [3, 3] },
  royal_quarter:   { fill: "#8f6fb0", fillOpacity: 0.20, line: "#6b4c8c", lineWidth: 1.2, dash: [2, 2] },
  pharos:          { fill: "#d8b98a", fillOpacity: 0.30, line: "#9a6a17", lineWidth: 1.4 },
  quarter:         { fill: "#c07f5a", fillOpacity: 0.14, line: "#9c5734", lineWidth: 1.2, dash: [2, 2] },
  port:            { fill: "#3d7ea6", fillOpacity: 0.28, line: "#275a79", lineWidth: 1.5 },
  coastline:       { line: "#1f7a8c", lineWidth: 2.8, dash: [6, 4] },
  causeway:        { line: "#8a5d14", lineWidth: 5.5 },
  street_major:    { line: "#a8452a", lineWidth: 3.2 },
  street_minor:    { line: "#b0705c", lineWidth: 1.4, dash: [4, 3] },
  rail:            { line: "#2f3b45", lineWidth: 2.6, dash: [7, 4] },
};

// مفتاح الخريطة ( Legend ) بالعربي/الإنجليزي
const KIND_LABEL = {
  urban_extent:    ["نطاق المسور القديم", "Ancient city extent"],
  urban_expansion: ["نطاق التوسع", "Urban expansion"],
  royal_quarter:   ["حي ملكي / مناطق مغمورة", "Royal quarter / sunken area"],
  pharos:          ["جزيرة فاروس", "Island of Pharos"],
  quarter:         ["حي / منطقة", "District"],
  port:            ["ميناء وحوض", "Harbour basin"],
  coastline:       ["خط ساحل تاريخي", "Historic shoreline"],
  causeway:        ["جسر / ممر أرضي", "Causeway"],
  street_major:    ["شارع رئيسي", "Major street"],
  street_minor:    ["شبكة شوارع", "Street grid"],
  rail:            ["سكة حديد", "Railway"],
};

const CATEGORY_ICON = {
  monument: "🏛️",
  street: "🚏",
  port: "⚓",
  lost_site: "🌀",
};

const I18N = {
  app_title:      ["إسكندرية عبر الزمن", "Alexandria Through Time"],
  app_sub:        ["نموذج أولي · 3 طبقات زمنية", "Prototype · 3 time layers"],
  layers:         ["الطبقات", "Layers"],
  opacity:        ["شفافية الطبقة النشطة", "Active layer opacity"],
  legend:         ["مفتاح الخريطة", "Legend"],
  sources:        ["المصادر والرخصة", "Sources & licence"],
  disclaimer:     [
      "تنويه مصداقية: بعض الخطوط في الطبقات القديمة إعادة بناء أثرية تقريبية (مستوحاة من خريطة محمود بك الفلكي 1866/1872) وليست مسحاً دقيقاً 100٪. أي خط أو دبوس عليه علامة «تقديري» يعني أن موضعه مستنتج وليس مؤكداً بمسح أثري.",
      "Credibility note: several lines in the older layers are approximate archaeological reconstructions (after Mahmoud Bey El-Falaki, 1866/1872), not a 100% survey. Anything marked “estimated” is inferred, not excavated position.",
  ],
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
  markers: [],          // { marker, el, lm }
  doneSteps: new Set(),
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
              "line-opacity": 0.92 * state.opacity,
              ...(s.dash ? { "line-dasharray": s.dash } : {}),
            },
          });
          state.drawn.push({ styleId, layerId: layer.id, kind, type: "line", base: 0.92 });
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
  const est = p.confidence === "estimated";
  const html = `
    <div class="ft-name">${state.lang === "ar" ? p.name_ar : p.name_en || p.name_ar}</div>
    <div class="badges" style="margin:4px 0 6px">
      <span class="badge layer">${pick(layer, "title")} · ${layer.period_ar || layer.period_en || ""}</span>
      <span class="badge ${est ? "estimated" : "high"}">${est ? t("estimated") : t("high")}</span>
    </div>
    <div class="ft-note">${p.note_ar || p.note_en || ""}</div>`;
  new maplibregl.Popup({ maxWidth: "280px", offset: 8 }).setLngLat(lngLat).setHTML(html).addTo(map);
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
  state.markers.forEach(({ el, lm }) => {
    const isCurrent = lm.layer_id === "current";
    el.classList.toggle("dim", lm.layer_id !== state.activeLayerId);
    el.classList.toggle("current", isCurrent);
    el.classList.toggle("active", lm.id === activeLandmark.id);
  });
}

/* ---------------- ورقة القصة ---------------- */

function openStory(lm) {
  activeLandmark.id = lm.id;
  refreshPinStates();

  const layer = state.layers.find((l) => l.id === lm.layer_id) || {};
  const est = lm.confidence === "estimated";
  const catLabel = {
    monument: ["معلم", "Monument"],
    street: ["شارع / محور", "Street"],
    port: ["ميناء", "Port"],
    lost_site: ["موقع اندثر", "Lost site"],
  }[lm.category] || [lm.category, lm.category];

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
        <div><b>${t("confidence")}:</b> ${est ? t("estimated") : t("high")} · ${lm.coordinates[1].toFixed(4)}, ${lm.coordinates[0].toFixed(4)}</div>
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
  Object.keys(KIND_LABEL).forEach((kind) => {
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
    div.innerHTML = `<b>${pick(l, "title")}</b> — ${pick(l, "source_name") || ""}${
      l.license_note ? `<br>${l.license_note}` : ""
    }`;
    box.appendChild(div);
  });
}

/* ---------------- الجولة (retention) ---------------- */

function buildTour() {
  const tour = state.tours[0];
  const strip = $("#tour-strip");
  if (!tour) {
    strip.hidden = true;
    return;
  }

  const steps = tour.landmark_ids.map((id) => state.landmarks.find((l) => l.id === id)).filter(Boolean);
  strip.hidden = false;
  const durLabel = state.lang === "ar" ? "دقيقة" : "min";
  strip.innerHTML = `
    <div class="tour-title">🚶 <b>${pick(tour, "title")}</b> <span>· ${tour.duration_min} ${durLabel} · ${
      state.lang === "ar" ? "محطات" : "stops"
    } ${steps.length}</span></div>
    <div class="tour-steps"></div>`;

  const wrap = strip.querySelector(".tour-steps");
  steps.forEach((lm, i) => {
    const b = document.createElement("button");
    b.className = "tour-step" + (state.doneSteps.has(lm.id) ? " done" : "");
    b.dataset.lm = lm.id;
    b.innerHTML = `<i>${i + 1}</i> ${pick(lm, "name")}`;
    b.addEventListener("click", () => {
      state.doneSteps.add(lm.id);
      $$(".tour-step").forEach((s) => s.classList.toggle("done", state.doneSteps.has(s.dataset.lm)));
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
