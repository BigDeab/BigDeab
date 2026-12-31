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


def main():
    anchors = load("anchors.json")
    layers = load("layers.json")
    landmarks = load("landmarks.json")
    tours = load("tours.json")

    lines = [
        "-- مولَّد آلياً بواسطة scripts/seed_from_json.py",
        f"-- {datetime.now(timezone.utc).isoformat(timespec='seconds')}",
        "BEGIN;",
        "TRUNCATE story_open_events, tour_progress, tours, layer_features, landmarks, layers, sources CASCADE;",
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
               "source_ref", "source_ref_en", "sort_hint"]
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
                "INSERT INTO layer_features (layer_id, kind, name_ar, name_en, note_ar, note_en, confidence, geom) "
                "VALUES (" + ", ".join([
                    q(layer["id"]), q(p.get("kind")), q(p.get("name_ar")), q(p.get("name_en")),
                    q(p.get("note_ar")), q(p.get("note_en")), q(p.get("confidence")),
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

    lines.append("COMMIT;")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
