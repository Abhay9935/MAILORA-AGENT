-- Review only. Primary D1 after approval. Never include in Turso bootstrap.
CREATE TABLE IF NOT EXISTS secondary_owners (
 subject_key TEXT PRIMARY KEY, address_key TEXT UNIQUE NOT NULL,
 subject_hash TEXT UNIQUE NOT NULL,address_hash TEXT UNIQUE NOT NULL,
 owner TEXT NOT NULL CHECK(owner IN ('primary','secondary'))
);
CREATE TABLE IF NOT EXISTS secondary_tickets (
 code_hash TEXT PRIMARY KEY, subject_key TEXT NOT NULL, address_key TEXT NOT NULL,
 audience TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS secondary_expiry ON secondary_tickets(expires);
CREATE TRIGGER IF NOT EXISTS protect_secondary_0 BEFORE INSERT ON workspaces
 WHEN EXISTS(SELECT 1 FROM secondary_owners WHERE owner='secondary' AND (subject_hash=NEW.subject_hash OR address_hash=NEW.address_hash))
 BEGIN SELECT RAISE(ABORT,'Workspace ownership conflict'); END;
CREATE TRIGGER IF NOT EXISTS protect_secondary_1 BEFORE UPDATE OF subject_hash,address_hash ON workspaces
 WHEN EXISTS(SELECT 1 FROM secondary_owners WHERE owner='secondary' AND (subject_hash=NEW.subject_hash OR address_hash=NEW.address_hash))
 BEGIN SELECT RAISE(ABORT,'Workspace ownership conflict'); END;
