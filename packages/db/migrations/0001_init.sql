CREATE TABLE IF NOT EXISTS recordings (
  id text PRIMARY KEY,
  kind text NOT NULL,
  source text NOT NULL,
  status text NOT NULL,
  failure_reason text,
  title text NOT NULL,
  description text,
  created_at text NOT NULL,
  started_at_epoch_ms bigint NOT NULL,
  ended_at_epoch_ms bigint,
  duration_ms integer NOT NULL DEFAULT 0,
  page jsonb NOT NULL,
  device jsonb NOT NULL,
  sandbox jsonb,
  extension jsonb,
  metadata jsonb NOT NULL,
  counts jsonb NOT NULL,
  video jsonb,
  screenshots jsonb NOT NULL DEFAULT '[]'::jsonb,
  ai jsonb,
  edit_token_hash text NOT NULL,
  schema_version text NOT NULL
);

CREATE INDEX IF NOT EXISTS recordings_created_at ON recordings (created_at);

CREATE TABLE IF NOT EXISTS events (
  recording_id text NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  t integer NOT NULL,
  type text NOT NULL,
  data jsonb NOT NULL,
  status integer,
  host text,
  level text,
  PRIMARY KEY (recording_id, seq)
);

CREATE INDEX IF NOT EXISTS events_recording_type_t ON events (recording_id, type, t);

CREATE TABLE IF NOT EXISTS assets (
  id text PRIMARY KEY,
  recording_id text NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  kind text NOT NULL,
  key text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS comments (
  id text PRIMARY KEY,
  recording_id text NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  t integer,
  author_name text NOT NULL,
  body text NOT NULL,
  parent_id text,
  created_at text NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  ip_hash text
);

CREATE INDEX IF NOT EXISTS comments_ip_created ON comments (ip_hash, created_at);

CREATE TABLE IF NOT EXISTS annotations (
  screenshot_id text PRIMARY KEY,
  recording_id text NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  shapes jsonb NOT NULL,
  updated_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS upload_batches (
  recording_id text NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  batch_seq integer NOT NULL,
  PRIMARY KEY (recording_id, batch_seq)
);
