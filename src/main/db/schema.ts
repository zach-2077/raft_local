import type { DatabaseSync } from "node:sqlite";

export const SCHEMA_VERSION = 7;

export function applyMigrations(db: DatabaseSync): void {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
  `);

  const row = db.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
  let currentVersion = row?.user_version ?? 0;

  if (currentVersion === 0) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          handle TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          avatar_seed TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          runtime_id TEXT NOT NULL,
          model_id TEXT,
          effort TEXT,
          service_tier TEXT,
          session_isolation TEXT NOT NULL DEFAULT 'channel' CHECK (session_isolation IN ('none', 'channel', 'thread')),
          cwd TEXT NOT NULL,
          system_prompt TEXT NOT NULL DEFAULT '',
          native_session_id TEXT,
          status TEXT NOT NULL DEFAULT 'idle',
          status_detail TEXT,
          archived_at INTEGER,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS channels (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL CHECK (kind IN ('channel', 'dm')),
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          dm_agent_id TEXT,
          announcement_artifact_id TEXT,
          consecutive_agent_turns INTEGER NOT NULL DEFAULT 0,
          archived_at INTEGER,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS channel_members (
          channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
          actor_id TEXT NOT NULL,
          last_seen_seq INTEGER NOT NULL DEFAULT 0,
          muted INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (channel_id, actor_id)
        );

        CREATE TABLE IF NOT EXISTS attachments (
          id TEXT PRIMARY KEY,
          file_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          file_path TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
          thread_root_id TEXT,
          task_id TEXT,
          author_id TEXT NOT NULL,
          body_md TEXT NOT NULL,
          mentions_json TEXT NOT NULL DEFAULT '[]',
          attachments_json TEXT NOT NULL DEFAULT '[]',
          action_card_json TEXT,
          edited_at INTEGER,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_messages_channel_seq ON messages(channel_id, seq);
        CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_root_id, seq);
        CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id, seq);

        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
          message_id UNINDEXED,
          channel_id UNINDEXED,
          body_md,
          tokenize = 'unicode61'
        );

        CREATE TRIGGER IF NOT EXISTS trg_messages_ai AFTER INSERT ON messages BEGIN
          INSERT INTO messages_fts(rowid, message_id, channel_id, body_md)
          VALUES (new.seq, new.id, new.channel_id, new.body_md);
        END;

        CREATE TRIGGER IF NOT EXISTS trg_messages_au AFTER UPDATE OF body_md ON messages BEGIN
          DELETE FROM messages_fts WHERE rowid = old.seq;
          INSERT INTO messages_fts(rowid, message_id, channel_id, body_md)
          VALUES (new.seq, new.id, new.channel_id, new.body_md);
        END;

        CREATE TRIGGER IF NOT EXISTS trg_messages_ad AFTER DELETE ON messages BEGIN
          DELETE FROM messages_fts WHERE rowid = old.seq;
        END;

        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
          number INTEGER NOT NULL,
          source_message_id TEXT,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'todo',
          creator_id TEXT NOT NULL,
          assignee_id TEXT,
          assignees_json TEXT NOT NULL DEFAULT '[]',
          updated_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          UNIQUE (channel_id, number)
        );

        CREATE INDEX IF NOT EXISTS idx_tasks_source_msg ON tasks(source_message_id);

        CREATE TABLE IF NOT EXISTS artifacts (
          id TEXT PRIMARY KEY,
          channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('markdown', 'html')),
          current_version INTEGER NOT NULL DEFAULT 1,
          created_by TEXT NOT NULL,
          settled INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS artifact_versions (
          artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
          version INTEGER NOT NULL,
          file_path TEXT NOT NULL,
          content_text TEXT NOT NULL,
          note TEXT,
          author_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (artifact_id, version)
        );

        CREATE TABLE IF NOT EXISTS artifact_comments (
          id TEXT PRIMARY KEY,
          artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
          version INTEGER NOT NULL,
          author_id TEXT NOT NULL,
          body_md TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_sessions (
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          scope_key TEXT NOT NULL,
          channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
          thread_root_id TEXT,
          task_id TEXT,
          native_session_id TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (agent_id, scope_key)
        );

        CREATE INDEX IF NOT EXISTS idx_agent_sessions_channel ON agent_sessions(channel_id);

        PRAGMA user_version = ${SCHEMA_VERSION};
      `);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return;
  }

  if (currentVersion === 1) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        ALTER TABLE agents ADD COLUMN effort TEXT;
        ALTER TABLE agents ADD COLUMN service_tier TEXT;
        PRAGMA user_version = 2;
      `);
      db.exec("COMMIT");
      currentVersion = 2;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  if (currentVersion === 2) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS attachments (
          id TEXT PRIMARY KEY,
          file_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          file_path TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        ALTER TABLE messages ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE messages ADD COLUMN edited_at INTEGER;
        PRAGMA user_version = 3;
      `);
      db.exec("COMMIT");
      currentVersion = 3;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  if (currentVersion === 3) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS agent_channel_sessions (
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
          native_session_id TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (agent_id, channel_id)
        );
        PRAGMA user_version = 4;
      `);
      db.exec("COMMIT");
      currentVersion = 4;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  if (currentVersion === 4) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        ALTER TABLE agents ADD COLUMN session_isolation TEXT NOT NULL DEFAULT 'channel';

        CREATE TABLE IF NOT EXISTS agent_sessions (
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          scope_key TEXT NOT NULL,
          channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
          thread_root_id TEXT,
          task_id TEXT,
          native_session_id TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (agent_id, scope_key)
        );

        CREATE INDEX IF NOT EXISTS idx_agent_sessions_channel ON agent_sessions(channel_id);

        INSERT OR REPLACE INTO agent_sessions (
          agent_id, scope_key, channel_id, thread_root_id, task_id, native_session_id, updated_at
        )
        SELECT
          agent_id,
          'channel:' || channel_id,
          channel_id,
          NULL,
          NULL,
          native_session_id,
          updated_at
        FROM agent_channel_sessions;

        DROP TABLE IF EXISTS agent_channel_sessions;

        PRAGMA user_version = 5;
      `);
      db.exec("COMMIT");
      currentVersion = 5;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  if (currentVersion === 5) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        ALTER TABLE tasks ADD COLUMN assignees_json TEXT NOT NULL DEFAULT '[]';
        UPDATE tasks
        SET assignees_json = json_array(assignee_id)
        WHERE assignee_id IS NOT NULL AND trim(assignee_id) != '';
        PRAGMA user_version = 6;
      `);
      db.exec("COMMIT");
      currentVersion = 6;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  if (currentVersion === 6) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const orphanTasks = db
        .prepare(
          `SELECT id, channel_id, title, description, creator_id, created_at
           FROM tasks
           WHERE source_message_id IS NULL
              OR NOT EXISTS (SELECT 1 FROM messages m WHERE m.id = tasks.source_message_id)`,
        )
        .all() as Array<{
        id: string;
        channel_id: string;
        title: string;
        description: string;
        creator_id: string;
        created_at: number;
      }>;

      const insertRootMsg = db.prepare(
        `INSERT INTO messages (
          id, channel_id, thread_root_id, task_id, author_id,
          body_md, mentions_json, attachments_json, action_card_json, created_at
        ) VALUES (?, ?, NULL, NULL, ?, ?, '[]', '[]', NULL, ?)`,
      );
      const setTaskSourceMsg = db.prepare(
        "UPDATE tasks SET source_message_id = ? WHERE id = ?",
      );

      for (const t of orphanTasks) {
        const rootMsgId = `msg_task_${t.id.replace(/^tsk_/, "")}`;
        const desc = (t.description ?? "").trim();
        const bodyMd = desc ? `**${t.title}**\n\n${desc}` : `**${t.title}**`;
        insertRootMsg.run(rootMsgId, t.channel_id, t.creator_id, bodyMd, t.created_at);
        setTaskSourceMsg.run(rootMsgId, t.id);
      }

      db.exec(`
        UPDATE messages
        SET
          thread_root_id = (SELECT t.source_message_id FROM tasks t WHERE t.id = messages.task_id),
          task_id = NULL
        WHERE task_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM tasks t
            WHERE t.id = messages.task_id AND t.source_message_id IS NOT NULL
          );

        DELETE FROM messages WHERE task_id IS NOT NULL;
      `);

      const legacyTaskSessions = db
        .prepare(
          `SELECT s.agent_id, s.scope_key, s.channel_id, s.task_id, s.native_session_id, s.updated_at, t.source_message_id
           FROM agent_sessions s
           LEFT JOIN tasks t ON t.id = s.task_id
           WHERE s.task_id IS NOT NULL OR s.scope_key LIKE 'task:%'`,
        )
        .all() as Array<{
        agent_id: string;
        scope_key: string;
        channel_id: string | null;
        task_id: string | null;
        native_session_id: string;
        updated_at: number;
        source_message_id: string | null;
      }>;

      const deleteLegacySession = db.prepare(
        "DELETE FROM agent_sessions WHERE agent_id = ? AND scope_key = ?",
      );
      const migrateToThreadSession = db.prepare(
        `INSERT OR IGNORE INTO agent_sessions (
          agent_id, scope_key, channel_id, thread_root_id, task_id, native_session_id, updated_at
        ) VALUES (?, ?, ?, ?, NULL, ?, ?)`,
      );

      for (const s of legacyTaskSessions) {
        deleteLegacySession.run(s.agent_id, s.scope_key);
        if (s.channel_id && s.source_message_id) {
          migrateToThreadSession.run(
            s.agent_id,
            `thread:${s.channel_id}:${s.source_message_id}`,
            s.channel_id,
            s.source_message_id,
            s.native_session_id,
            s.updated_at,
          );
        }
      }

      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}
