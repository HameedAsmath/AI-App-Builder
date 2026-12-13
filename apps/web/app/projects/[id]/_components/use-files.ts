"use client";

import { useRef, useState } from "react";
import { completePath, partialArgs } from "./stream-args";

import { api } from "@/lib/api";
import type { FileContent, FileEntry } from "@/lib/types";

const APP_DIR = "/home/user/app/";

/** A file the agent is writing right now (from streamed tool arguments). */
export type LiveFile = { path: string; tool: string; text: string };

function relative(path: string) {
  return path.startsWith(APP_DIR) ? path.slice(APP_DIR.length) : path.replace(/^\/+/, "");
}

// Same rule as the backend: project notes, git internals and env files are never shown
function isPrivate(path: string) {
  const name = path.split("/").pop() ?? "";
  return path.startsWith(".loveable/") || path.startsWith(".git/") || name.startsWith(".env");
}

/** File tree, open tabs, cached contents, and the live view of what the agent is writing. */
export function useFiles(id: string, onLiveFile: (path: string) => void) {
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [treeError, setTreeError] = useState(false);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [contents, setContents] = useState<Record<string, FileContent>>({});
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [live, setLive] = useState<LiveFile | null>(null);
  const [fresh, setFresh] = useState<string[]>([]); // new files, highlighted for a moment

  // Streaming buffers per tool-call index; UI updates are batched per animation frame
  const buffers = useRef(new Map<number, { tool: string; args: string; path?: string }>());
  const pending = useRef<LiveFile | null>(null);
  const frame = useRef<number | null>(null);
  const known = useRef(new Set<string>());
  const livePath = useRef<string | null>(null);

  async function loadTree() {
    try {
      const list = await api<FileEntry[]>(`/projects/${id}/files`);
      known.current = new Set(list.map((f) => f.path));
      setFiles(list);
      setTreeError(false);
    } catch {
      setTreeError(true);
    }
  }

  async function fetchContent(path: string) {
    setLoadingPath(path);
    try {
      const file = await api<FileContent>(
        `/projects/${id}/files/content?path=${encodeURIComponent(path)}`,
      );
      setContents((c) => ({ ...c, [path]: file }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load this file";
      setContents((c) => ({ ...c, [path]: { path, content: `// ${message}`, language: "plaintext" } }));
    } finally {
      setLoadingPath((p) => (p === path ? null : p));
    }
  }

  function openFile(path: string) {
    setOpenTabs((tabs) => (tabs.includes(path) ? tabs : [...tabs, path]));
    setActive(path);
    if (!contents[path]) fetchContent(path);
  }

  function closeTab(path: string) {
    const next = openTabs.filter((t) => t !== path);
    setOpenTabs(next);
    if (active === path) setActive(next[next.length - 1] ?? null);
  }

  // --- Live writing (called from SSE events) ---

  function flush() {
    frame.current = null;
    const next = pending.current;
    if (!next) return;
    if (livePath.current !== next.path) {
      // A new file started streaming → open it and tell the page (may switch to the Code tab)
      livePath.current = next.path;
      setOpenTabs((tabs) => (tabs.includes(next.path) ? tabs : [...tabs, next.path]));
      setActive(next.path);
      onLiveFile(next.path);
      if (files === null) loadTree();
      if (next.tool === "edit_file" && !contents[next.path]) fetchContent(next.path);
    }
    setLive({ ...next });
  }

  function onFileStart(index: number, tool: string) {
    buffers.current.set(index, { tool, args: "" });
  }

  function onFileDelta(index: number, chunk: string) {
    const buf = buffers.current.get(index);
    if (!buf) return;
    buf.args += chunk;

    if (!buf.path) {
      const fullPath = completePath(buf.args); // wait for the whole path, never a half one
      if (!fullPath) return;
      buf.path = relative(fullPath);
    }
    if (isPrivate(buf.path)) return;

    const args = partialArgs(buf.args);
    pending.current = {
      path: buf.path,
      tool: buf.tool,
      text: buf.tool === "write_file" ? (args.content ?? "") : (args.new_string ?? ""),
    };
    if (frame.current === null) frame.current = requestAnimationFrame(flush);
  }

  function onFileDone(_tool: string, path: string) {
    buffers.current.clear();
    pending.current = null;
    livePath.current = null;
    setLive(null);
    if (!path || isPrivate(path)) return;

    const isNew = !known.current.has(path);
    known.current.add(path);
    if (isNew) {
      setFresh((f) => [...f, path]);
      setTimeout(() => setFresh((f) => f.filter((p) => p !== path)), 2500);
    }
    // Real content from the sandbox
    setContents((c) => {
      const copy = { ...c };
      delete copy[path];
      return copy;
    });
    fetchContent(path);
    loadTree();
  }

  /** After a reply: drop stale cache, refetch the open file and the tree. */
  function onRunEnd() {
    buffers.current.clear();
    pending.current = null;
    livePath.current = null;
    setLive(null);
    setContents({});
    if (active) fetchContent(active);
    if (files !== null) loadTree();
  }

  return {
    files,
    treeError,
    openTabs,
    active,
    contents,
    loadingPath,
    live,
    fresh,
    loadTree,
    openFile,
    closeTab,
    setActive,
    onFileStart,
    onFileDelta,
    onFileDone,
    onRunEnd,
  };
}
