CREATE TABLE IF NOT EXISTS api_tokens (id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, tokenHash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, lastUsedAt TEXT);
CREATE INDEX IF NOT EXISTS api_tokens_user ON api_tokens(userId);
CREATE TABLE IF NOT EXISTS agent_activity (id INTEGER PRIMARY KEY AUTOINCREMENT, userId TEXT NOT NULL REFERENCES users(id), at TEXT NOT NULL, actor TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', message TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS activity_user_time ON agent_activity(userId, at);
CREATE TABLE IF NOT EXISTS command_center (userId TEXT PRIMARY KEY REFERENCES users(id), data TEXT NOT NULL, updatedAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agent_commands (id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','done','failed','cancelled')), result TEXT NOT NULL DEFAULT '', agent TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS commands_user_time ON agent_commands(userId, createdAt);
