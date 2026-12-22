-- Browser-only account selection. No permanent links between Google identities.
CREATE TABLE mailbox_access (
  digest TEXT NOT NULL REFERENCES member_sessions(digest) ON DELETE CASCADE,
  workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  PRIMARY KEY(digest,workspace)
);
CREATE INDEX mailbox_workspace ON mailbox_access(workspace);
