export type VideoStorageProvider = "local" | "drive";

export type Video = {
  id: string;
  title: string;
  description: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  hasThumbnail: boolean;
  isCompressed: boolean;
  storageProvider: VideoStorageProvider;
  views: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
};

export type Comment = {
  id: string;
  videoId: string;
  author: string;
  body: string;
  timestampMs: number | null;
  createdAt: string;
};

export type PublicUser = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
};

export type DriveSetupIssue = "google_oauth" | "token_key";

export type DriveMigrationState = "idle" | "running" | "completed" | "error";

export type DriveStatus = {
  configured: boolean;
  missingSetup: DriveSetupIssue[];
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  migration: {
    state: DriveMigrationState;
    error: string | null;
    total: number;
    driveVideos: number;
    localVideos: number;
    pendingThumbnails: number;
  };
};
