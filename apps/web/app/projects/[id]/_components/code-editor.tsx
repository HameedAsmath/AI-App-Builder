"use client";

import "./monaco-setup";

import { useEffect, useRef } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { useTheme } from "next-themes";

type Props = {
  path: string;
  value: string;
  language: string;
  followEnd: boolean; // keep scrolled to the bottom while the agent writes
};

/** Read-only Monaco viewer. Loaded with next/dynamic (ssr: false). */
export default function CodeEditor({ path, value, language, followEnd }: Props) {
  const { resolvedTheme } = useTheme();
  const editor = useRef<Parameters<OnMount>[0] | null>(null);

  useEffect(() => {
    const ed = editor.current;
    if (!followEnd || !ed) return;
    const line = ed.getModel()?.getLineCount() ?? 1;
    ed.revealLine(line);
  }, [value, followEnd]);

  return (
    <Editor
      path={path}
      value={value}
      language={language}
      theme={resolvedTheme === "dark" ? "vs-dark" : "light"}
      onMount={(ed) => {
        editor.current = ed;
      }}
      loading={<div className="p-4 text-xs text-muted-foreground">Loading editor…</div>}
      options={{
        readOnly: true,
        domReadOnly: true,
        minimap: { enabled: false },
        fontSize: 13,
        fontFamily: "var(--font-geist-mono), ui-monospace, monospace",
        lineNumbersMinChars: 3,
        scrollBeyondLastLine: false,
        renderLineHighlight: "none",
        wordWrap: "on",
        automaticLayout: true,
        padding: { top: 12 },
      }}
    />
  );
}
