import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { PRACTICE_QUESTIONS } from "./practice-content";

const dataDir = process.env.CLIPNEST_DATA_DIR
  ? path.resolve(process.env.CLIPNEST_DATA_DIR)
  : path.join(process.cwd(), "data");

export const uploadsDir = path.join(dataDir, "uploads");
export const thumbnailsDir = path.join(dataDir, "thumbnails");
export const tempDir = path.join(dataDir, "tmp");
const databasePath = path.join(dataDir, "clipnest.db");

const PRACTICE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS interview_questions (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    prompt TEXT NOT NULL,
    why_it_matters TEXT NOT NULL,
    time_guide_seconds INTEGER NOT NULL DEFAULT 90,
    look_for_json TEXT NOT NULL DEFAULT '[]',
    avoid_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS interview_answers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL REFERENCES interview_questions(id),
    video_id TEXT NOT NULL UNIQUE REFERENCES videos(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'recorded',
    self_rating INTEGER,
    self_notes TEXT NOT NULL DEFAULT '',
    transcript TEXT,
    transcript_json TEXT,
    evaluation_json TEXT,
    overall_score INTEGER,
    model TEXT,
    error TEXT,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_interview_answers_user_created
    ON interview_answers (user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_interview_answers_user_question
    ON interview_answers (user_id, question_id, created_at DESC);
`;

function seedPracticeQuestions(database: Database.Database): void {
  const now = new Date().toISOString();
  const upsert = database.prepare(
    `INSERT INTO interview_questions
      (id, slug, title, category, difficulty, prompt, why_it_matters, time_guide_seconds,
       look_for_json, avoid_json, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET
       title = excluded.title,
       category = excluded.category,
       difficulty = excluded.difficulty,
       prompt = excluded.prompt,
       why_it_matters = excluded.why_it_matters,
       time_guide_seconds = excluded.time_guide_seconds,
       look_for_json = excluded.look_for_json,
       avoid_json = excluded.avoid_json,
       sort_order = excluded.sort_order`,
  );
  const seedAll = database.transaction(() => {
    for (const question of PRACTICE_QUESTIONS) {
      upsert.run(
        question.id,
        question.slug,
        question.title,
        question.category,
        question.difficulty,
        question.prompt,
        question.whyItMatters,
        question.timeGuideSeconds,
        JSON.stringify(question.lookFor),
        JSON.stringify(question.avoid),
        question.sortOrder,
        now,
      );
    }
  });
  seedAll();
}

function createDatabase(): Database.Database {
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(thumbnailsDir, { recursive: true });
  fs.mkdirSync(tempDir, { recursive: true });

  const database = new Database(databasePath);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");

  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT,
      google_sub TEXT UNIQUE,
      avatar_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user
      ON sessions (user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires
      ON sessions (expires_at);

    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      thumbnail_filename TEXT,
      is_compressed INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      storage_provider TEXT NOT NULL DEFAULT 'local',
      drive_file_id TEXT,
      drive_thumbnail_file_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      author TEXT NOT NULL DEFAULT 'You',
      body TEXT NOT NULL,
      timestamp_ms INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS drive_connections (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      google_sub TEXT NOT NULL UNIQUE,
      google_email TEXT,
      refresh_token_enc TEXT NOT NULL,
      access_token_enc TEXT,
      access_token_expires_at TEXT,
      folder_id TEXT,
      status TEXT NOT NULL DEFAULT 'connected',
      last_error TEXT,
      migration_status TEXT NOT NULL DEFAULT 'idle',
      migration_error TEXT,
      migration_started_at TEXT,
      migration_finished_at TEXT,
      connected_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comments_video_created
      ON comments (video_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_videos_created
      ON videos (created_at DESC);

    ${PRACTICE_SCHEMA_SQL}
  `);

  return database;
}

function hasColumn(database: Database.Database, table: string, column: string): boolean {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((entry) => entry.name === column);
}

function migrateDatabase(database: Database.Database): void {
  // Databases created before accounts existed keep their rows with a NULL user_id.
  // The first account registered on this server claims those legacy recordings.
  if (!hasColumn(database, "videos", "is_compressed")) {
    database.exec("ALTER TABLE videos ADD COLUMN is_compressed INTEGER NOT NULL DEFAULT 0");
  }
  if (!hasColumn(database, "videos", "user_id")) {
    database.exec("ALTER TABLE videos ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE");
  }
  if (!hasColumn(database, "comments", "user_id")) {
    database.exec("ALTER TABLE comments ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL");
  }
  // Recordings created before Google Drive storage existed stay on local disk until the
  // owning account connects Drive, which moves them over automatically.
  if (!hasColumn(database, "videos", "storage_provider")) {
    database.exec("ALTER TABLE videos ADD COLUMN storage_provider TEXT NOT NULL DEFAULT 'local'");
  }
  if (!hasColumn(database, "videos", "drive_file_id")) {
    database.exec("ALTER TABLE videos ADD COLUMN drive_file_id TEXT");
  }
  if (!hasColumn(database, "videos", "drive_thumbnail_file_id")) {
    database.exec("ALTER TABLE videos ADD COLUMN drive_thumbnail_file_id TEXT");
  }
  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_videos_user_created
      ON videos (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_videos_user_storage
      ON videos (user_id, storage_provider);
  `);
  // Practice tables were added after accounts and Drive storage; create them on existing
  // databases and keep the curated question bank in sync with the code.
  database.exec(PRACTICE_SCHEMA_SQL);
  seedPracticeQuestions(database);
}

const globalForDatabase = globalThis as typeof globalThis & {
  __clipnestDb?: Database.Database;
};

export const db: Database.Database = globalForDatabase.__clipnestDb ?? createDatabase();
// Run lightweight migrations on every module load, including dev hot reloads that reuse a
// cached database handle.
migrateDatabase(db);
globalForDatabase.__clipnestDb = db;
