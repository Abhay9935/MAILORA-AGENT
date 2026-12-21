-- Keep chronological order independent from the time of the last backfill.
CREATE TABLE google_cache (
 id TEXT PRIMARY KEY NOT NULL,
 fetched_at INTEGER NOT NULL
);
CREATE INDEX google_cache_age ON google_cache(fetched_at);
INSERT INTO google_cache(id,fetched_at) SELECT id,at FROM records WHERE bucket='messages';
CREATE TRIGGER google_cache_in AFTER INSERT ON records WHEN NEW.bucket='messages' BEGIN
 INSERT INTO google_cache(id,fetched_at) VALUES(NEW.id,NEW.at)
 ON CONFLICT(id) DO UPDATE SET fetched_at=excluded.fetched_at;
END;
CREATE TRIGGER google_cache_out AFTER DELETE ON records WHEN OLD.bucket='messages' BEGIN
 DELETE FROM google_cache WHERE id=OLD.id;
END;
