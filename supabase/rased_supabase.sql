-- منظومة راصد السيادية — الإصدار المتقدم V3 (RASED SOVEREIGN COMMAND V3)
-- مطور النظام: الجراح الصبري
-- قاعدة بيانات مكانية متكاملة (PostGIS + Geofencing + RPC + Realtime)

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. جدول الأهداف والوحدات الميدانية
CREATE TABLE IF NOT EXISTS public.targets (
  id BIGSERIAL PRIMARY KEY,
  target_code TEXT UNIQUE NOT NULL,
  target_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'ميداني',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  last_seen_at TIMESTAMPTZ,
  last_latitude DOUBLE PRECISION,
  last_longitude DOUBLE PRECISION,
  last_geom geography(Point, 4326),
  last_accuracy REAL,
  last_speed REAL,
  last_heading REAL,
  last_altitude DOUBLE PRECISION,
  battery_level REAL,
  is_charging BOOLEAN DEFAULT FALSE,
  last_geofence_alert TEXT,
  last_offline_synced BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.targets ADD COLUMN IF NOT EXISTS last_speed REAL;
ALTER TABLE public.targets ADD COLUMN IF NOT EXISTS last_heading REAL;
ALTER TABLE public.targets ADD COLUMN IF NOT EXISTS last_altitude DOUBLE PRECISION;
ALTER TABLE public.targets ADD COLUMN IF NOT EXISTS battery_level REAL;
ALTER TABLE public.targets ADD COLUMN IF NOT EXISTS is_charging BOOLEAN DEFAULT FALSE;

-- إدخال الأهداف الافتراضية لضمان جاهزية القائمة الفورية
INSERT INTO public.targets (target_code, target_name, category, status)
VALUES
  ('TGT-01', 'وحدة الرصد الميداني - 01', 'ميداني', 'ACTIVE'),
  ('TGT-02', 'مركبة متابعة - 02', 'مركبة', 'ACTIVE'),
  ('TGT-03', 'نقطة تحقق - 03', 'نقطة', 'ACTIVE')
ON CONFLICT (target_code) DO NOTHING;

-- 2. جدول سجل الإحداثيات والمسارات
CREATE TABLE IF NOT EXISTS public.location_logs (
  id BIGSERIAL PRIMARY KEY,
  event_id UUID UNIQUE NOT NULL,
  target_code TEXT NOT NULL REFERENCES public.targets(target_code) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  geom geography(Point, 4326),
  accuracy REAL,
  speed REAL,
  heading REAL,
  altitude DOUBLE PRECISION,
  battery_level REAL,
  is_charging BOOLEAN DEFAULT FALSE,
  source_type TEXT NOT NULL DEFAULT 'GPS_HIGH_ACCURACY',
  captured_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_offline_synced BOOLEAN NOT NULL DEFAULT FALSE,
  geofence_alert TEXT
);

ALTER TABLE public.location_logs ADD COLUMN IF NOT EXISTS heading REAL;
ALTER TABLE public.location_logs ADD COLUMN IF NOT EXISTS altitude DOUBLE PRECISION;
ALTER TABLE public.location_logs ADD COLUMN IF NOT EXISTS battery_level REAL;
ALTER TABLE public.location_logs ADD COLUMN IF NOT EXISTS is_charging BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_rased_logs_target_captured
  ON public.location_logs (target_code, captured_at ASC);

CREATE INDEX IF NOT EXISTS idx_rased_logs_geom
  ON public.location_logs USING GIST (geom);

-- 3. جدول النطاقات الجغرافية (Geofence Zones)
CREATE TABLE IF NOT EXISTS public.geofence_zones (
  id BIGSERIAL PRIMARY KEY,
  zone_code TEXT UNIQUE NOT NULL,
  zone_name TEXT NOT NULL,
  center_geom geography(Point, 4326) NOT NULL,
  radius_meters DOUBLE PRECISION NOT NULL CHECK (radius_meters > 0),
  alert_type TEXT NOT NULL DEFAULT 'PRIORITY_ZONE',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rased_zones_center
  ON public.geofence_zones USING GIST (center_geom);

-- 4. جدول حالة كل هدف داخل كل نطاق
CREATE TABLE IF NOT EXISTS public.target_zone_states (
  target_code TEXT NOT NULL REFERENCES public.targets(target_code) ON DELETE CASCADE,
  zone_code TEXT NOT NULL REFERENCES public.geofence_zones(zone_code) ON DELETE CASCADE,
  is_inside BOOLEAN NOT NULL,
  last_distance_meters INTEGER NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (target_code, zone_code)
);

-- 5. جدول تنبيهات الدخول والخروج من النطاقات
CREATE TABLE IF NOT EXISTS public.geofence_alerts (
  id BIGSERIAL PRIMARY KEY,
  event_id UUID NOT NULL,
  target_code TEXT NOT NULL REFERENCES public.targets(target_code) ON DELETE CASCADE,
  zone_code TEXT NOT NULL REFERENCES public.geofence_zones(zone_code) ON DELETE CASCADE,
  zone_name TEXT NOT NULL,
  transition_type TEXT NOT NULL CHECK (transition_type IN ('ZONE_ENTRY', 'ZONE_EXIT')),
  message TEXT NOT NULL,
  distance_meters INTEGER NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rased_alerts_captured
  ON public.geofence_alerts (captured_at DESC, id DESC);

-- النطاق الافتراضي الرئيسي
INSERT INTO public.geofence_zones (zone_code, zone_name, center_geom, radius_meters, alert_type)
VALUES (
  'ZONE-MAIN-IBB',
  'نطاق الرصد الرئيسي - إب',
  ST_SetSRID(ST_MakePoint(44.1833, 13.9667), 4326)::geography,
  3000,
  'PRIORITY_ZONE'
)
ON CONFLICT (zone_code) DO NOTHING;

-- دالة مزامنة النقاط وتقييم النطاقات الجغرافية تلقائياً
CREATE OR REPLACE FUNCTION public.rased_sync_events(p_events JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ev JSONB;
  v_event_id UUID;
  v_target_code TEXT;
  v_target_name TEXT;
  v_category TEXT;
  v_lat DOUBLE PRECISION;
  v_lon DOUBLE PRECISION;
  v_accuracy REAL;
  v_speed REAL;
  v_heading REAL;
  v_altitude DOUBLE PRECISION;
  v_battery REAL;
  v_charging BOOLEAN;
  v_source TEXT;
  v_captured_at TIMESTAMPTZ;
  v_offline BOOLEAN;
  v_pt geography(Point, 4326);
  v_inserted_id BIGINT;
  v_zone RECORD;
  v_prev_inside BOOLEAN;
  v_curr_inside BOOLEAN;
  v_dist INTEGER;
  v_summary TEXT := 'خارج النطاقات';
  v_first_zone BOOLEAN := TRUE;
  v_results JSONB := '[]'::jsonb;
  v_alerts JSONB := '[]'::jsonb;
  v_alert_row RECORD;
BEGIN
  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'p_events must be a JSON array');
  END IF;

  FOR ev IN SELECT * FROM jsonb_array_elements(p_events)
  LOOP
    BEGIN
      v_event_id := (ev->>'event_id')::uuid;
    EXCEPTION WHEN OTHERS THEN
      v_event_id := gen_random_uuid();
    END;

    v_target_code := UPPER(COALESCE(NULLIF(TRIM(ev->>'target_code'), ''), 'TGT-01'));
    v_target_name := COALESCE(NULLIF(TRIM(ev->>'target_name'), ''), 'وحدة رصد ' || v_target_code);
    v_category := COALESCE(NULLIF(TRIM(ev->>'category'), ''), 'ميداني');
    v_lat := (ev->>'latitude')::double precision;
    v_lon := (ev->>'longitude')::double precision;
    v_accuracy := COALESCE((ev->>'accuracy')::real, 5);
    v_speed := COALESCE((ev->>'speed')::real, 0);
    v_heading := (ev->>'heading')::real;
    v_altitude := (ev->>'altitude')::double precision;
    v_battery := (ev->>'battery_level')::real;
    v_charging := COALESCE((ev->>'is_charging')::boolean, FALSE);
    v_source := COALESCE(NULLIF(TRIM(ev->>'source_type'), ''), 'GPS_HIGH_ACCURACY');
    v_captured_at := COALESCE((ev->>'captured_at')::timestamptz, NOW());
    v_offline := COALESCE((ev->>'is_offline_synced')::boolean, FALSE);

    IF v_lat IS NULL OR v_lon IS NULL OR v_lat < -90 OR v_lat > 90 OR v_lon < -180 OR v_lon > 180 THEN
      v_results := v_results || jsonb_build_object('event_id', v_event_id, 'status', 'INVALID');
      CONTINUE;
    END IF;

    v_pt := ST_SetSRID(ST_MakePoint(v_lon, v_lat), 4326)::geography;
    v_summary := 'خارج النطاقات';
    v_first_zone := TRUE;
    v_inserted_id := NULL;

    INSERT INTO public.targets (target_code, target_name, category, status)
    VALUES (v_target_code, v_target_name, v_category, 'ACTIVE')
    ON CONFLICT (target_code) DO UPDATE SET
      target_name = COALESCE(NULLIF(EXCLUDED.target_name, ''), public.targets.target_name),
      category = COALESCE(NULLIF(EXCLUDED.category, ''), public.targets.category),
      status = 'ACTIVE';

    INSERT INTO public.location_logs (
      event_id, target_code, latitude, longitude, geom,
      accuracy, speed, heading, altitude, battery_level, is_charging,
      source_type, captured_at, is_offline_synced, geofence_alert
    )
    VALUES (
      v_event_id, v_target_code, v_lat, v_lon, v_pt,
      v_accuracy, v_speed, v_heading, v_altitude, v_battery, v_charging,
      v_source, v_captured_at, v_offline, 'تم التقييم'
    )
    ON CONFLICT (event_id) DO NOTHING
    RETURNING id INTO v_inserted_id;

    IF v_inserted_id IS NULL THEN
      v_results := v_results || jsonb_build_object('event_id', v_event_id, 'status', 'DUPLICATE_IGNORED');
      CONTINUE;
    END IF;

    FOR v_zone IN
      SELECT zone_code, zone_name, center_geom, radius_meters
      FROM public.geofence_zones
      WHERE is_active = TRUE
      ORDER BY ST_Distance(center_geom, v_pt) ASC
    LOOP
      v_dist := ROUND(ST_Distance(v_zone.center_geom, v_pt)::numeric)::integer;
      v_curr_inside := ST_DWithin(v_zone.center_geom, v_pt, v_zone.radius_meters);

      IF v_first_zone THEN
        v_summary := CASE
          WHEN v_curr_inside THEN 'داخل ' || v_zone.zone_name || ' (' || v_dist || 'م)'
          ELSE 'خارج ' || v_zone.zone_name || ' (' || v_dist || 'م)'
        END;
        v_first_zone := FALSE;
      END IF;

      SELECT is_inside INTO v_prev_inside
      FROM public.target_zone_states
      WHERE target_code = v_target_code AND zone_code = v_zone.zone_code;

      INSERT INTO public.target_zone_states (target_code, zone_code, is_inside, last_distance_meters, updated_at)
      VALUES (v_target_code, v_zone.zone_code, v_curr_inside, v_dist, v_captured_at)
      ON CONFLICT (target_code, zone_code) DO UPDATE SET
        is_inside = EXCLUDED.is_inside,
        last_distance_meters = EXCLUDED.last_distance_meters,
        updated_at = EXCLUDED.updated_at;

      IF v_prev_inside IS NOT NULL AND v_prev_inside <> v_curr_inside THEN
        INSERT INTO public.geofence_alerts (
          event_id, target_code, zone_code, zone_name, transition_type,
          message, distance_meters, latitude, longitude, captured_at
        )
        VALUES (
          v_event_id,
          v_target_code,
          v_zone.zone_code,
          v_zone.zone_name,
          CASE WHEN v_curr_inside THEN 'ZONE_ENTRY' ELSE 'ZONE_EXIT' END,
          CASE
            WHEN v_curr_inside THEN 'دخول الهدف ' || v_target_code || ' إلى "' || v_zone.zone_name || '" (' || v_dist || 'م)'
            ELSE 'خروج الهدف ' || v_target_code || ' من "' || v_zone.zone_name || '" (' || v_dist || 'م)'
          END,
          v_dist,
          v_lat,
          v_lon,
          v_captured_at
        )
        RETURNING * INTO v_alert_row;

        v_alerts := v_alerts || to_jsonb(v_alert_row);
      END IF;
    END LOOP;

    UPDATE public.location_logs
    SET geofence_alert = v_summary
    WHERE id = v_inserted_id;

    UPDATE public.targets
    SET last_seen_at = v_captured_at,
        last_latitude = v_lat,
        last_longitude = v_lon,
        last_geom = v_pt,
        last_accuracy = v_accuracy,
        last_speed = v_speed,
        last_heading = COALESCE(v_heading, last_heading),
        last_altitude = COALESCE(v_altitude, last_altitude),
        battery_level = COALESCE(v_battery, battery_level),
        is_charging = COALESCE(v_charging, is_charging),
        last_geofence_alert = v_summary,
        last_offline_synced = v_offline
    WHERE target_code = v_target_code
      AND (last_seen_at IS NULL OR last_seen_at <= v_captured_at);

    v_results := v_results || jsonb_build_object('event_id', v_event_id, 'status', 'ACCEPTED', 'geofence_alert', v_summary);
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'results', v_results, 'alerts', v_alerts);
END;
$$;

-- دالة استرجاع مسار هدف محدد ومسافته الإجمالية عبر PostGIS
CREATE OR REPLACE FUNCTION public.rased_get_target_route(p_target_code TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ordered_pts AS (
    SELECT
      event_id, latitude, longitude, accuracy, speed, heading, altitude,
      battery_level, is_charging, source_type, captured_at, is_offline_synced, geofence_alert,
      geom::geometry AS g
    FROM public.location_logs
    WHERE target_code = UPPER(TRIM(p_target_code)) AND geom IS NOT NULL
    ORDER BY captured_at ASC, id ASC
  )
  SELECT jsonb_build_object(
    'target_code', UPPER(TRIM(p_target_code)),
    'points_count', COALESCE((SELECT COUNT(*) FROM ordered_pts), 0),
    'started_at', (SELECT MIN(captured_at) FROM ordered_pts),
    'ended_at', (SELECT MAX(captured_at) FROM ordered_pts),
    'total_distance_meters', COALESCE(
      (SELECT CASE WHEN COUNT(*) >= 2 THEN ROUND(ST_Length(ST_MakeLine(g)::geography)::numeric)::integer ELSE 0 END FROM ordered_pts),
      0
    ),
    'waypoints', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'event_id', event_id,
          'latitude', latitude,
          'longitude', longitude,
          'accuracy', accuracy,
          'speed', speed,
          'heading', heading,
          'altitude', altitude,
          'battery_level', battery_level,
          'is_charging', is_charging,
          'source_type', source_type,
          'captured_at', captured_at,
          'is_offline_synced', is_offline_synced,
          'geofence_alert', geofence_alert
        ) ORDER BY captured_at ASC
      ) FROM ordered_pts),
      '[]'::jsonb
    )
  );
$$;

-- دالة استرجاع جميع الأهداف الحية
CREATE OR REPLACE FUNCTION public.rased_get_targets_live()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'target_code', target_code,
        'target_name', target_name,
        'category', category,
        'status', status,
        'last_seen_at', last_seen_at,
        'last_latitude', last_latitude,
        'last_longitude', last_longitude,
        'last_accuracy', last_accuracy,
        'last_speed', last_speed,
        'last_heading', last_heading,
        'last_altitude', last_altitude,
        'battery_level', battery_level,
        'is_charging', is_charging,
        'last_geofence_alert', last_geofence_alert,
        'last_offline_synced', last_offline_synced
      ) ORDER BY last_seen_at DESC NULLS LAST, target_code ASC
    ),
    '[]'::jsonb
  )
  FROM public.targets;
$$;

-- دالة إضافة أو تحديث نطاق جغرافي
CREATE OR REPLACE FUNCTION public.rased_upsert_geofence(
  p_zone_code TEXT,
  p_zone_name TEXT,
  p_lat DOUBLE PRECISION,
  p_lon DOUBLE PRECISION,
  p_radius_meters DOUBLE PRECISION,
  p_is_active BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
BEGIN
  INSERT INTO public.geofence_zones (zone_code, zone_name, center_geom, radius_meters, is_active)
  VALUES (
    UPPER(TRIM(p_zone_code)),
    TRIM(p_zone_name),
    ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326)::geography,
    p_radius_meters,
    COALESCE(p_is_active, TRUE)
  )
  ON CONFLICT (zone_code) DO UPDATE SET
    zone_name = EXCLUDED.zone_name,
    center_geom = EXCLUDED.center_geom,
    radius_meters = EXCLUDED.radius_meters,
    is_active = EXCLUDED.is_active
  RETURNING id, zone_code, zone_name, ST_Y(center_geom::geometry) AS lat, ST_X(center_geom::geometry) AS lon, radius_meters, is_active
  INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

-- دالة استرجاع النطاقات الجغرافية
CREATE OR REPLACE FUNCTION public.rased_get_geofences()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'zone_code', zone_code,
        'zone_name', zone_name,
        'lat', ST_Y(center_geom::geometry),
        'lon', ST_X(center_geom::geometry),
        'radius_meters', radius_meters,
        'alert_type', alert_type,
        'is_active', is_active
      ) ORDER BY id ASC
    ),
    '[]'::jsonb
  )
  FROM public.geofence_zones;
$$;

-- صلاحيات الوصول الآمنة للواجهات
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;

-- تفعيل Realtime للجداول الرئيسية بأمان
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.targets;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.location_logs;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.geofence_alerts;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
