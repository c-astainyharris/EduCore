CREATE INDEX IF NOT EXISTS audit_logs_action_time_idx
  ON audit_logs (school_id, action, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_time_idx
  ON audit_logs (school_id, actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_target_time_idx
  ON audit_logs (school_id, target_type, created_at DESC);
