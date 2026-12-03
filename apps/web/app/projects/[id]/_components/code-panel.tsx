"use client";

import dynamic from "next/dynamic";
import { FileCodeIcon, RotateCwIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { FileTree } from "./file-tree";
import type { useFiles } from "./use-files";

// Monaco touches `window` → client only
const CodeEditor = dynamic(() => import("./code-editor"), {
  ssr: false,
  loading: () => <div className="p-4 text-xs text-muted-foreground">Loading editor…</div>,
});

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript",
  json: "json", css: "css", md: "markdown", html: "html", sql: "sql",
};

function languageOf(path: string) {
  return LANGUAGE_BY_EXT[path.split(".").pop()?.toLowerCase() ?? ""] ?? "plaintext";
}

export function CodePanel({ files }: { files: ReturnType<typeof useFiles> }) {
  const { active, live, contents, openTabs } = files;
  const isLiveWrite = !!live && live.path === active && live.tool === "write_file";
  const isLiveEdit = !!live && live.path === active && live.tool === "edit_file";
  const file = active ? contents[active] : undefined;

  // While writing: the streamed text with a caret; otherwise the real file
  const value = isLiveWrite ? `${live.text}▍` : (file?.content ?? "");
  const loading = !!active && !isLiveWrite && !file;

  return (
    <div className="flex h-full min-h-0">
      {/* Tree */}
      <aside className="flex w-56 shrink-0 flex-col border-r">
        <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
          <span className="text-xs font-medium text-muted-foreground">Files</span>
          <Button variant="ghost" size="icon-xs" aria-label="Refresh files" onClick={files.loadTree}>
            <RotateCwIcon />
          </Button>
        </div>
        <nav aria-label="Project files" className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {files.files === null ? (
            files.treeError ? (
              <p className="p-2 text-xs text-muted-foreground">Could not load files.</p>
            ) : (
              <div className="space-y-1.5 p-1">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-4" style={{ width: `${55 + ((i * 17) % 40)}%` }} />
                ))}
              </div>
            )
          ) : (
            <FileTree
              files={files.files}
              active={active}
              livePath={live?.path ?? null}
              fresh={files.fresh}
              onOpen={files.openFile}
            />
          )}
        </nav>
      </aside>

      {/* Editor */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div role="tablist" aria-label="Open files" className="flex h-10 shrink-0 items-end gap-px overflow-x-auto border-b bg-muted/30 px-1">
          {openTabs.map((path) => {
            const selected = path === active;
            const writing = live?.path === path;
            return (
              <div
                key={path}
                className={`group flex h-9 shrink-0 items-center gap-1.5 rounded-t-md border-x border-t px-2.5 text-xs ${
                  selected ? "border-border bg-background text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => files.setActive(path)}
                  className="max-w-48 truncate focus-visible:underline focus-visible:outline-none"
                  title={path}
                >
                  {path.split("/").pop()}
                </button>
                {writing && (
                  <span className="flex items-center gap-1 rounded-full bg-violet-500/10 px-1.5 py-px text-[10px] font-medium text-violet-600 dark:text-violet-300">
                    <span className="size-1 animate-pulse rounded-full bg-violet-500" />
                    {live.tool === "write_file" ? "Writing…" : "Editing…"}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`Close ${path}`}
                  onClick={() => files.closeTab(path)}
                  className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100 focus-visible:outline-none"
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="relative min-h-0 flex-1">
          {!active ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <FileCodeIcon className="size-8 opacity-40" />
              Pick a file to view its code
            </div>
          ) : loading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="h-3.5" style={{ width: `${30 + ((i * 23) % 60)}%` }} />
              ))}
            </div>
          ) : file?.binary ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Binary file — no preview
            </div>
          ) : (
            <>
              {isLiveEdit && (
                <div className="absolute top-2 right-4 z-10 rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] font-medium text-violet-600 backdrop-blur dark:text-violet-300">
                  Agent is editing this file…
                </div>
              )}
              <CodeEditor
                path={active}
                value={value}
                language={file?.language ?? languageOf(active)}
                followEnd={isLiveWrite}
              />
            </>
          )}
        </div>
      </section>
    </div>
  );
}
