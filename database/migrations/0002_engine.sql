-- One owner per deployment. Payloads encrypted separately with binding to id.
CREATE TABLE engine_jobs(
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 kind TEXT NOT NULL,
 priority INTEGER NOT NULL,
 due INTEGER NOT NULL,
 state TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 max_attempts INTEGER NOT NULL DEFAULT 4,
 lease INTEGER NOT NULL DEFAULT 0,
 error TEXT,
 created INTEGER NOT NULL,
 updated INTEGER NOT NULL
);
CREATE INDEX due_jobs ON engine_jobs(owner,state,due,priority);
CREATE INDEX old_jobs ON engine_jobs(state,updated);
