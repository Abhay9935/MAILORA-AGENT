-- Separate so older Workers can keep inserting six-column usage_daily rows
-- during rollout. Only the current and previous UTC days are needed.
CREATE TABLE check_usage (
  day TEXT PRIMARY KEY,
  requests INTEGER NOT NULL,
  reads INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  checks TEXT NOT NULL,
  trimmed INTEGER NOT NULL
);

-- Keep the preceding day for checks straddling midnight.
CREATE TRIGGER expire_check_usage AFTER INSERT ON check_usage
BEGIN
  DELETE FROM check_usage WHERE day < date(NEW.day, '-1 day');
END;
