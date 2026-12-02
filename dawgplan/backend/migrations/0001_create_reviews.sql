CREATE TABLE professors (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  department TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  review_version INTEGER NOT NULL DEFAULT 0 CHECK (review_version >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX professors_normalized_name_idx ON professors (normalized_name, active);

CREATE TABLE reviews (
  id TEXT PRIMARY KEY NOT NULL,
  professor_id TEXT NOT NULL REFERENCES professors(id),
  teaching_rating INTEGER NOT NULL CHECK (teaching_rating BETWEEN 1 AND 5),
  grading_rating INTEGER NOT NULL CHECK (grading_rating BETWEEN 1 AND 5),
  difficulty_rating INTEGER NOT NULL CHECK (difficulty_rating BETWEEN 1 AND 5),
  hours_per_week INTEGER NOT NULL CHECK (hours_per_week BETWEEN 0 AND 20),
  comment TEXT NOT NULL DEFAULT '' CHECK (length(comment) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'published', 'hidden', 'rejected')),
  flagged INTEGER NOT NULL DEFAULT 0 CHECK (flagged IN (0, 1)),
  moderation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (moderation_status IN ('pending', 'approved', 'hidden', 'rejected')),
  content_screening_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (content_screening_status IN ('not_required', 'passed')),
  moderation_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  moderated_at TEXT
);

CREATE INDEX reviews_public_idx
  ON reviews (professor_id, status, flagged, created_at DESC);
CREATE INDEX reviews_moderation_idx ON reviews (status, flagged, created_at);

CREATE TABLE review_reports (
  id TEXT PRIMARY KEY NOT NULL,
  review_id TEXT NOT NULL REFERENCES reviews(id),
  reason TEXT NOT NULL
    CHECK (reason IN ('abusive', 'hateful', 'personal_information', 'misleading', 'other')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'resolved', 'rejected')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT
);

CREATE INDEX review_reports_queue_idx ON review_reports (status, created_at);
CREATE INDEX review_reports_review_idx ON review_reports (review_id, status);
