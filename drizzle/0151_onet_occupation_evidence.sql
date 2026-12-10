CREATE TABLE onet_occupation_evidence (
  occupation_code TEXT NOT NULL REFERENCES onet_occupations(code) ON DELETE CASCADE,
  domain TEXT NOT NULL CHECK (domain IN ('abilities','knowledge','essential-skills','education','work-activities','work-context','task-ratings')),
  element_id TEXT NOT NULL,
  element_name TEXT NOT NULL,
  scale_id TEXT NOT NULL,
  scale_name TEXT NOT NULL,
  category INTEGER NOT NULL DEFAULT -1,
  data_value REAL NOT NULL CHECK (data_value >= 0 AND data_value <= 100),
  sample_size INTEGER,
  standard_error REAL,
  lower_ci_bound REAL,
  upper_ci_bound REAL,
  recommend_suppress INTEGER NOT NULL DEFAULT 0 CHECK (recommend_suppress IN (0,1)),
  not_relevant INTEGER NOT NULL DEFAULT 0 CHECK (not_relevant IN (0,1)),
  date_updated TEXT,
  domain_source TEXT,
  PRIMARY KEY (occupation_code, domain, element_id, scale_id, category)
);
CREATE INDEX onet_occupation_evidence_domain_idx ON onet_occupation_evidence(domain, scale_id, category, occupation_code);
CREATE INDEX onet_occupation_evidence_element_idx ON onet_occupation_evidence(domain, element_id, scale_id, occupation_code);