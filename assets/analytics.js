/* ============================================================================
   analytics.js — قياس الاحتفاظ (retention) على نفس حقول db/schema.sql
   جدولان: story_open_events  +  tour_progress
   - كل حدث ليه row في localStorage (circuit مفتوح: يشتغل بلا سيرفر)
   - لو data/config.json فيه api_base، الأحداث تتبعت POST على /events
     وتدبيس الحالة في localStorage للجلسات الجاية (queue + flush)
   ========================================================================== */

const ANALYTICS_KEY = "bigdeab.analytics.v1";
const SESSION_KEY = "bigdeab.session.v1";
const TOUR_KEY = "bigdeab.tourprogress.v1";

const analytics = {
  events: [],
  session: null,
  apiBase: null,
  pending: 0,
  sent: 0,
  failed: 0,
  tourState: {},
};

function nowISO() {
  return new Date().toISOString();
}

function lsGet(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function lsSet(key, val) {
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch (e) {
    return false;
  }
}

// معرّف جلسة + معرّف جهاز مجهول (بدون أي بيانات شخصية)
function ensureSession() {
  let s = lsGet(SESSION_KEY, null);
  if (!s || !s.session_id) {
    s = {
      session_id: "s" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
      anon_id: "a" + Math.random().toString(36).slice(2, 10),
      started_at: nowISO(),
      era_start: null,
    };
    lsSet(SESSION_KEY, s);
  }
  analytics.session = s;
  return s;
}

function loadEvents() {
  analytics.events = lsGet(ANALYTICS_KEY, []);
  analytics.tourState = lsGet(TOUR_KEY, {});
}

function saveEvents() {
  // بنقصّ القديمة لو التطور طال: آخر 400 حدث كفايا للوحة
  const cut = analytics.events.slice(-400);
  lsSet(ANALYTICS_KEY, cut);
  analytics.events = cut;
}

async function loadConfig() {
  try {
    const r = await fetch("data/config.json", { cache: "no-store" });
    if (!r.ok) return;
    const cfg = await r.json();
    analytics.apiBase = cfg.api_base || null;
  } catch (e) {
    /* ملف الإعداد اختياري */
  }
}

// ===== الإرسال: POST لو فيه سيرفر، وإلا queue محلي =====
async function flush() {
  if (!analytics.apiBase) return { sent: 0, offline: true };
  const queue = lsGet("bigdeab.queue.v1", []);
  if (!queue.length) return { sent: 0, offline: false };
  try {
    const r = await fetch(analytics.apiBase.replace(/\/$/, "") + "/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events: queue }),
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    analytics.sent += queue.length;
    lsSet("bigdeab.queue.v1", []);
    return { sent: queue.length, offline: false };
  } catch (e) {
    analytics.failed += queue.length;
    return { sent: 0, offline: true, error: String(e.message || e) };
  }
}

/**
 * تسجّل حدث. النوعين الرئيسيين مطابقين لأعمدة الـ schema:
 *  story_open_events: session_id, landmark_id, layer_id, opened_at, read_full, dwell_ms, source
 *  tour_progress:     session_id, tour_id, step_index, landmark_id, completed_at
 */
function track(kind, payload = {}) {
  const s = ensureSession();
  const ev = {
    kind,
    session_id: s.session_id,
    anon_id: s.anon_id,
    ts: nowISO(),
    year: window.__appState && window.__appState.year != null ? window.__appState.year : null,
    lang: (window.__appState && window.__appState.lang) || "ar",
    ...payload,
  };
  analytics.events.push(ev);
  saveEvents();
  if (analytics.apiBase) {
    const q = lsGet("bigdeab.queue.v1", []);
    q.push(ev);
    lsSet("bigdeab.queue.v1", q.slice(-200));
    analytics.pending = q.length;
    if (q.length >= 12) flush();
  }
  renderMetrics();
  return ev;
}

// ===== الدبابيس =====
let openSince = null;

function storyOpened(lm, source) {
  openSince = Date.now();
  track("story_open", {
    landmark_id: lm.id,
    layer_id: lm.layer_id,
    category: lm.category,
    confidence: lm.confidence,
    source, // 'pin' | 'tour' | 'timeline' | 'search'
  });
}

function storyReadFull(lm) {
  track("story_read_full", { landmark_id: lm.id, layer_id: lm.layer_id });
}

function storyClosed(lm) {
  const dwell = openSince ? Date.now() - openSince : 0;
  openSince = null;
  if (lm) track("story_close", { landmark_id: lm.id, dwell_ms: dwell });
}

// ===== الجولات =====
function tourStarted(tour, index, lm) {
  const st = analytics.tourState[tour.id] || { steps: [], completed_at: null, started_at: nowISO() };
  if (!st.steps.includes(lm.id)) {
    st.steps.push(lm.id);
    st[tour.landmark_ids.indexOf(lm.id)] = { step_index: tour.landmark_ids.indexOf(lm.id), done_at: nowISO() };
  }
  st.started_at = st.started_at || nowISO();
  analytics.tourState[tour.id] = st;
  lsSet(TOUR_KEY, analytics.tourState);
  track("tour_step", { tour_id: tour.id, step_index: index, landmark_id: lm.id, steps_done: st.steps.length });
  const total = tour.landmark_ids.length;
  if (st.steps.length >= total && !st.completed_at) {
    st.completed_at = nowISO();
    lsSet(TOUR_KEY, analytics.tourState);
    track("tour_complete", { tour_id: tour.id, stops: total, seconds: Math.round((Date.now() - new Date(st.started_at)) / 1000) });
  }
  renderMetrics();
}

function tourProgressOf(tourId) {
  const st = analytics.tourState[tourId];
  return st ? st.steps.length : 0;
}

function lastUnseenOf(tour) {
  const st = analytics.tourState[tour.id];
  if (!st || !st.steps.length) return 0;
  const idx = tour.landmark_ids.findIndex((id) => !st.steps.includes(id));
  return idx < 0 ? 0 : idx;
}

// ===== لوحة القياس =====
function computeMetrics() {
  const ev = analytics.events;
  const opens = ev.filter((e) => e.kind === "story_open");
  const reads = ev.filter((e) => e.kind === "story_read_full");
  const closes = ev.filter((e) => e.kind === "story_close");
  const stepEvs = ev.filter((e) => e.kind === "tour_step");
  const done = ev.filter((e) => e.kind === "tour_complete");
  const uniquePins = new Set(opens.map((e) => e.landmark_id)).size;
  const dwells = closes.map((e) => e.dwell_ms).filter((x) => x > 0).sort((a, b) => a - b);
  const med = dwells.length ? dwells[Math.floor(dwells.length / 2)] : 0;
  const perPin = {};
  opens.forEach((e) => {
    perPin[e.landmark_id] = (perPin[e.landmark_id] || 0) + 1;
  });
  return {
    opens: opens.length,
    uniquePins,
    readFull: reads.length,
    readFullPct: opens.length ? Math.round((reads.length / opens.length) * 100) : 0,
    tourSteps: stepEvs.length,
    toursCompleted: done.length,
    medianDwellS: Math.round(med / 100) / 10,
    topPins: Object.entries(perPin).sort((a, b) => b[1] - a[1]).slice(0, 3),
    sessions: new Set(ev.map((e) => e.session_id)).size,
  };
}

function exportJSON() {
  const blob = new Blob(
    [JSON.stringify({ exported_at: nowISO(), session: analytics.session, events: analytics.events, tours: analytics.tourState }, null, 2)],
    { type: "application/json" }
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "bigdeab-events-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

function initAnalytics(appState) {
  window.__appState = appState;
  ensureSession();
  loadEvents();
  return loadConfig().then(() => analytics);
}

/* ---------- اللوحة: بتتحدّث مع كل حدث ---------- */
function renderMetrics() {
  const box = typeof document !== "undefined" ? document.getElementById("metrics-box") : null;
  if (!box) return;
  const ar = (!window.__appState || window.__appState.lang !== "en");
  const m = computeMetrics();
  const lmName = (id) => {
    const lms = (window.__appState && window.__appState.landmarks) || [];
    const lm = lms.find((x) => x.id === id);
    if (!lm) return id;
    return ar ? lm.name_ar : lm.name_en || lm.name_ar;
  };
  const rows = [
    [ar ? "قصص مفتوحة" : "Stories opened", m.opens],
    [ar ? "دبابيس مختلفة" : "Distinct pins", m.uniquePins],
    [ar ? "قصة كاملة (أكمل القصة)" : "Full story reads", `${m.readFull} (${m.readFullPct}%)`],
    [ar ? "متوسط بقاء الدبوس" : "Median dwell", `${m.medianDwellS}s`],
    [ar ? "خطوات جولة" : "Tour steps", m.tourSteps],
    [ar ? "جولات مكتملة" : "Tours completed", m.toursCompleted],
    [ar ? "جلسات مسجّلة" : "Sessions", m.sessions],
  ];
  box.innerHTML =
    rows.map(([k, v]) => `<div class="m-row"><span>${k}</span><b>${v}</b></div>`).join("") +
    `<div class="m-bar"><i style="width:${Math.min(100, m.readFullPct)}%"></i></div>
     <div class="m-row"><span>${ar ? "نسبة قراءة القصة كاملة" : "Read-full rate"}</span><b>${m.readFullPct}%</b></div>` +
    (m.topPins.length
      ? `<div class="m-note">${ar ? "الأكثر فتحاً: " : "Most opened: "}${m.topPins
          .map(([id, n]) => `${lmName(id)} (${n})`)
          .join(" · ")}</div>`
      : "") +
    `<div class="m-actions">
       <button class="mini-btn" id="m-export">${ar ? "تصدير JSON" : "Export JSON"}</button>
       <button class="mini-btn" id="m-flush">${ar ? "إرسال للمؤر" : "Flush to API"}</button>
       <button class="mini-btn" id="m-clear">${ar ? "تصفير" : "Reset"}</button>
     </div>
     <div class="m-note">${
       analytics.apiBase
         ? (ar ? "الارسال لـ " : "Posting to ") + analytics.apiBase + (analytics.pending ? ` · ${analytics.pending} queued` : "")
         : ar ? "لا يوجد api_base في data/config.json — القياس بيتخزّن في المتصفح فقط"
              : "No api_base in data/config.json — events stay in this browser"
     }</div>`;

  const on = (id, fn) => {
    const b = box.querySelector("#" + id);
    if (b) b.addEventListener("click", fn);
  };
  on("m-export", exportJSON);
  on("m-flush", () => flush().then(renderMetrics));
  on("m-clear", () => {
    analytics.events = [];
    analytics.tourState = {};
    lsSet(ANALYTICS_KEY, []);
    lsSet(TOUR_KEY, {});
    lsSet("bigdeab.queue.v1", []);
    renderMetrics();
  });
}
