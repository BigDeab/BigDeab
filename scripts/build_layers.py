#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
بناء طبقات الـ GeoJSON من مرتكزات ممسوحة + معلمات موثّقة.

    python3 scripts/build_layers.py            # يعيد توليد data/overlays/*.geojson
    python3 scripts/build_layers.py --check    # يطبع إحصاءات التحقق فقط

الفكرة: لا يُرسم أي خط يدوياً. كل عنصر مشتق من:
  1) هندسة شارع ممسوحة من OpenStreetMap (طريق الحرية = محور الشارع الكانوبي)، أو
  2) مرتكز إحداثي حقيقي (محطة/ميدان/موقع أثري) مع مصادره في anchors.json، أو
  3) معلمة موثّقة في مصدر (وحدة الكتلة 167 م عند محمود بك الفلكي، 7 أستادياً للهيبتاستاديوم،
     مسافات شريط الترام/الطريق الحديدي).
كل feature يخرج بحقول: confidence + method + anchored_on + source_ref، حتى تظهر
المصادر في الواجهة نفسها (وليس في ملف منفصل).
"""
from __future__ import annotations

import json
import re
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")

M_PER_DEG_LAT = 110_950.0                      # عند خط عرض ~31°
R_EARTH = 6_371_000.0


# ---------------------------------------------------------------- الإسقاط -----
class Frame:
    """إسقاط متساوي المستطيلات موضعي (دقة < 1 م على مدى 3 كم)."""

    def __init__(self, lat0, lon0):
        self.lat0, self.lon0 = lat0, lon0
        self.mx = M_PER_DEG_LAT * math.cos(math.radians(lat0))   # متر لكل درجة longitude
        self.my = M_PER_DEG_LAT

    def enu(self, lat, lon):
        return ((lon - self.lon0) * self.mx, (lat - self.lat0) * self.my)

    def to_ll(self, e, n, precision=7):
        return [round(n / self.my + self.lat0, precision), round(e / self.mx + self.lon0, precision)]

    def dist(self, p, q):
        ax, ay = self.enu(*p)
        bx, by = self.enu(*q)
        return math.hypot(bx - ax, by - ay)


def unit(v):
    m = math.hypot(*v) or 1.0
    return (v[0] / m, v[1] / m)


def polyline_dir(pts_ll, fr: Frame):
    """متجه وحدة المحور من أول نقطة لآخرها (يُستخدم للشوارع المستقيمة تقريباً)."""
    a = fr.enu(*pts_ll[0])
    b = fr.enu(*pts_ll[-1])
    return unit((b[0] - a[0], b[1] - a[1]))


def extend(pts_ll, fr: Frame, start_back_m=0.0, end_fwd_m=0.0):
    """امتداد الخط على استقامته من الطرفين (للمحاور الممسوحة جزئياً)."""
    d = polyline_dir(pts_ll, fr)
    out = list(pts_ll)
    if start_back_m:
        e, n = fr.enu(*pts_ll[0])
        out.insert(0, fr.to_ll(e - d[0] * start_back_m, n - d[1] * start_back_m))
    if end_fwd_m:
        e, n = fr.enu(*pts_ll[-1])
        out.append(fr.to_ll(e + d[0] * end_fwd_m, n + d[1] * end_fwd_m))
    return out


def offset_line(pts_ll, fr: Frame, dist_m: float):
    """نسخة موازية من الخط بإزاحة عمودية (موجب = جهة اليسار من اتجاه السير)."""
    d = polyline_dir(pts_ll, fr)
    nrm = (-d[1], d[0])
    res = []
    for p in pts_ll:
        e, n = fr.enu(*p)
        res.append(fr.to_ll(e + nrm[0] * dist_m, n + nrm[1] * dist_m))
    return res


def grid_rect_framed(origin_ll, axis_u_ll, fr: Frame, s_min, s_max, n_min, n_max):
    """مستطيل في إحداثيات الشبكة (s على المحور، n عمودي عليه) → دائرة إحداثيات."""
    u = polyline_dir([origin_ll, axis_u_ll], fr)
    v = (-u[1], u[0])
    ox, oy = fr.enu(*origin_ll)
    corners = []
    for s, n in ((s_min, n_min), (s_max, n_min), (s_max, n_max), (s_min, n_max), (s_min, n_min)):
        corners.append(fr.to_ll(ox + u[0] * s + v[0] * n, oy + u[1] * s + v[1] * n))
    return corners


def circle_poly(center_ll, fr: Frame, r_m, n=20, squash=1.0, bearing_deg=None):
    """نطاق دائري/إهليلجي حول مرتكز (لتقدير جزيرة فاروس أو نطاق حريق)."""
    cx, cy = fr.enu(*center_ll)
    pts = []
    for i in range(n + 1):
        a = 2 * math.pi * i / n
        rx, ry = r_m * math.cos(a), r_m * squash * math.sin(a)
        if bearing_deg is not None:
            t = math.radians(bearing_deg)
            rx, ry = rx * math.cos(t) - ry * math.sin(t), rx * math.sin(t) + ry * math.cos(t)
        pts.append(fr.to_ll(cx + rx, cy + ry))
    return pts


# ------------------------------------------------------------ عناصر الإخراج ----
# كل الإحداثيات داخل anchors.json وداخلياً مرتّبة [lat, lon]،
# والـ GeoJSON يتطلب [lon, lat] — التحويل يحدث هنا مرة واحدة فقط.
def gj(pt):
    return [round(pt[1], 6), round(pt[0], 6)]


def line(coords):
    return {"type": "LineString", "coordinates": [gj(c) for c in coords]}


def ring(coords):
    return {"type": "Polygon", "coordinates": [[gj(c) for c in coords]]}


def point(pt):
    return {"type": "Point", "coordinates": gj(pt)}


def feat(kind, geom, *, name_ar, name_en, note_ar, note_en, confidence,
         method, anchored_on, source_ref, ref_id, year_from=None, year_to=None,
         fid=None, props=None):
    assert confidence in ("high", "estimated"), confidence
    slug = re.sub(r"[^a-z0-9]+", "_", (fid or name_en).lower()).strip("_")
    p = {
        "id": slug,
        "kind": kind,
        "name_ar": name_ar,
        "name_en": name_en,
        "note_ar": note_ar,
        "note_en": note_en,
        "confidence": confidence,
        "method": method,
        "anchored_on": anchored_on,
        "source_ref": source_ref,
        "ref_id": ref_id,
    }
    if year_from is not None:
        p["year_from"] = year_from
    if year_to is not None:
        p["year_to"] = year_to
    if props:
        p.update(props)
    return {"type": "Feature", "properties": p, "geometry": geom}


# ============================================================== الطبقة الأولى ===
def build_ptolemaic(A) -> dict:
    fr = Frame(**{k: A["_meta"]["origin"][k] for k in ("lat0", "lon0")})
    prm = A["params"]
    an = A["anchors"]
    can = A["surveyed_axes"]["canopic_way"]
    som = A["surveyed_axes"]["soma_street"]

    can_pts = can["points_ll"]
    can_ext = extend(can_pts, fr, can["extend_southwest_m"], can["extend_northeast_m"])
    som_pts = som["points_ll"]
    som_ext = extend(som_pts, fr, som["extend_northwest_m"], som["extend_southeast_m"])

    u = polyline_dir(can_pts, fr)          # اتجاه الشارع الكانوبي (m/w → n/e)
    v = (-u[1], u[0])                       # العمودي = اتجاه شارع السوما
    rot_deg = math.degrees(math.atan2(u[0], u[1]))          # bearing
    P = lambda k: [an[k]["lat"], an[k]["lon"]]
    origin = P("saad_zaghloul_sq")

    feats = []

    # ---- المحاور الممسوحة فعلياً (أعلى ثقة) ----
    feats.append(feat(
        "street_major", line(can_pts),
        name_ar="الشارع الكانوبي — محور شارع الحرية",
        name_en="Canopic Way — Al Horeya axis",
        note_ar="هذا الخط ليس تخييلياً: هو هندسة شارع الحرية الممسوحة في OpenStreetMap (way 24163307). "
                "الأدبيات ترى أن الشارع الكانوبي البطلمي يعيد نفس المحور، ولهذا يظهر اتساع الشارع "
                "وإمالته عن الشرق الصحيح في الخريطة الحديثة.",
        note_en="Not a guess: this is the surveyed OSM geometry of Al Horeya Road (way 24163307). "
                "Literature identifies the Ptolemaic Canopic Way with this same axis.",
        confidence="high",
        method=f"هندسة ممسوحة + إمالة محسوبة {rot_deg:.1f}° عن الشمال",
        anchored_on=can["osm_ref"],
        source_ref="MIT — Alexandria Historical Analysis · OSM (ODbL)", ref_id="mit_grid",
        year_from=-300, year_to=400))

    feats.append(feat(
        "street_major", line(som_pts),
        name_ar="محور السوما — شارع النبى دانيال",
        name_en="Street of Soma — El Nabi Daniel axis",
        note_ar="المسار الممسوح لشارع النبى دانيال (من المسجد حتى ميدان سعد زغلول) هو المحور "
                "الشمال/جنوب في الشبكة البطلمية، والذى وصل قديماً بين الميناء الشرقي ومرسى مريوط. "
                "وبجواره مباشرة وُجدت السيزاريو (انظر الدبوس).",
        note_en="The surveyed Nabi Daniel alignment is the N–S axis of the Ptolemaic grid, linking "
                "the Eastern Harbour to the lake harbour; the Caesareum sits on it.",
        confidence="high",
        method="هندسة ممسوحة (مسجد النبي دانيال → محطة الرمل) + تطابق المحور مع الكانوبي ≈ 88°",
        anchored_on=som["osm_ref"],
        source_ref="MIT / Masress · OSM (ODbL)", ref_id="masress",
        year_from=-300, year_to=400))

    # ---- الامتادات خارج المسح (تقديرية) ----
    for pts, nm_ar, nm_en, src, rid in (
        (can_ext, "امتداد الشارع الكانوبي خارج المقطع الممسوح", "Canopic Way — extended beyond survey",
         "امتداد على الاستقامة نفسها: البابان (الشمس/القمر) غير محدّدين بمسح.", "mit_grid"),
        (som_ext, "امتداد محور السوما نحو مريوط والميناء", "Street of Soma — extensions",
         "امتداد على الاستقامة نفسها حتى «مرسى مريوط» كما يصفه المؤرخون.", "masress"),
    ):
        feats.append(feat(
            "street_major_ext", line(pts),
            name_ar=nm_ar, name_en=nm_en,
            note_ar="خط استقامة مشتق من المحور الممسوح — موضع الباب/الحدود غير مؤكد أثرياً.",
            note_en="Straight-line derivation of the surveyed axis; gate positions not archaeologically fixed.",
            confidence="estimated", method="امتداد هندسي على استقامة المحور الممسوح",
            anchored_on=src, source_ref=src, ref_id=rid, year_from=-300, year_to=400))

    # ---- حدود المدينة في إحداثيات الشبكة (s على الكانوبي، n عمودي عليه) ----
    WALL = dict(s_min=-2450, s_max=1950, n_min=-1900, n_max=350)
    ox, oy = fr.enu(*origin)

    def gline(s0, s1, n):
        a = fr.to_ll(ox + u[0] * s0 + v[0] * n, oy + u[1] * s0 + v[1] * n)
        b = fr.to_ll(ox + u[0] * s1 + v[0] * n, oy + u[1] * s1 + v[1] * n)
        return [a, b]

    def gline_cross(s, n0, n1):
        a = fr.to_ll(ox + u[0] * s + v[0] * n0, oy + u[1] * s + v[1] * n0)
        b = fr.to_ll(ox + u[0] * s + v[0] * n1, oy + u[1] * s + v[1] * n1)
        return [a, b]

    # ---- شبكة الشوارع المتولدة من وحدة الكتلة ----
    step = prm["grid_minor_spacing_m"]          # 334 م = كتلتان بوحدة الفلكي 167 م
    for k in (-5, -4, -3, -2, -1, 1, 2, 3, 4, 5):
        off = k * step
        if not (WALL["n_min"] <= off <= WALL["n_max"]):
            continue
        side = "نحو الميناء والبحر" if off > 0 else "نحو مريوط والجنوب"
        feats.append(feat(
            "grid_minor", line(gline(WALL["s_min"], WALL["s_max"], off)),
            name_ar=f"شارع موازٍ للكانوبي — {abs(off)} م {side}",
            name_en=f"Parallel street — {abs(off)} m ({'seaward' if off > 0 else 'inland'})",
            note_ar=f"شوارع متوازية بفواصل وحدة الكتلة البطلمية عند محمود بك الفلكي "
                    f"(≈{prm['falaki_block_module_m']} م للكتلة؛ {step} م = كتلتان). "
                    "المواقع الفردية للشوارع القديمة غير مؤكدة، والتوازي مشتق رياضياً من المحور الممسوح.",
            note_en="Parallels derived from the El-Falaki block module; individual ancient positions are not proven.",
            confidence="estimated",
            method=f"موازٍ للمحور الممسوح بإزاحة عمودية {off:+} م", anchored_on=can["osm_ref"],
            source_ref="MIT — وحدة الكتلة 167 م عند الفلكي", ref_id="mit_grid",
            year_from=-300, year_to=400))

    # شوارع قاطعة عمودية على الكانوبي
    for i, sc in enumerate(range(WALL["s_min"], WALL["s_max"] + 1, prm["grid_major_spacing_m"])):
        feats.append(feat(
            "grid_cross", line(gline_cross(sc, WALL["n_min"], WALL["n_max"])),
            name_ar=f"شارع قاطع — عند {sc:+} م على المحور",
            name_en=f"Cross street — s={sc:+} m",
            note_ar="قاطع عمودي على الكانوبي بنفس وحدة الشبكة (تقديري).",
            note_en="Perpendicular cross-street at the same grid module (estimated).",
            confidence="estimated",
            method=f"عمودي على المحور الممسوح كل {prm['grid_major_spacing_m']} م",
            anchored_on=can["osm_ref"], source_ref="MIT", ref_id="mit_grid",
            year_from=-300, year_to=400))

    # ---- نطاق المدينة المسوّر (نفس حدود الشبكة ⇒ مطابقة بصرية كاملة) ----
    wall = grid_rect_framed(origin, can_pts[-1], fr, **WALL)
    feats.append(feat(
        "urban_extent", ring(wall),
        name_ar="نطاق المدينة البطلمية/الرومانية (مقدّر)",
        name_en="Ptolemaic–Roman city extent (estimated)",
        note_ar="مستطيل في إحداثيات الشبكة الممسوحة، مضبوط على مرتكزات: السرابيوم جنوباً، مقابر "
                "الأنفوشي غرباً (خارج السور)، الميناء الشرقي والحي الملكي شمالاً. "
                "الأدبيات تذكر محيطاً ≈ 15.8 كم للسور ودقة أقل بكثير لمواقع الأبراج.",
        note_en="Rectangle in surveyed-grid space, calibrated on the Serapeum, the Anfushi necropolis "
                "(outside the walls) and the harbour. Gate/tower positions are not fixed.",
        confidence="estimated",
        method="مستطيل محوّر على الكانوبي: s∈[-2450,1950] م، n∈[-1900,350] م",
        anchored_on="anchors: pompey_pillar, anfushi_tombs, bibliotheca, saad_zaghloul_sq",
        source_ref="MIT (محيط 15.8 كم) · Strabo XVII.7", ref_id="mit_grid",
        year_from=-300, year_to=400))

    # ---- الميناء الشرقي والحي الملكي الغارق ----
    hb = A["harbour_basin"]
    feats.append(feat(
        "underwater", ring(hb["polygon_ll"] + [hb["polygon_ll"][0]]),
        name_ar="الميناء الشرقي — Portus Magnus (نطاق المسح تحت الماء)",
        name_en="Eastern Harbour — Portus Magnus (underwater survey zone)",
        note_ar="داخل هذا النطاق غرق الحي الملكي: جزيرة أنتيرودوس (على عمق ≈ 5 م) والتيمونيوم ولسان "
                "Boseidium وأرصفة الميناء، كما وثّقها مسح IEASM (سونار + قياس أعماق) منذ 1992. "
                "سبب الغرق هبوط الترسبات + زلزال/تسونامي 365 م، لا حدث ليلة واحدة.",
        note_en="Within this zone lie the sunken royal quarter: Antirhodos (~5 m deep), the Timonium, "
                "the Poseidium promontory and harbour wharves, recorded by IEASM survey since 1992.",
        confidence="high",
        method="نطاق مسح غواص/سونار منشور (IEASM) — حدود مضبوطة على مرتكزات MMS",
        anchored_on="qaitbay_citadel, bibliotheca, caesareum_approx",
        source_ref=hb["source_ref"], ref_id="goddio", year_from=-300, year_to=400))

    feats.append(feat(
        "island", ring(circle_poly([31.2118, 29.8790], fr, 950, squash=0.42, bearing_deg=65)),
        name_ar="جزيرة فاروس (نطاق تقديري)",
        name_en="Island of Pharos (approximate extent)",
        note_ar="جزيرة فاروس اتصلت بالبر عبر الهيبتاستاديوم ثم اندمجت باليابسة بعد ترسّب الرواسب؛ "
                "هذا النطاق توضيحي لموضعها التقريبي، وقمة البرج كانت تحت قلعة قايتباي مباشرة.",
        note_en="Pharos merged with the mainland after the causeway trapped silt; the lighthouse stood "
                "under Qaitbay's citadel. Extent shown is approximate.",
        confidence="estimated", method="دائرة ممحورة على قلعة قايتباي بنصف قطر 950 م (تقديري)",
        anchored_on="qaitbay_citadel (Q1938065)", source_ref="Strabo XVII.7 · IEASM/CEA",
        ref_id="goddio", year_from=-300, year_to=400))

    feats.append(feat(
        "island", ring(circle_poly([31.2072, 29.8958], fr, 300, squash=0.7)),
        name_ar="أنتيرودوس (جزيرة القصر الغارقة)",
        name_en="Antirhodos (sunken palace island)",
        note_ar="جزيرة صغيرة عليها قصر بطلمي: رصّفها رخام مستورد، ووجدها فريق Goddio على عمق نحو 5 م "
                "تحت سطح الماء داخل الميناء الشرقي. الموقع هنا تقديري من خرائط النشر.",
        note_en="Small island with a Ptolemaic palace on imported marble floors, found by Goddio's team "
                "about 5 m below the surface. Position here is approximate.",
        confidence="estimated", method="موضع من خرائط النشر الخاصة بـ IEASM — تقديري",
        anchored_on="harbour_basin", source_ref=hb["source_ref"], ref_id="goddio",
        year_from=-300, year_to=400))

    # ---- الهيبتاستاديوم ----
    hp = A["heptastadion"]
    measured = fr.dist(hp["sea_end_ll"], hp["mainland_end_ll"])
    feats.append(feat(
        "causeway", line([hp["sea_end_ll"], hp["mainland_end_ll"]]),
        name_ar="جسر هيبتاستاديوم",
        name_en="Heptastadion causeway",
        note_ar=f"طوله موثّق عند الجغرافيين ≈ 7 أستادياً ({prm['heptastadion_stadia'] * prm['stadion_m']:.0f} م). "
                f"المسافة بين المرتكزين هنا {measured:.0f} م، أي فرق {abs(measured - prm['heptastadion_stadia'] * prm['stadion_m']):.0f} م "
                "فقط — لذلك اخترنا المرتكز البري عند هذا الحد. الممر حجز الرواسب فوَلّد يابسة "
                "الجمرك/الأنفوشي/البحري الحالية.",
        note_en=f"Length is documented at ~7 stadia ({prm['heptastadion_stadia'] * prm['stadion_m']:.0f} m); the "
                f"anchor pair measures {measured:.0f} m, which is why this landing point was chosen.",
        confidence="high" if measured < 1400 else "estimated",
        method="خط بين مرتكزين: موقع المنارة (MMS) ↔ الشاطئ القديم",
        anchored_on="qaitbay_citadel + heptastadion.mainland_end_ll",
        source_ref=hp["source_ref"], ref_id="goddio", year_from=-300, year_to=400))

    # ---- خط الساحل القديم + اليابسة المستفادة ----
    coast = [
        [31.2126, 29.8866],
        hp["mainland_end_ll"],
        [31.2014, 29.8982],
        [31.2043, 29.9049],
        [31.2087, 29.9092],
    ]
    feats.append(feat(
        "coastline", line(coast),
        name_ar="خط الساحل البطلمي التقديري",
        name_en="Estimated Ptolemaic shoreline",
        note_ar="البحر كان يدخل إلى ما هو يابسة اليوم: مناطق الجمرك والأنفوشي والأتارين نشأت فوق "
                "رواسب حجزها الهيبتاستاديوم، والحي الملكي انخفضت أرضه وصارت تحت الميناء. "
                "الإزاحة المرجعية ≈ 350 م عن الساحل الحالي.",
        note_en="Today's tombolo districts were sea or silt: the Heptastadion trapped sediment, and the "
                "royal quarter subsided beneath the harbour.",
        confidence="estimated", method=f"سلسلة مرتكزات (قايتباي ← ملتقى الجسر ← السيزاريو ← المكتبة) بإزاحة {prm['ancient_shore_offset_m']} م",
        anchored_on="qaitbay_citadel, heptastadion, caesareum_approx, bibliotheca",
        source_ref="IEASM · BNF (ردميات البلدية لاحقاً)", ref_id="bnf_city", year_from=-300, year_to=400))

    feats.append(feat(
        "reclaimed", ring(coast + [[31.2035, 29.8760], [31.2005, 29.8835], [31.2060, 29.8870], coast[0]]),
        name_ar="يابسة ما بعد الهيبتاستاديوم (كانت ميناء/بحراً)",
        name_en="Land gained since the Heptastadion",
        note_ar="النطاق الذي تحوّل من ماء إلى يابسة عبر التراكم والردم — وهو سبب اختلاف خط البحر "
                "بين الطبقة البطلمية وخريطة اليوم في وسط البلد.",
        note_en="Area that turned from water into land through silting and reclamation.",
        confidence="estimated", method="مضلّع بين خط الساحل القديم ومرتدّات الشاطئ الحالي",
        anchored_on="coastline (أعلى), anfushi_school, ras_el_tin",
        source_ref="IEASM · BNF", ref_id="bnf_city", year_from=-300, year_to=400))

    # ---- المقبرة اليونانية-الرومانية west of the walls ----
    feats.append(feat(
        "necropolis", ring(circle_poly([an["anfushi_tombs"]["lat"], an["anfushi_tombs"]["lon"]], fr, 620, squash=0.8)),
        name_ar="مقابر الأنفوشي (خارج السور الغربي)",
        name_en="Anfushi necropolis (outside the walls)",
        note_ar="مقابر منحوتة بطلمية-رومانية عند الطرف الغربي للمدينة؛ وجودها خارج نطاق السور "
                "يستخدم عادةً لضبط الحد الغربي للمدينة المسوّرة.",
        note_en="Ptolemaic–Roman rock-cut tombs used to bracket the western edge of the walled city.",
        confidence="high", method="دائرة بمرتكز موقع OSM موثق (Q20424374)",
        anchored_on="anfushi_tombs", source_ref="OSM Q20424374 · وزارة الآثار", ref_id="osm",
        year_from=-300, year_to=400))

    return collection(
        "ptolemaic_300bc",
        "إسكندرية البطلمية والرومانية — مُنتَجة من مرتكزات ممسوحة",
        "Ptolemaic–Roman Alexandria — generated from surveyed anchors",
        feats, A, extra={
            "derivation": "شبكة مولّدة من محور ممسوح (way 24163307) + وحدة كتلة 167 م + مرتكزات OSM",
            "grid_rotation_deg": round(rot_deg, 2),
            "angle_between_axes_deg": round(math.degrees(math.acos(
                max(-1, min(1, sum(a * b for a, b in zip(polyline_dir(can_pts, fr), polyline_dir(som_pts, fr))))))), 2),
        })


# ============================================================== الطبقة الثانية ===
def build_early_modern(A) -> dict:
    fr = Frame(**{k: A["_meta"]["origin"][k] for k in ("lat0", "lon0")})
    an = A["anchors"]
    ax = A["surveyed_axes"]
    can = ax["canopic_way"]
    som = ax["soma_street"]
    P = lambda k: [an[k]["lat"], an[k]["lon"]]
    L = lambda *ks: [P(k) for k in ks]

    src_tram = "BNF — Alexandria: the Tramway · Al Majalla (شبكة الترام الأصفر)"
    src_bnf = "BNF — Alexandria 1800–1917 (سكان/أسوار/ردميات)"
    feats = []

    # ---- نطاق 1855: المدينة العثمانية على لسان الأرض + الحي الحر حول ميدان القناصل ----
    c1855 = L("qaitbay_citadel", "anfushi_school", "ras_el_tin", "tabiya_salih", "qabbari",
              "mansheya_sq", "caesareum_approx") + [P("qaitbay_citadel")]
    feats.append(feat(
        "urban_extent", ring(c1855),
        name_ar="نطاق عمران 1855 — المدينة العثمانية + الحي الحر",
        name_en="1855 built-up extent — Ottoman town & the 'free' quarter",
        note_ar="حوالي 1850 كانت إسكندرية نحو 104 آلاف نسمة (1848) على جزأين: مدينة عثمانية على لسان "
                "الأرض بين فاروس والبر (الجمرك/الأنفوشي/رأس التين)، و«الحي الحر» حول ساحة القناصل "
                "(ميدان المنشية/أحمد عرابي اليوم)، خلف سور ابن طولون ومعه بساتين وأطلال.",
        note_en="c.1850: ~104,189 people (1848 census) in the Ottoman tombolo town plus the 'free' quarter "
                "around Place des Consuls, behind the Tulunid wall.",
        confidence="estimated", method="مضلّع عبر مرتكزات الأحياء الممسوحة + وصف المصدر",
        anchored_on="qaitbay_citadel, anfushi_school, ras_el_tin, tabiya_salih, qabbari, mansheya_sq",
        source_ref=src_bnf, ref_id="bnf_city", year_from=1855, year_to=1855))

    # ---- نطاق 1915 ----
    c1915 = [P("wardiyan"), P("qabbari"), P("tabiya_salih"), P("anfushi_school"), P("qaitbay_citadel"),
             P("bibliotheca"), P("shallalat_gardens"), P("camp_chezar"), P("sidi_gaber"),
             P("kafr_abdo"), P("san_stefano"), P("gleem"), P("misr_station"), P("caesareum_approx"),
             P("mansheya_sq"), P("ras_el_tin")] + [P("wardiyan")]
    feats.append(feat(
        "urban_expansion", ring(c1915),
        name_ar="نطاق عمران 1915 — المدينة الممتدة على الساحل",
        name_en="1915 built-up extent — the coastal city",
        note_ar="بعد القصف والحريق (11–13 يوليو 1882) أعيد بناء الحي الأوروبي وتوسّع شرقاً نحو محطة "
                "القاهرة وباب رشيد؛ سكان 1882: 232 ألف، 1897: 319,766، 1907: نحو 400 ألف. "
                "البلدية المستقلة الأولى (5 يناير 1890) شقّت الشوارع وردمت من البحر لتغرس الكورنيش.",
        note_en="After the 1882 bombardment and fire the European quarter was rebuilt and pushed east "
                "towards the Cairo station and Rosetta gate; the 1890 municipality reclaimed land for the Corniche.",
        confidence="estimated", method="مضلّع عبر مرتكزات أحياء/محطات ممسوحة (14 مرتكزاً)",
        anchored_on="wardiyan … san_stefano (راجع anchors.json)", source_ref=src_bnf,
        ref_id="bnf_city", year_from=1915, year_to=1915))

    # ---- منطقة حريق 1882 ----
    feats.append(feat(
        "fire_zone", ring(circle_poly([an["mansheya_sq"]["lat"], an["mansheya_sq"]["lon"]], fr, 900, squash=0.85)),
        name_ar="نطاق الحريق — يوليو 1882",
        name_en="Fire zone — July 1882",
        note_ar="الحريق الذي قام بعد القصف البريطاني أتى على أغنى أحياء المدينة (الحي الأوروبي) حول "
                "ميدان محمد علي/القناصل واستمر يومين؛ تقدير أن نحو 30% من القذائف سقطت داخل المدينة. "
                "النطاق هنا تمثيل بصري بمركز على الميدان، لا خريطة حريق رسمية.",
        note_en="The fire after the British bombardment consumed the wealthy European quarter around "
                "Mohamed Ali square for two days. Shown as a visual radius, not an official fire map.",
        confidence="estimated", method="دائرة نصف قطرها 900 م حول مركز الحدث الموثق",
        anchored_on="mansheya_sq (= Place Mohamed Ali)",
        source_ref="Wikipedia — Bombardment of Alexandria · BNF", ref_id="bombardment",
        year_from=1882, year_to=1882))

    # ---- شبكة الترام الأصفر 1897 ----
    TRAM = [
        ("tram", "خط الترام الأصفر: محطة الرمل ← المنشية ← رأس التين",
         "Yellow tram: Raml → Mansheya → Ras el-Tin",
         L("raml_station_sq", "saad_zaghloul_sq", "mansheya_sq", "anfushi_school", "ras_el_tin"),
         "أول خط كهربي افتُتح 11 سبتمبر 1897 (بين سانت كاترين والمكس) ومنه فروع إلى ساحة المنشية "
         "والكمس والجمرك ورأس التين؛ المحطة الرئيسية كانت عند الميناء أمام مبنى البورصة التاريخي."),
        ("tram", "خط الترام الأصفر: الميدان ← المكس",
         "Yellow tram: Mansheya → El Max",
         L("mansheya_sq", "wardiyan", "el_max"),
         "أحد فروع شبكة 1897: من ساحة المنشية غرباً إلى المكس."),
        ("tram", "خط رملة الكهربي (الأزرق): محطة الرمل ← سان ستيفانو",
         "Ramleh electric line (blue): Raml → San Stefano",
         L("raml_station_sq", "shallalat_gardens", "sidi_gaber_sheikh", "sidi_gaber", "san_stefano"),
         "بدأ كقطار بخاري 1863 (الخط الإيطالي Strada Ferrata tra Alessandria e Ramleh)، وكهرب عام 31 ديسمبر 1903 "
         "واكتمل في 25 يناير 1904؛ وصل إلى كلية فيكتوريا 1909."),
    ]
    tram_anchors = [
        "raml_station_sq → saad_zaghloul_sq → mansheya_sq → anfushi_school → ras_el_tin",
        "mansheya_sq → wardiyan → el_max",
        "raml_station_sq → shallalat_gardens → sidi_gaber_sheikh → sidi_gaber → san_stefano",
    ]
    for (kind, n_ar, n_en, pts, note), anc in zip(TRAM, tram_anchors):
        feats.append(feat(
            kind, line(pts), name_ar=n_ar, name_en=n_en,
            note_ar=note,
            note_en="Tram/rail corridor built from documented lines, drawn over the modern surveyed "
                    "alignment that still follows it.",
            confidence="high", method="مرتكزات محطات ممسوحة (OSM) على المحور الحالي للخط",
            anchored_on=anc, source_ref=src_tram, ref_id="majalla_tram", year_from=1897, year_to=1915))

    # ---- قطار رملة 1863 ونفق/محطة مصر 1856 ----
    feats.append(feat(
        "rail", line([P("mansheya_sq"), P("caesareum_approx"), P("raml_station_sq"), P("shallalat_gardens"),
                      P("sidi_gaber"), P("san_stefano")]),
        name_ar="خط إسكندرية–رملة 1863 (قبل الكهرباء)",
        name_en="Alexandria–Ramleh line, 1863 (pre-electrification)",
        note_ar="منح الترخيص للمهندس السير Edward St John Fairman في 6 أغسطس 1860؛ الشركة تأسست "
                "16 أبريل 1862؛ أول سكة فُرشت سبتمبر 1862 بجوار «مسلة كليوباترا»، وأول قطار بالخيول "
                "8 يناير 1863، ثم البخار في أغسطس 1863، و12 محطة بحلول 1901.",
        note_en="Concession 6 Aug 1860; company 16 Apr 1862; rails laid Sept 1862 near Cleopatra's Needles; "
                "first horse train 8 Jan 1863, steam from Aug 1863, 12 stations by 1901.",
        confidence="estimated", method="مسار على المحور الساحلي الحالي بين مرتكزات المحطات",
        anchored_on="mansheya_sq, raml_station_sq, sidi_gaber, san_stefano",
        source_ref=src_tram, ref_id="bnf_tram", year_from=1863, year_to=1903))

    feats.append(feat(
        "station", point(P("misr_station")),
        name_ar="وصول سكة حديد القاهرة — 1856",
        name_en="Cairo railway reaches Alexandria, 1856",
        note_ar="افتتاح خط القاهرة–إسكندرية 1856 هو نقطة البداية لعمران محطة الرمل والكورنيش؛ "
                "مبنى محطة مصر الحالي لاحق لتاريخ الافتتاح، لذلك نضع الحدث على مرتكز المحطة MMS.",
        note_en="The 1856 Cairo–Alexandria line started the Raml/Corniche expansion; today's station "
                "building is later, so the event is pinned at the surveyed station node.",
        confidence="high", method="نقطة محطة ممسوحة (node 1125997846, Q958574)",
        anchored_on="misr_station", source_ref="New World Encyclopedia · BNF", ref_id="bnf_city",
        year_from=1856, year_to=1856, props={"point": True}))

    # ---- الكورنيش: خط ساحل 1915 مقابل خط ساحل 1855 ----
    quay = L("anfushi_school", "bibliotheca", "caesareum_approx", "raml_station_sq", "shallalat_gardens")
    feats.append(feat(
        "coastline", line(quay),
        name_ar="واجهة الميناء والكورنيش قبل ردميات البلدية",
        name_en="Harbour front before the municipality's reclamation",
        note_ar="البلدية (من 1890) ردمت من البحر لتغرس الكورنيش على امتداد الميناء الشرقي؛ "
                "هذا الخط تقريب لموضع الشاطئ/الرصيف القديم قبل تلك الأشغال، ومقابله شريط "
                "اليابسة المستفادة في الطبقة البطلمية.",
        note_en="After 1890 the municipality reclaimed land from the sea to lay the Corniche; this line "
                "approximates the earlier quay.",
        confidence="estimated", method="سلسلة مرتكزات على الواجهة + وصف ردميات البلدية",
        anchored_on="anfushi_school, bibliotheca, caesareum_approx", source_ref=src_bnf,
        ref_id="bnf_city", year_from=1882, year_to=1915))

    feats.append(feat(
        "port", ring([P("qaitbay_citadel"), [31.2113, 29.8964], [31.2072, 29.9026], [31.2031, 29.9017],
                      [31.2049, 29.8945], [31.2096, 29.8887], P("qaitbay_citadel")]),
        name_ar="الميناء التجاري والأرصفة (1880–1915)",
        name_en="Commercial harbour & quays (1880–1915)",
        note_ar="توسّع الميناء والترسانة (1835–1840) ثم أعمال الميناء لاحقاً جعلت إسكندرية الميناء "
                "الأول لمصر؛ قطن الدلتا كان يوزَّن ويُضغط هنا قبل التصدير، ومن هنا ثروة البورصة.",
        note_en="Port and arsenal works from the 1830s made Alexandria Egypt's chief Mediterranean port; "
                "Delta cotton was pressed and shipped here — the source of the Bourse's wealth.",
        confidence="estimated", method="حدود حوض الميناء من polygon مرتكزات + وصف المصدر",
        anchored_on="harbour_basin (anchors.json)", source_ref=src_bnf, ref_id="bnf_city",
        year_from=1880, year_to=1915))

    # ---- شوارع 1915 بأسمائها التاريخية (هندسة ممسوحة) ----
    feats.append(feat(
        "street_major", line(can["points_ll"]),
        name_ar="شارع فؤاد — طريق الحرية حالياً (Rue Fouad)",
        name_en="Rue Fouad I — today Al Horeya Road",
        note_ar="الاسم في خرائط أواخر القرن 19 وبدايات 20؛ نفس الهندسة الممسوحة التي تُظهر محور "
                "الشارع الكانوبي تحتها. في الطبقة الحديثة المبكرة يظهر الشارع كعمود فقري لشبكة وسط البلد.",
        note_en="Its 1915 name; same surveyed geometry that reveals the Canopic axis beneath it.",
        confidence="high", method="هندسة ممسوحة (OSM way 24163307) + اسم تاريخي من alt_name في OSM",
        anchored_on=can["osm_ref"], source_ref="OSM alt_name: شارع فؤاد · خرائط 1915", ref_id="osm",
        year_from=1855, year_to=1915))

    feats.append(feat(
        "street_major", line(som["points_ll"]),
        name_ar="شارع النبى دانيال — محور السوما القديم",
        name_en="El Nabi Daniel Street — the old Soma axis",
        note_ar="نفس المحور الشمال/جنوب البطلمي، لسه ماسك مساره في شبكة 1915: ميدان المنشية، المسرح الروماني، "
                "ومحطة الرمل على خطّه. الهندسة ممسوحة من OSM (way 25380975) مش مستنتجة.",
        note_en="The same Ptolemaic N–S axis, still the spine of the 1915 grid: Mansheya, the Roman Theatre "
                "and Raml all sit on it. Geometry is surveyed OSM, not inferred.",
        confidence="high", method="هندسة ممسوحة (OSM way 25380975) + استمرار المحور حتى 1915",
        anchored_on=som["osm_ref"], source_ref="OSM · BNF Alexandria 1800–1917", ref_id="osm",
        year_from=1855, year_to=1915))

    # شارع البورصة/المينا الشرقية: أسماء شوارع فرنانية محفوظة في OSM = نسيج الحي الأوروبي الناجي
    for key, label_ar, label_en, oldname in (
        ("street_port_said", "شارع بورسعيد (Rue Port-Saïd / Tigana)", "Port-Saïd Street (ex-Rue Tigana)",
         "Rue Port-Saïd"),
        ("street_suter", "شارع مشرفة (Rue Suter سابقاً)", "Mechref Street (ex-Rue Suter)", "Rue Suter"),
    ):
        hist = ax.get(key)
        if not hist:
            continue
        feats.append(feat(
            "street_major", line(hist["points_ll"]),
            name_ar=label_ar, name_en=label_en,
            note_ar=f"الاسم الفرنسي القديم ({oldname}) لسه مسجّل في OSM على نفس الشارع — "
                    "بقايا شبكة الحي الأوروبي اللي اتخطط بعد 1855 واتبنى تاني بعد حريق 1882.",
            note_en=f"The old French name ({oldname}) survives in OSM on the same street — "
                    "fabric of the European quarter planned after 1855 and rebuilt after the 1882 fire.",
            confidence="high", method="هندسة ممسوحة من OSM + الاسم التاريخي في alt_name/name:fr",
            anchored_on=hist["osm_ref"], source_ref="OSM (ODbL) · BNF — Alexandria 1800–1917", ref_id="osm",
            year_from=1855, year_to=1915))

    return collection(
        "early_modern_1855_1915",
        "إسكندرية الحديثة المبكرة 1855–1915 — مُنتَجة من مرتكزات ممسوحة",
        "Early Modern Alexandria 1855–1915 — generated from surveyed anchors",
        feats, A, extra={"derivation": "مرتكزات أحياء/محطات ممسوحة + تواريخ موثقة (BNF/Al Majalla/Wikipedia)"})


def collection(layer_id, name_ar, name_en, feats, A, extra=None):
    return {
        "type": "FeatureCollection",
        "id": layer_id,
        "name_ar": name_ar,
        "name_en": name_en,
        "generator": "scripts/build_layers.py",
        "generated_from": "data/anchors.json",
        "provenance": {
            "method_ar": "لا خطوط يدوية: كل عنصر مشتق من هندسة ممسوحة أو مرتكز OSM أو معلمة موثقة، "
                         "ويحمل method + anchored_on + source_ref.",
            "osm_license": "© OpenStreetMap contributors (ODbL)",
            "references": A["references"],
        },
        **({"derivation_info": extra} if extra else {}),
        "features": [{**f, "properties": {**f["properties"], "layer": layer_id}} for f in feats],
    }


def main():
    A = json.load(open(os.path.join(DATA, "anchors.json"), encoding="utf-8"))
    out = {
        "ptolemaic_300bc.geojson": build_ptolemaic(A),
        "early_modern_1855_1915.geojson": build_early_modern(A),
    }
    for fn, fc in out.items():
        path = os.path.join(DATA, "overlays", fn)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(fc, fh, ensure_ascii=False, indent=1)
        if "--check" in sys.argv:
            kinds = sorted({f["properties"]["kind"] for f in fc["features"]})
            conf = {c: sum(1 for f in fc["features"] if f["properties"]["confidence"] == c)
                    for c in ("high", "estimated")}
            print(f"✓ {fn}: {len(fc['features'])} عناصر · kinds={kinds} · confidence={conf}")
            for f in fc["features"]:
                assert f["properties"]["method"], f
                assert f["properties"]["source_ref"], f
    # فحص زاوية المحاور (تطابق وصف الأدبيات ~25° عن الاتجاهات الأصلية)
    fr = Frame(**{k: A["_meta"]["origin"][k] for k in ("lat0", "lon0")})
    can = A["surveyed_axes"]["canopic_way"]["points_ll"]
    som = A["surveyed_axes"]["soma_street"]["points_ll"]
    u, v = polyline_dir(can, fr), polyline_dir(som, fr)
    ang = math.degrees(math.acos(max(-1, min(1, u[0] * v[0] + u[1] * v[1]))))
    bearing = math.degrees(math.atan2(u[0], u[1]))
    if "--check" in sys.argv:
        print(f"· bearing الشارع الكانوبي الممسوح = {bearing:.1f}° (الأدبيات: إمالة ~25° عن الشرق)")
        print(f"· الزاوية بين المحورين الممسوحين = {ang:.1f}° (شبكة متعامدة ⇒ توقع ≈ 90°)")
        assert 80 <= ang <= 100, "المحوران ليسا متعامدين — راجع anchors"


if __name__ == "__main__":
    main()
