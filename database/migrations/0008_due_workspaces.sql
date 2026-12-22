CREATE INDEX IF NOT EXISTS due_workspaces ON workspaces(last_run,id)
WHERE enabled=1 AND subject_hash IS NOT NULL;
