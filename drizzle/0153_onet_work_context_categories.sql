CREATE TABLE onet_work_context_categories (
  element_id TEXT NOT NULL,
  scale_id TEXT NOT NULL,
  category INTEGER NOT NULL,
  category_description TEXT NOT NULL,
  PRIMARY KEY (element_id, scale_id, category)
);
