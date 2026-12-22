CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  address_hash TEXT NOT NULL UNIQUE,
  profile TEXT NOT NULL,
  subject_hash TEXT UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run INTEGER NOT NULL DEFAULT 0,
  generation INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE member_sessions (
  digest TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  generation INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX member_expiry ON member_sessions(expires);
CREATE INDEX member_workspace ON member_sessions(workspace);
CREATE TRIGGER test_group_limit BEFORE INSERT ON workspaces
WHEN (SELECT COUNT(*) FROM workspaces) >= 10
BEGIN
  SELECT RAISE(ABORT, 'Test group is full');
END;
