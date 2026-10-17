-- 0002_rides: recorded rides (PLAN.md §8.2).
-- Forward-only. Schema source of truth; drizzle schema mirrors this file.
CREATE EXTENSION IF NOT EXISTS postgis;

DO $$ BEGIN
  CREATE TYPE ride_mode AS ENUM ('eskate', 'ebike', 'escooter', 'euc', 'push', 'pedal', 'kick');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE sync_status AS ENUM ('local', 'uploaded', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- visibility enum ships with 0001; reused here.
CREATE TABLE IF NOT EXISTS rides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  device_id text NOT NULL,
  mode ride_mode NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  duration_s integer NOT NULL,
  distance_m real NOT NULL,
  elev_gain_m real NOT NULL,
  max_speed_kmh real NOT NULL,
  avg_speed_kmh real NOT NULL,
  battery_wh_used real NOT NULL,
  board_config jsonb NOT NULL,
  track geometry(LineString, 4326) NOT NULL,
  -- Nullable by design: pruned to NULL after 365 days (PLAN.md §8.3).
  raw_track jsonb,
  -- Server stamps the user's privacy_default on insert (PLAN.md §8.2);
  -- the column default mirrors the privacy-first fallback (users.privacy_default).
  visibility visibility NOT NULL DEFAULT 'private',
  -- Rows created via the API have been uploaded; 'local'/'failed' are client-sync states.
  sync_status sync_status NOT NULL DEFAULT 'uploaded',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rides_user_id_started_at_idx ON rides (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS rides_track_gist_idx ON rides USING GIST (track);
