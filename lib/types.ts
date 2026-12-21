export type Video = {
  id: string;
  title: string;
  description: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  hasThumbnail: boolean;
  isCompressed: boolean;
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

export type VideoSource = {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
};

export type PublicUser = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
};
