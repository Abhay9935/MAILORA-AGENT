CREATE TABLE records (
 bucket TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, at INTEGER NOT NULL,
 PRIMARY KEY(bucket,id)
);
CREATE INDEX latest ON records(bucket,at DESC);
CREATE TABLE attempts(source TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX expiry ON attempts(expires);
