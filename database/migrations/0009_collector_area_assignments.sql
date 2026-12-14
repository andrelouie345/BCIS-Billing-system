CREATE UNIQUE INDEX collector_assignments_user_area_uidx
  ON collector_assignments(user_id, collection_area_id);
