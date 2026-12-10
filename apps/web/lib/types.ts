// Shapes returned by the backend (/api/*)

export type Project = {
  id: string;
  name: string;
  preview_url: string | null;
  published_url: string | null;
  auth_enabled: boolean;
  has_database: boolean;
  has_changes: boolean;
  last_message: string | null;
  created_at: string;
  updated_at: string;
};

export type Todo = {
  content: string;
  status: "pending" | "in_progress" | "completed";
};

export type Msg = {
  role: "user" | "assistant";
  content: string;
  steps?: string[];
  error?: string;
  stopped?: boolean; // the user pressed Stop on this reply
};

export type PublishStatus = {
  publishing: boolean;
  progress: string | null;
  published_url: string | null;
  has_changes: boolean;
  last_error: string | null;
};

export type FileEntry = { path: string; size: number };

export type FileContent = {
  path: string;
  content?: string;
  language?: string;
  binary?: boolean;
};
