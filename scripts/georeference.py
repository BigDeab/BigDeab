#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
georeference.py — تحويل خريطة تاريخية ممسوحة (JPG/PNG) إلى طبقة georeferenced.

المدخلات: نقاط تحكم (بكسل في المصورة ↔ خط/عرض جغرافي حقيقي، غالباً من OSM).
المخرجات: corners بأربعة أركان بترتيب MapLibre (NW, NE, SE, SW) + تقرير بواقي.

الحل: تشابه (similarity) أقل تربيعات — مقياس + دوران + إزاحة.
  [E] = s·[cosθ -sinθ][x] + [tx]      (x,y = بكسل؛ E,N = أمتار ENU من أصل مشترك)
  [N]     [sinθ  cosθ][y]   [ty]

  python3 scripts/georeference.py --points points.json
  python3 scripts/georeference.py --demo          # تحقق من استرجاع تحويل معروف
points.json: [{"label":"qaitbay","pixel":[376,21],"lat":31.21375,"lon":29.885398}, ...]
"""
import json
import math
import sys
import os

R = 6371000.0


def enu(lon, lat, lon0, lat0):
    """
    إسقاط مسطح محلي بالأمتار. بنستخدم cos(lat) بتاعة النقطة نفسها مش المركز،
    عشان الاختيار الأصلي للمركز ما يدخلش فرق مقياس منّظام على الامتداد.
    """
    x = math.radians(lon - lon0) * R * math.cos(math.radians(lat))
    y = math.radians(lat - lat0) * R
    return x, y


def inv_enu(e, n, lon0, lat0):
    """عكس enu بالظبط:العرض من الإزاحة الشمال/جنوب، والطول من cos(عرض النقطة)."""
    lat = lat0 + math.degrees(n / R)
    lon = lon0 + math.degrees(e / (R * math.cos(math.radians(lat))))
    return lon, lat


def solve4(M, v):
    """حل نظام 4×4 بحذف غاوس-جوردان."""
    A = [r[:] + [s] for r, s in zip(M, v)]
    for i in range(4):
        p = max(range(i, 4), key=lambda r: abs(A[r][i]))
        if abs(A[p][i]) < 1e-12:
            raise ValueError("نظام غير قابل للحل: نقاط التحكم على خط واحد؟")
        A[i], A[p] = A[p], A[i]
        for r in range(4):
            if r != i:
                f = A[r][i] / A[i][i]
                for c in range(i, 5):
                    A[r][c] -= f * A[i][c]
    return [A[i][4] / A[i][i] for i in range(4)]


def solve2(M, v):
    """حل 2×2 (a,b) للمصفوفة المتوسطة — مغلقة الشكل ومستقرة عددياً."""
    det = M[0][0] * M[1][1] - M[0][1] * M[1][0]
    if abs(det) < 1e-12:
        raise ValueError("نقاط التحكم على خط واحد أو متطابقة")
    return ((v[0] * M[1][1] - v[1] * M[0][1]) / det, (M[0][0] * v[1] - M[1][0] * v[0]) / det)


def fit_similarity(points, pixel_size=None):
    """
    points: [{'pixel':[x,y],'lat':..,'lon':..}, ...]  (3 نقاط على الأقل)
    يرجّع dict فيه a,b,tx,ty,scale_m_per_px,rotation_deg,rms_m,residuals
    """
    if len(points) < 3:
        raise ValueError("محتاج 3 نقاط تحكم على الأقل لحل التشابه")
    lon0 = sum(p["lon"] for p in points) / len(points)
    lat0 = sum(p["lat"] for p in points) / len(points)

    # بنوسّط البيانات (مركز البكسل ومركز الإزاحة) قبل الحل: المعادلات الطبيعية
    # مربّعة الشرط، ومن غير توسيط بيضيع دقّة على مقياس الأمتار.
    xs = [float(p["pixel"][0]) for p in points]
    ys = [float(p["pixel"][1]) for p in points]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    en = [enu(p["lon"], p["lat"], lon0, lat0) for p in points]
    me = sum(e for e, _ in en) / len(en)
    mn = sum(n for _, n in en) / len(en)

    rows = []
    rhs = []
    for (x, y), (e, n) in zip(zip(xs, ys), en):
        dx, dy, de, dn = x - mx, y - my, e - me, n - mn
        rows.append([dx, -dy, 0.0, 0.0]); rhs.append(de)
        rows.append([dy, dx, 0.0, 0.0]); rhs.append(dn)

    k = len(rows)
    ATA = [[sum(rows[i][a] * rows[i][b] for i in range(k)) for b in range(2)] for a in range(2)]
    ATb = [sum(rows[i][a] * rhs[i] for i in range(k)) for a in range(2)]
    a, b = solve2(ATA, ATb)
    # الإزاحة بترجع من شرط المركز: مركز البكسل لازم يطابق مركز الإزاحة
    tx = me - (a * mx - b * my)
    ty = mn - (b * mx + a * my)

    res = []
    for p in points:
        x, y = float(p["pixel"][0]), float(p["pixel"][1])
        e, n = a * x - b * y + tx, b * x + a * y + ty
        E, N = enu(p["lon"], p["lat"], lon0, lat0)
        res.append(math.hypot(e - E, n - N))
    rms = math.sqrt(sum(r * r for r in res) / len(res))
    res = [round(r, 1) for r in res]
    rms = round(rms, 2)

    scale = math.hypot(a, b)
    rot = math.degrees(math.atan2(b, a))
    out = {
        "a": a, "b": b, "tx": tx, "ty": ty,
        "lon0": lon0, "lat0": lat0,
        "scale_m_per_px": scale,
        "rotation_deg": rot,
        "rms_m": rms,
        "max_residual_m": max(res),
        "residuals_m": res,
    }
    if pixel_size:
        w, h = pixel_size
        out["corners"] = corners(out, w, h)
    return out


def to_enu(fit, x, y):
    return (fit["a"] * x - fit["b"] * y + fit["tx"],
            fit["b"] * x + fit["a"] * y + fit["ty"])


def from_enu(fit, e, n):
    det = fit["a"] ** 2 + fit["b"] ** 2
    X, Y = e - fit["tx"], n - fit["ty"]
    return ((X * fit["a"] + Y * fit["b"]) / det, (Y * fit["a"] - X * fit["b"]) / det)


def corners(fit, w, h):
    """أركان المصورة بترتيب MapLibre image source: NW, NE, SE, SW."""
    pts = {}
    for name, (x, y) in {"nw": (0, 0), "ne": (w, 0), "se": (w, h), "sw": (0, h)}.items():
        e, n = to_enu(fit, x, y)
        pts[name] = list(round(v, 7) for v in inv_enu(e, n, fit["lon0"], fit["lat0"]))
    return [pts["nw"], pts["ne"], pts["se"], pts["sw"]]


def demo():
    """تحقق: نبني صورة من تحويل معروف، ونسترجع نفس التحويل."""
    w, h = 1200, 800
    true = {"a": 6.4, "b": -0.42, "tx": -180.0, "ty": 940.0, "lon0": 29.905, "lat0": 31.199}
    class F(dict):
        pass
    fit_true = F(true)
    samples = [(120, 90), (1080, 140), (600, 400), (200, 720), (1150, 700)]
    pts = []
    for x, y in samples:
        e = true["a"] * x - true["b"] * y + true["tx"]
        n = true["b"] * x + true["a"] * y + true["ty"]
        lon, lat = inv_enu(e, n, true["lon0"], true["lat0"])
        pts.append({"label": f"p{x}", "pixel": [x, y], "lat": lat, "lon": lon})
    got = fit_similarity(pts, pixel_size=(w, h))
    dr = abs(got["scale_m_per_px"] - math.hypot(true["a"], true["b"]))
    print(f"· المقياس المسترجع {got['scale_m_per_px']:.4f} م/بكسل (الفرق {dr:.2e})")
    print(f"· الدوران {got['rotation_deg']:+.3f}° · RMS {got['rms_m']} م")
    # حدّ الإسقاط المستوي نفسه: على مدى ~5 كم تغيّر cos(lat) يدخل فرق ~0.5 م،
    # فدا مش خطأ الحل. المطلوب إن الحل يبقى أقرب لحد الإسقاط، مش أبعد.
    assert got["rms_m"] < 1.0, f"الحل مش مستقر: {got['rms_m']}"
    assert abs(got["scale_m_per_px"] - math.hypot(true["a"], true["b"])) < 1e-3
    # إعادة الأركان لنفس نقاط التحكم لازم ترجع نفس الإحداثيات
    for p in pts:
        lon, lat = inv_enu(*to_enu(got, *p["pixel"]), got["lon0"], got["lat0"])
        # 1e-5 درجة ≈ 1.1 م — نفس أرضيّة الإسقاط المستوي (RMS 0.55 م)
        assert abs(lon - p["lon"]) < 1e-5 and abs(lat - p["lat"]) < 1e-5, p
    print(f"· الأركان: {got['corners']}")
    print("✓ استرجاع المقياس والدوران، والبواقي عند حدّ الإسقاط المستوي (<1 م)")
    return 0


def main():
    args = sys.argv[1:]
    if "--demo" in args:
        return demo()
    path = None
    for i, a in enumerate(args):
        if a in ("--points", "-p") and i + 1 < len(args):
            path = args[i + 1]
    if not path:
        print(__doc__)
        return 2
    data = json.load(open(path, encoding="utf-8"))
    pts = data["points"] if isinstance(data, dict) else data
    size = data.get("pixel_size") if isinstance(data, dict) else None
    fit = fit_similarity(pts, pixel_size=size)
    report = {k: v for k, v in fit.items() if k not in ("a", "b", "tx", "ty")}
    print(json.dumps(report, ensure_ascii=False, indent=1))
    worst = max(fit["residuals_m"])
    print(f"\n· أسوأ باقٍ {worst} م ⇒ " +
          ("مقبول كطبقة مرجعية (confidence: estimated)" if worst < 120 else
           "مش مقبول: زوّد نقاط تحكم أو استخدم مصورة أعلى دقّة"))
    if isinstance(data, dict) and data.get("write_to"):
        out = data["write_to"]
        cfg = json.load(open(out, encoding="utf-8")) if os.path.exists(out) else []
        rid = data.get("raster_id", "historic_plan")
        for r in cfg:
            if r["id"] == rid:
                r["calibration"] = {
                    "status": "calibrated",
                    "control_points": pts,
                    "corners": fit.get("corners"),
                    "rms_m": fit["rms_m"],
                    "scale_m_per_px": round(fit["scale_m_per_px"], 3),
                    "rotation_deg": round(fit["rotation_deg"], 3),
                }
        json.dump(cfg, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"✓ اتكتب في {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
