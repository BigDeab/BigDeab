/* ============================================================================
   raster.js — طبقة خريطة تاريخية georeferenced + معايرة داخل المتصفح
   نفس رياضيات scripts/georeference.py (تشابه: مقياس + دوران + إزاحة)
   ========================================================================== */

const R_EARTH = 6371000.0;
const RAD = Math.PI / 180;

// إسقاط مسطح محلي بالأمتار — بنستخدم cos(lat) بتاعة النقطة نفسها
function geoEnu(lon, lat, lon0, lat0) {
  return [((lon - lon0) * RAD) * R_EARTH * Math.cos(lat * RAD), ((lat - lat0) * RAD) * R_EARTH];
}

function geoInv(e, n, lon0, lat0) {
  const lat = lat0 + n / R_EARTH / RAD;
  const lon = lon0 + e / (R_EARTH * Math.cos(lat * RAD)) / RAD;
  return [lon, lat];
}

// حل 2×2 على البيانات المتوسّطة (مستقرّ عددياً)
function solve2x2(M, v) {
  const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
  if (Math.abs(det) < 1e-12) return null;
  return [(v[0] * M[1][1] - v[1] * M[0][1]) / det, (M[0][0] * v[1] - M[1][0] * v[0]) / det];
}

/**
 * points: [{pixel:[x,y], lat, lon}, ...] — ثلاث نقاط على الأقل
 * بيرجّع: {a,b,tx,ty,lon0,lat0,scale_m_per_px,rotation_deg,rms_m,max_residual_m,residuals_m,points}
 */
function fitSimilarity(points) {
  if (!points || points.length < 3) return null;
  const n = points.length;
  let lon0 = 0;
  let lat0 = 0;
  points.forEach((p) => {
    lon0 += p.lon;
    lat0 += p.lat;
  });
  lon0 /= n;
  lat0 /= n;

  let mx = 0;
  let my = 0;
  let me = 0;
  let mn = 0;
  const enu = points.map((p) => geoEnu(p.lon, p.lat, lon0, lat0));
  points.forEach((p, i) => {
    mx += p.pixel[0];
    my += p.pixel[1];
    me += enu[i][0];
    mn += enu[i][1];
  });
  mx /= n;
  my /= n;
  me /= n;
  mn /= n;

  // [de;dn] = [a -b; b a]·[dx;dy]  ⇒  المشتقات تعطي:
  //   a·S = Σ(dx·de + dy·dn)   و   b·S = Σ(dy·de − dx·dn)   حيث S = Σ(dx²+dy²)
  const M = [[0, 0], [0, 0]];
  const v = [0, 0];
  for (let i = 0; i < n; i++) {
    const dx = points[i].pixel[0] - mx;
    const dy = points[i].pixel[1] - my;
    const de = enu[i][0] - me;
    const dn = enu[i][1] - mn;
    // من ∂/∂a:  a·S = Σ(dx·de + dy·dn)
    //    ومن ∂/∂b:  b·S = Σ(dx·dn − dy·de)
    M[0][0] += dx * dx + dy * dy;
    M[1][1] = M[0][0];
    v[0] += dx * de + dy * dn;
    v[1] += dx * dn - dy * de;
  }
  const ab = solve2x2(M, v);
  if (!ab) return null;
  const [a, b] = ab;
  const tx = me - (a * mx - b * my);
  const ty = mn - (b * mx + a * my);

  const residuals = points.map((p, i) => {
    const e = a * p.pixel[0] - b * p.pixel[1] + tx;
    const nn = b * p.pixel[0] + a * p.pixel[1] + ty;
    return Math.hypot(e - enu[i][0], nn - enu[i][1]);
  });
  const rms = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / n);

  return {
    a, b, tx, ty, lon0, lat0,
    scale_m_per_px: Math.hypot(a, b),
    rotation_deg: Math.atan2(b, a) / RAD,
    rms_m: Math.round(rms * 100) / 100,
    max_residual_m: Math.round(Math.max.apply(null, residuals) * 100) / 100,
    residuals_m: residuals.map((r) => Math.round(r * 10) / 10),
    points,
  };
}

// أركان المصورة بترتيب MapLibre image source: NW, NE, SE, SW
function fitCorners(fit, w, h) {
  const q = (x, y) => {
    const e = fit.a * x - fit.b * y + fit.tx;
    const n = fit.b * x + fit.a * y + fit.ty;
    return geoInv(e, n, fit.lon0, fit.lat0).map((v) => Math.round(v * 1e7) / 1e7);
  };
  return [q(0, 0), q(w, 0), q(w, h), q(0, h)];
}

/* ---------------- إدارة الطبقات الصور ---------------- */

const rasterState = {
  list: [],
  byId: {},
  active: null, // raster id ظاهر
  calibrating: null, // raster id تحت المعايرة
  picked: [], // نقاط المعايرة {pixel:[x,y], lat, lon, label}
  pickingGeo: null, // المعرّف اللي مستني نقرة على الخريطة
};

const RASTER_LS = "bigdeab.rastercal.v1";

function loadRasterOverrides() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(RASTER_LS) || "{}");
    Object.keys(saved).forEach((id) => {
      if (rasterState.byId[id]) {
        rasterState.byId[id].calibration = saved[id];
      }
    });
    return Object.keys(saved).length;
  } catch (e) {
    return 0;
  }
}

function saveRasterOverride(raster) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(RASTER_LS) || "{}");
    saved[raster.id] = raster.calibration;
    window.localStorage.setItem(RASTER_LS, JSON.stringify(saved));
  } catch (e) {
    /* التخزين مش متاح — المعايرة تفضل في الذاكرة */
  }
}

function isCalibrated(r) {
  const c = r && r.calibration;
  return !!(c && c.status === "calibrated" && c.corners && c.corners.length === 4);
}

/**
 * بيرجّع مصدر image للطبقة لو معايرة، وإلا بيرجّع null
 * مع رسالة صريحة إن الطبقة محتاجة معايرة (مش بنحط bounds مخمّنة).
 */
function syncRasterLayer(map, raster) {
  const srcId = "raster-" + raster.id;
  const lyrId = srcId + "-img";
  if (!isCalibrated(raster)) {
    if (map.getLayer(lyrId)) map.removeLayer(lyrId);
    if (map.getSource(srcId)) map.removeSource(srcId);
    return false;
  }
  const coords = raster.calibration.corners; // [NW, NE, SE, SW]
  if (!map.getSource(srcId)) {
    map.addSource(srcId, { type: "image", url: raster.image_file, coordinates: coords });
    map.addLayer({
      id: lyrId,
      type: "raster",
      source: srcId,
      paint: { "raster-opacity": raster.default_opacity || 0.55, "raster-resampling": "linear" },
      layout: { visibility: "none" },
    });
  } else {
    map.getSource(srcId).setCoordinates(coords);
  }
  return true;
}

function setRasterVisible(map, raster, on, opacityK) {
  const lyrId = "raster-" + raster.id + "-img";
  if (!map.getLayer(lyrId)) return;
  map.setLayoutProperty(lyrId, "visibility", on ? "visible" : "none");
  if (on) {
    map.setPaintProperty(lyrId, "raster-opacity", (raster.default_opacity || 0.55) * (opacityK == null ? 1 : opacityK));
  }
}

/* ---------------- المعايرة داخل الواجهة ---------------- */

function rasterStatusText(r, lang) {
  const c = r.calibration || {};
  if (isCalibrated(r)) {
    return lang === "ar"
      ? `متعايرة · ${c.points.length} نقاط · بواقي ${c.rms_m} م · مقياس ${c.scale_m_per_px.toFixed(2)} م/بكسل · دوران ${c.rotation_deg.toFixed(2)}°`
      : `calibrated · ${c.points.length} points · residual ${c.rms_m} m · ${c.scale_m_per_px.toFixed(2)} m/px · rot ${c.rotation_deg.toFixed(2)}°`;
  }
  const have = (c.points || []).length;
  return lang === "ar"
    ? `متحتاج ${Math.max(0, 3 - have)} نقاط تحكم إضافية (عندك ${have})`
    : `needs ${Math.max(0, 3 - have)} more control points (have ${have})`;
}

function applyCalibration(raster) {
  const fit = fitSimilarity(rasterState.picked);
  if (!fit) return null;
  const ps = raster.calibration.pixel_size || raster.pixel_size || null;
  raster.calibration = {
    status: "calibrated",
    pixel_size: ps,
    points: rasterState.picked.map((p) => ({ label: p.label, pixel: p.pixel, lat: p.lat, lon: p.lon })),
    corners: ps ? fitCorners(fit, ps[0], ps[1]) : null,
    rms_m: fit.rms_m,
    max_residual_m: fit.max_residual_m,
    residuals_m: fit.residuals_m,
    scale_m_per_px: Math.round(fit.scale_m_per_px * 1000) / 1000,
    rotation_deg: Math.round(fit.rotation_deg * 1000) / 1000,
    calibrated_at: new Date().toISOString(),
  };
  saveRasterOverride(raster);
  return raster.calibration;
}
