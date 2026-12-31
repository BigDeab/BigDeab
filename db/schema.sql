-- ============================================================
-- إسكندرية عبر الزمن — MVP Schema (PostgreSQL 14+ / PostGIS 3)
-- مطابق لملفات /data/*.json المستخدمة في النموذج الأولي
-- ملاحظة: الإحداثيات [lon, lat] في JSON = ST_SetSRID(ST_MakePoint(lon, lat), 4326)
-- ============================================================

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1) الطبقات الزمنية (شريط التبديل بين العصور)
CREATE TABLE IF NOT EXISTS layers (
    id              VARCHAR(50) PRIMARY KEY,            -- 'ptolemaic_300bc'
    title_ar        VARCHAR(120) NOT NULL,              -- 'إسكندرية البطلمية والرومانية'
    title_en        VARCHAR(120),
    period_ar       VARCHAR(60),                        -- '300 ق.م – 400 م' (نص جاهز للواجهة)
    period_en       VARCHAR(60),
    year_from       INT,                                -- -300
    year_to         INT,                                -- 400
    is_base         BOOLEAN NOT NULL DEFAULT FALSE,     -- TRUE للطبقة المرجعية الحالية
    tile_url        TEXT,                               -- Raster/Vector Tiles على CDN (طبقة الحاضر)
    overlay_file    TEXT,                               -- GeoJSON للـ MVP، أو اسم الـ tileset لاحقاً
    source_name     TEXT NOT NULL,                      -- 'إعادة بناء محمود بك الفلكي (1866)'
    license_note    TEXT,                               -- الرخصة + توضيح 'إعادة بناء'
    default_opacity NUMERIC(4,3) DEFAULT 0.750 CHECK (default_opacity BETWEEN 0 AND 1),
    sort_order      INT NOT NULL DEFAULT 1,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS layers_sort_idx ON layers (sort_order);

-- 2) المعالم / الدبابيس
CREATE TABLE IF NOT EXISTS landmarks (
    id              VARCHAR(60) PRIMARY KEY,            -- 'heptastadion'
    layer_id        VARCHAR(50) NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
    name_ar         VARCHAR(150) NOT NULL,
    name_en         VARCHAR(150),
    category        VARCHAR(40) NOT NULL DEFAULT 'monument'
                    CHECK (category IN ('monument','street','port','lost_site','underwater',
                                        'necropolis','square','religious','institution','infrastructure')),
    anchor          VARCHAR(160),                               -- من أي مرتكز حقيقي أُخذ الموقع
    geom            GEOGRAPHY(Point, 4326) NOT NULL,    -- [lon, lat]
    short_summary   TEXT NOT NULL,                      -- سطرين عند أول ضغطة
    short_summary_en TEXT,
    full_story      TEXT,
    full_story_en   TEXT,
    confidence      VARCHAR(20) NOT NULL DEFAULT 'high'
                    CHECK (confidence IN ('high','estimated')),   -- مهم للمصداقية الأثرية
    image_url       TEXT,
    image_kind      VARCHAR(20) NOT NULL DEFAULT 'none'
                    CHECK (image_kind IN ('none','photo','archive_photo','plan','ai_illustration')),
    image_caption   TEXT,                               -- لازم يتعلن بوضوح: رسم ولا وثيقة
    image_caption_en TEXT,
    image_credit_ar TEXT,                               -- إسناد/تحذير الأمانة
    image_credit_en TEXT,
    audio_url       TEXT,                               -- مسار صوتي (اشتراك لاحقاً)
    audio_lang      VARCHAR(8),                         -- 'ar' / 'en'
    audio_duration_s INT,                               -- المدة ظاهرة للمستخدم قبل التشغيل
    audio_credit_ar TEXT,                               -- 'سرد تركيبي — ليس تسجيلًا بشريًا'
    audio_credit_en TEXT,
    source_ref      TEXT,
    source_ref_en   TEXT,
    sort_hint       INT DEFAULT 1,
    year_from       INT,                                -- نافذة صلاحية الدبوس (شريط الزمن المستمر)
    year_to         INT,                                -- 2026 = لسه موجود
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS landmarks_geom_idx ON landmarks USING GIST (geom);
CREATE INDEX IF NOT EXISTS landmarks_layer_idx ON landmarks (layer_id);
CREATE INDEX IF NOT EXISTS landmarks_category_idx ON landmarks (category);
CREATE INDEX IF NOT EXISTS landmarks_years_idx    ON landmarks (year_from, year_to);

-- 2b) جدول المراجع (يغذّي قائمة «المصادر» في الواجهة)
CREATE TABLE IF NOT EXISTS sources (
    id              VARCHAR(40) PRIMARY KEY,            -- 'goddio', 'bnf_tram' …
    label_ar        TEXT NOT NULL,
    url             TEXT,
    license_note    TEXT
);

-- 3) العناصر المخططة في الطبقات (حدود المدينة، الشوارع، خط الساحل…)
--    مفصولة عن الدبابيس لأن العرض متجهي والتحكم بالشفافية يكون على مستوى الـ kind
CREATE TABLE IF NOT EXISTS layer_features (
    id              BIGSERIAL PRIMARY KEY,
    layer_id        VARCHAR(50) NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
    feature_key     VARCHAR(90),                        -- نفس الـ id في ملف الـ GeoJSON (تتبّع بين SQL والواجهة)
    kind            VARCHAR(40) NOT NULL,               -- 'coastline' | 'street_major' | 'grid_minor' …
    name_ar         VARCHAR(150),
    name_en         VARCHAR(150),
    note_ar         TEXT,                               -- يظهر في الـ popup عند الضغط على العنصر
    note_en         TEXT,
    confidence      VARCHAR(20) NOT NULL DEFAULT 'estimated'
                    CHECK (confidence IN ('high','estimated')),
    -- ---- التوثيق: كل عنصر لازم يقدر يجاوب «ليه المكان ده؟» ----
    method          TEXT NOT NULL,                      -- مثال: 'هندسة ممسوحة' / 'إزاحة موازية +334 م'
    anchored_on     TEXT,                               -- مرجع OSM أو قائمة مرتكزات
    source_ref      TEXT,                               -- اسم المصدر كما يظهر في الواجهة
    ref_id          VARCHAR(40) REFERENCES sources(id) ON DELETE SET NULL,
    year_from       INT,                                -- -300 أو 1882 …
    year_to         INT,
    geom            GEOGRAPHY NOT NULL                  -- POINT / LINESTRING / MULTILINESTRING / POLYGON
  );
CREATE INDEX IF NOT EXISTS layer_features_layer_idx ON layer_features (layer_id, kind);
CREATE INDEX IF NOT EXISTS layer_features_years_idx ON layer_features (layer_id, year_from, year_to);
CREATE INDEX IF NOT EXISTS layer_features_geom_idx ON layer_features USING GIST (geom);

-- 4) المسارات / الجولات (Retention)
CREATE TABLE IF NOT EXISTS tours (
    id              VARCHAR(50) PRIMARY KEY,
    title_ar        VARCHAR(150) NOT NULL,
    title_en        VARCHAR(150),
    description_ar  TEXT,
    description_en  TEXT,
    duration_min    INT,
    landmark_ids    TEXT[] NOT NULL DEFAULT '{}',       -- مصفوفة مرتّبة بمعرّفات الدبابيس
    layers          TEXT[],                             -- الطبقات التي تحتاجها الجولة
    published       BOOLEAN NOT NULL DEFAULT TRUE
);

-- 5) لقطة الجولة وقت التشغيل — لعدّ الخطوات المنجزة (أساس للـ retention metrics)
CREATE TABLE IF NOT EXISTS tour_progress (
    id              BIGSERIAL PRIMARY KEY,
    tour_id         VARCHAR(50) NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
    landmark_id     VARCHAR(60) NOT NULL REFERENCES landmarks(id) ON DELETE CASCADE,
    visitor_id      TEXT NOT NULL,                      -- مجهول الهوية في MVP (device id)
    completed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tour_id, landmark_id, visitor_id)
);
CREATE INDEX IF NOT EXISTS tour_progress_tour_idx ON tour_progress (tour_id, completed_at);

-- 6) حدث فتح القصة — أبسط مقياس نجاح للمحتوى
CREATE TABLE IF NOT EXISTS story_open_events (
    id              BIGSERIAL PRIMARY KEY,
    landmark_id     VARCHAR(60) NOT NULL REFERENCES landmarks(id) ON DELETE CASCADE,
    layer_id        VARCHAR(50) NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
    visitor_id      TEXT NOT NULL,
    era_shown       VARCHAR(50),
    opened_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS story_open_idx ON story_open_events (opened_at DESC, landmark_id);

-- 5) أحداث مؤرَّخة على خط الزمن (تغذّي علاماتها tick marks في الواجهة)
CREATE TABLE IF NOT EXISTS events (
    id              VARCHAR(60) PRIMARY KEY,
    year            INT NOT NULL,                       -- −331 … 2026 (سالب = قبل الميلاد)
    year_label_ar   VARCHAR(60),                        -- '٣٣١ ق.م'
    title_ar        VARCHAR(200) NOT NULL,
    title_en        VARCHAR(200),
    kind            VARCHAR(30) NOT NULL DEFAULT 'event',   -- founding / destruction / built / opened
    layer_id        VARCHAR(50) REFERENCES layers(id) ON DELETE SET NULL,
    landmark_id     VARCHAR(60) REFERENCES landmarks(id) ON DELETE SET NULL,
    source_ref      TEXT
);
CREATE INDEX IF NOT EXISTS events_year_idx ON events (year);

-- 6) الخرائط التاريخية المصورة (georeferenced rasters)
--    الأركان محفوظة كـ jsonb [[lon,lat]×4] لأن MapLibre image source بيطلبها كذلك؛
--    status لازم يبقى 'calibrated' قبل ما الطبقة تظهر — مفيش حدود مخمّنة.
CREATE TABLE IF NOT EXISTS historic_rasters (
    id              VARCHAR(60) PRIMARY KEY,
    layer_id        VARCHAR(50) NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
    title_ar        VARCHAR(200) NOT NULL,
    title_en        VARCHAR(200),
    image_file      TEXT NOT NULL,
    year_from       INT,
    year_to         INT,
    default_opacity REAL NOT NULL DEFAULT 0.55,
    confidence      VARCHAR(20) NOT NULL DEFAULT 'estimated'
                    CHECK (confidence IN ('high','estimated')),
    source_name_ar  TEXT,
    license_note_ar TEXT,
    calib_status    VARCHAR(20) NOT NULL DEFAULT 'uncalibrated'
                    CHECK (calib_status IN ('uncalibrated','calibrated','rejected')),
    corners         JSONB,                              -- [NW, NE, SE, SW]
    rms_m           REAL,                               -- متوسط الباقي بالمتر — لازم يبقى ظاهر
    scale_m_per_px  REAL,
    rotation_deg    REAL,
    control_points  JSONB,                              -- audit trail: بكسل ↔ إحداثي
    calibrated_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS historic_rasters_layer_idx ON historic_rasters (layer_id, calib_status);

-- ---------- استعلامات جاهزة للواجهة ----------

-- كل العناصر الصالحة في سنة معيّنة (أساس شريط الزمن الحقيقي بدل الطبقات الثابتة)
CREATE OR REPLACE FUNCTION features_for_year(p_year INT)
RETURNS TABLE (layer_id VARCHAR, kind VARCHAR, name_ar VARCHAR, confidence VARCHAR, geojson JSONB)
LANGUAGE sql STABLE AS $$
  SELECT lf.layer_id, lf.kind, lf.name_ar, lf.confidence,
         ST_AsGeoJSON(lf.geom::geometry)::jsonb
    FROM layer_features lf
   WHERE (lf.year_from IS NULL OR lf.year_from <= p_year)
     AND (lf.year_to   IS NULL OR lf.year_to   >= p_year);
$$;

-- دبابيس صالحة في سنة معيّنة (نفس عقد features_for_year)
CREATE OR REPLACE FUNCTION pins_for_year(p_year INT)
RETURNS TABLE (id VARCHAR, name_ar VARCHAR, category VARCHAR, confidence VARCHAR, geojson JSONB)
LANGUAGE sql STABLE AS $$
  SELECT l.id, l.name_ar, l.category, l.confidence,
         ST_AsGeoJSON(l.geom::geometry)::jsonb
    FROM landmarks l
   WHERE (l.year_from IS NULL OR l.year_from <= p_year)
     AND (l.year_to   IS NULL OR l.year_to   >= p_year);
$$;

-- المصورات الجاهزة للعرض في سنة معيّنة: المتعايرة بس، ولسه حاملة بواقيها
CREATE OR REPLACE FUNCTION rasters_for_year(p_year INT)
RETURNS TABLE (id VARCHAR, image_file TEXT, corners JSONB, rms_m REAL, opacity REAL)
LANGUAGE sql STABLE AS $$
  SELECT r.id, r.image_file, r.corners, r.rms_m, r.default_opacity
    FROM historic_rasters r
   WHERE r.calib_status = 'calibrated'
     AND r.corners IS NOT NULL
     AND (r.year_from IS NULL OR r.year_from <= p_year)
     AND (r.year_to   IS NULL OR r.year_to   >= p_year);
$$;

-- دبابيس طبقة معيّنة داخل نطاق شاشة الخريطة
-- SELECT * FROM v_landmarks_full
--  WHERE layer_id = 'ptolemaic_300bc'
--    AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(29.9065, 31.2075), 4326)::geography, 6000);

CREATE OR REPLACE VIEW v_landmarks_full AS
SELECT l.id,
       l.name_ar, l.name_en, l.category, l.confidence,
       l.short_summary, l.short_summary_en,
       ST_AsGeoJSON(l.geom::geometry)::jsonb AS geojson,
       lay.title_ar AS layer_title_ar,
       lay.period_ar AS layer_period,
       lay.source_name
  FROM landmarks l
  JOIN layers lay ON lay.id = l.layer_id;

-- خطوات الجولة مرتّبة بنفس ترتيب المصفوفة
CREATE OR REPLACE FUNCTION tour_steps(p_tour_id VARCHAR)
RETURNS TABLE (step_no INT, landmark_id VARCHAR, name_ar VARCHAR, name_en VARCHAR)
LANGUAGE sql STABLE AS $$
  SELECT ordinality::int,
         lm.id::varchar,
         lm.name_ar,
         lm.name_en
    FROM tours t,
         UNNEST(t.landmark_ids) WITH ORDINALITY AS s(lm_id, ordinality)
         JOIN landmarks lm ON lm.id = s.lm_id
   WHERE t.id = p_tour_id
   ORDER BY ordinality;
$$;
