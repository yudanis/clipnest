import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const dataDir = process.env.CLIPNEST_DATA_DIR
  ? path.resolve(process.env.CLIPNEST_DATA_DIR)
  : path.join(process.cwd(), "data");

export const uploadsDir = path.join(dataDir, "uploads");
export const thumbnailsDir = path.join(dataDir, "thumbnails");
const databasePath = path.join(dataDir, "clipnest.db");

function createDatabase(): Database.Database {
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(thumbnailsDir, { recursive: true });

  const database = new Database(databasePath);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");

  database.exec(`
    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      thumbnail_filename TEXT,
      is_compressed INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
      author TEXT NOT NULL DEFAULT 'You',
      body TEXT NOT NULL,
      timestamp_ms INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comments_video_created
      ON comments (video_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_videos_created
      ON videos (created_at DESC);
  `);

  return database;
}

function migrateDatabase(database: Database.Database): void {
  const columns = database.prepare("PRAGMA table_info(videos)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "is_compressed")) {
    database.exec("ALTER TABLE videos ADD COLUMN is_compressed INTEGER NOT NULL DEFAULT 0");
  }
}

const globalForDatabase = globalThis as typeof globalThis & {
  __clipnestDb?: Database.Database;
};

export const db: Database.Database = globalForDatabase.__clipnestDb ?? createDatabase();
// Run lightweight migrations on every module load, including dev hot reloads that reuse a
// cached database handle.
migrateDatabase(db);
globalForDatabase.__clipnestDb = db;
