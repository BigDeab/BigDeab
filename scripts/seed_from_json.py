#!/usr/bin/env python3
"""
يولّد db/seed.sql من ملفات /data (نفس البيانات التي يقرأها النموذج الأولي).

    python3 scripts/seed_from_json.py > db/seed.sql
    psql "$DATABASE_URL" -f db/schema.sql -f db/seed.sql

بهذا يبقى JSON الخاص بالـ MVP والـ SQL الخاص بالإنتاج نسخة واحدة من الحقيقة.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")


def load(name):
    with open(os.path.join(DATA, name), encoding="utf-8") as fh:
        return json.load(fh)


def q(value):
    """تحويل قيمة بايثون إلى حرفية SQL آمنة."""
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, (int, float)):
        return repr(value)
    return "'" + str(value).replace("'", "''") + "'"


def point_geom(lon, lat):
    return f"ST_SetSRID(ST_MakePoint({lon}, {lat}), 4326)::geography"


def geo_geom(geom):
    """GEOGRAPHY من GeoJSON (خط أو مضلع)."""
    js = json.dumps(geom, ensure_ascii=False).replace("'", "''")
    return f"ST_SetSRID(ST_GeomFromGeoJSON('{js}'), 4326)::geography"


def rows(table, columns, records):
    out = [f"-- {table}"]
    for rec in records:
        vals = ", ".join(q(rec.get(c)) for c in columns)
        out.append(f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({vals}) ON CONFLICT DO NOTHING;")
    return "\n".join(out) + "\n"


def jdoc(value):
    """تمثيل JSON آمن داخل jsonb (أرقام/كائنات)."""
    return q(json.dumps(value, ensure_ascii=False, separators=(",", ":")))


def main():
    anchors = load("anchors.json")
    layers = load("layers.json")
    source_ids = {r.get("id") for r in anchors.get("references", [])}
    landmarks = load("landmarks.json")
    tours = load("tours.json")
    events = load("events.json")
    rasters = load("rasters.json")

    lines = [
        "-- مولَّد آلياً بواسطة scripts/seed_from_json.py",
        f"-- {datetime.now(timezone.utc).isoformat(timespec='seconds')}",
        "BEGIN;",
        "TRUNCATE story_open_events, tour_progress, tours, historic_rasters, events, layer_features, landmarks, layers, sources CASCADE;",
        "",
    ]

    # 0) مصادر المراجع (من anchors.json)
    lines.append("-- sources")
    for ref in anchors.get("references", []):
        lines.append(
            "INSERT INTO sources (id, label_ar, url) VALUES ("
            + ", ".join([q(ref.get("id")), q(ref.get("label_ar")), q(ref.get("url"))])
            + ") ON CONFLICT DO NOTHING;")
    lines.append("")

    # 1) layers
    layer_cols = ["id", "title_ar", "title_en", "period_ar", "period_en", "year_from", "year_to",
                  "is_base", "tile_url", "overlay_file", "source_name", "license_note",
                  "default_opacity", "sort_order"]
    lines.append(rows("layers", layer_cols, layers))

    # 2) landmarks — الإحداثيات في JSON هي [lon, lat]
    lines.append("-- landmarks")
    lm_cols = ["id", "layer_id", "name_ar", "name_en", "category", "anchor", "short_summary", "short_summary_en",
               "full_story", "full_story_en", "confidence", "image_url", "audio_url",
               "source_ref", "source_ref_en", "sort_hint", "year_from", "year_to",
               "image_kind", "image_caption", "image_caption_en", "image_credit_ar", "image_credit_en",
               "audio_lang", "audio_duration_s", "audio_credit_ar", "audio_credit_en"]
    for i, lm in enumerate(landmarks):
        vals = ", ".join(q(lm.get(c)) for c in lm_cols)
        lines.append(
            f"INSERT INTO landmarks ({', '.join(lm_cols)}, geom) "
            f"VALUES ({vals}, {point_geom(lm['coordinates'][0], lm['coordinates'][1])}) "
            f"ON CONFLICT DO NOTHING;"
        )
    lines.append("")

    # 3) layer_features من ملفات الـ overlay
    lines.append("-- layer_features")
    for layer in layers:
        path = layer.get("overlay_file")
        if not path:
            continue
        fc = load(path[len("data/"):] if path.startswith("data/") else path)
        for f in fc["features"]:
            p = f["properties"]
            lines.append(
                "INSERT INTO layer_features (layer_id, feature_key, kind, name_ar, name_en, note_ar, note_en,"
                " confidence, method, anchored_on, source_ref, ref_id, year_from, year_to, geom) "
                "VALUES (" + ", ".join([
                    q(layer["id"]), q(p.get("id")), q(p.get("kind")), q(p.get("name_ar")), q(p.get("name_en")),
                    q(p.get("note_ar")), q(p.get("note_en")), q(p.get("confidence")),
                    q(p.get("method")), q(p.get("anchored_on")), q(p.get("source_ref")),
                    # ref_id عليه FK لجدول sources — نتجاهل أي قيمة غير مسجّلة بدل ما نفجّر التحميل
                    q(p.get("ref_id") if p.get("ref_id") in source_ids else None),
                    q(p.get("year_from")), q(p.get("year_to")),
                    geo_geom(f["geometry"]),
                ]) + ") ON CONFLICT DO NOTHING;"
            )
    lines.append("")

    # 4) tours
    tour_cols = ["id", "title_ar", "title_en", "description_ar", "description_en", "duration_min", "published"]
    for tour in tours:
        ids = ", ".join(q(x) for x in tour["landmark_ids"])
        lyr = ", ".join(q(x) for x in tour.get("layers", []))
        vals = ", ".join(q(tour.get(c)) for c in tour_cols)
        lines.append(
            f"INSERT INTO tours ({', '.join(tour_cols)}, landmark_ids, layers) "
            f"VALUES ({vals}, ARRAY[{ids}]::text[], ARRAY[{lyr}]::text[]) ON CONFLICT DO NOTHING;"
        )

    # 5) events — نفس ملفات الواجهة، بنفس السنين
    lines.append("-- events")
    ev_cols = ["id", "year", "year_label_ar", "title_ar", "title_en", "kind", "layer_id", "landmark_id", "source_ref"]
    ev_list = events if isinstance(events, list) else events.get("events", [])
    for ev in ev_list:
        lines.append(
            f"INSERT INTO events ({', '.join(ev_cols)}) VALUES ("
            + ", ".join(q(ev.get(c)) for c in ev_cols) + ") ON CONFLICT DO NOTHING;"
        )
    lines.append("")

    # 6) historic_rasters — الأركان بتتنقل كما هي؛ الطبقة مش بتعرض غير calibrated
    lines.append("-- historic_rasters (المصورة المتعايرة بس هي اللي بتظهر)")
    r_cols = ["id", "layer_id", "title_ar", "title_en", "image_file", "year_from", "year_to",
              "default_opacity", "confidence", "source_name_ar", "license_note_ar"]
    for r in rasters:
        cal = r.get("calibration", {})
        lines.append(
            "INSERT INTO historic_rasters (" + ", ".join(r_cols) +
            ", calib_status, corners, rms_m, scale_m_per_px, rotation_deg, control_points, calibrated_at) VALUES ("
            + ", ".join(q(r.get(c)) for c in r_cols) + ", "
            + ", ".join([
                q(cal.get("status", "uncalibrated")),
                jdoc(cal["corners"]) if cal.get("corners") else "NULL",
                q(cal.get("rms_m")), q(cal.get("scale_m_per_px")), q(cal.get("rotation_deg")),
                jdoc(cal.get("points", [])),
                q(cal.get("calibrated_at")),
            ]) + ") ON CONFLICT DO NOTHING;"
        )
    lines.append("")

    lines.append("COMMIT;")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
