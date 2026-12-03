"use client";

import { useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import type { Msg, Todo } from "@/lib/types";

/** Callbacks for stream events that other parts of the page care about. */
export type ChatEvents = {
  onPreview?: (url: string) => void;
  onFileStart?: (index: number, tool: string) => void;
  onFileDelta?: (index: number, args: string) => void;
  onFileDone?: (tool: string, path: string) => void;
  onRunEnd?: () => void;
};

/** Chat history + sending a message and reading the agent's SSE stream. */
export function useChat(id: string, events: ChatEvents) {
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState<Todo[]>([]);

  // Keep the latest callbacks without re-subscribing anything
  const eventsRef = useRef(events);
  useEffect(() => {
    eventsRef.current = events;
  });

  useEffect(() => {
    api<Msg[]>(`/projects/${id}/messages`)
      .then(setMessages)
      .catch(() => setMessages([]));
  }, [id]);

  function updateLast(change: (last: Msg) => Msg) {
    setMessages((prev) => {
      if (!prev?.length) return prev;
      const copy = [...prev];
      copy[copy.length - 1] = change(copy[copy.length - 1]);
      return copy;
    });
  }

  function handle(data: Record<string, unknown>) {
    const ev = eventsRef.current;
    switch (data.type) {
      case "token":
        updateLast((m) => ({ ...m, content: m.content + String(data.text) }));
        break;
      case "status":
        setStatus(String(data.text ?? ""));
        break;
      case "preview":
        ev.onPreview?.(String(data.url));
        break;
      case "error":
        updateLast((m) => ({ ...m, error: String(data.message) }));
        break;
      case "step":
        updateLast((m) => ({ ...m, steps: [...(m.steps ?? []), String(data.text)] }));
        break;
      case "plan":
        setPlan((data.todos as Todo[]) ?? []);
        break;
      case "file_start":
        ev.onFileStart?.(Number(data.index), String(data.tool));
        break;
      case "file_delta":
        ev.onFileDelta?.(Number(data.index), String(data.args));
        break;
      case "file_done":
        ev.onFileDone?.(String(data.tool), String(data.path));
        break;
    }
  }

  async function send(text: string) {
    if (!text.trim() || busy) return;

    setBusy(true);
    setPlan([]);
    setStatus("");
    setMessages((prev) => [
      ...(prev ?? []),
      { role: "user", content: text },
      { role: "assistant", content: "" },
    ]);

    try {
      const res = await fetch(`/api/projects/${id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        const detail = typeof body.detail === "string" ? body.detail : "Request failed";
        updateLast((m) => ({ ...m, error: detail }));
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";
        for (const chunk of chunks) {
          if (!chunk.startsWith("data: ")) continue; // ": ping" heartbeats and blanks
          try {
            handle(JSON.parse(chunk.slice(6)));
          } catch {
            // ignore a malformed event rather than breaking the stream
          }
        }
      }
    } catch {
      updateLast((m) => ({ ...m, error: "Connection lost" }));
    } finally {
      setBusy(false);
      setStatus("");
      eventsRef.current.onRunEnd?.();
    }
  }

  return { messages, busy, status, plan, send };
}
