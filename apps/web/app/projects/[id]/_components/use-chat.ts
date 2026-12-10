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
  onReset?: () => void;
};

/** "live" = reading events, "reconnecting" = connection dropped, retrying, "resumed" = re-attached after a refresh */
export type Connection = "idle" | "live" | "reconnecting" | "resumed";

const MAX_RETRIES = 6;

/**
 * Chat history + runs. Sending a message starts a run on the server; the page only *follows*
 * its event stream, so a refresh, closed tab or network drop never loses the reply.
 */
export function useChat(id: string, events: ChatEvents) {
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState<Todo[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [connection, setConnection] = useState<Connection>("idle");

  // Keep the latest callbacks without re-subscribing anything
  const eventsRef = useRef(events);
  useEffect(() => {
    eventsRef.current = events;
  });
  const abortRef = useRef<AbortController | null>(null); // the stream being read right now

  // Load history, then re-attach to a run that is still going (refresh, new tab, came back later)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const history = await api<Msg[]>(`/projects/${id}/messages`).catch(
        () => [] as Msg[],
      );
      if (cancelled) return;
      setMessages(history);

      const active = await api<{ run_id: string | null }>(
        `/projects/${id}/runs/active`,
      ).catch(() => null);
      if (cancelled || !active?.run_id) return;
      // The reply is saved only when the run ends → rebuild it by replaying its events from the start
      setMessages([...history, { role: "assistant", content: "" }]);
      follow(active.run_id, true);
    })();
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per project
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
        // "Stopped" is the user's own choice, not a failure → shown as a calm note
        if (data.message === "Stopped")
          updateLast((m) => ({ ...m, stopped: true }));
        else updateLast((m) => ({ ...m, error: String(data.message) }));
        break;
      case "step":
        updateLast((m) => ({
          ...m,
          steps: [...(m.steps ?? []), String(data.text)],
        }));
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
      case "reset": // the server restarted this run from the top → drop the half-written reply
        updateLast((m) => ({
          ...m,
          content: "",
          steps: [],
          error: undefined,
          stopped: undefined,
        }));
        setPlan([]);
        ev.onReset?.();
        break;
    }
  }

  /** Read a run's events until "done". After a dropped connection, resume after the last event seen. */
  async function follow(run: string, resumed = false) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunId(run);
    setBusy(true);
    setStopping(false);
    setConnection(resumed ? "resumed" : "live");
    if (resumed)
      setTimeout(
        () => setConnection((c) => (c === "resumed" ? "live" : c)),
        4000,
      );

    let lastId = ""; // Redis stream id of the last event handled → sent as Last-Event-ID
    let failures = 0;
    try {
      while (true) {
        try {
          const res = await fetch(`/api/runs/${run}/events`, {
            headers: lastId ? { "Last-Event-ID": lastId } : {},
            signal: controller.signal,
          });
          if (res.status >= 400 && res.status < 500) {
            updateLast((m) => ({ ...m, error: "Could not load this reply" }));
            return; // 401 / 404: retrying won't help
          }
          if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break; // closed without "done" → reconnect below
            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split("\n\n");
            buffer = chunks.pop() ?? "";
            for (const chunk of chunks) {
              // An event is "id: …\ndata: {…}"; ": ping" heartbeats have neither
              let data = "";
              for (const line of chunk.split("\n")) {
                if (line.startsWith("id: ")) lastId = line.slice(4);
                else if (line.startsWith("data: ")) data = line.slice(6);
              }
              if (failures > 0) {
                failures = 0;
                setConnection("live"); // back online
              }
              if (!data) continue;
              let event: Record<string, unknown>;
              try {
                event = JSON.parse(data);
              } catch {
                continue; // skip a malformed event rather than breaking the stream
              }
              if (event.type === "done") return;
              handle(event);
            }
          }
        } catch {
          if (controller.signal.aborted) return; // page closed or a newer stream took over
        }

        // Connection dropped: back off a little, then resume from lastId (no duplicates)
        if (++failures > MAX_RETRIES) {
          updateLast((m) => ({
            ...m,
            error: "Connection lost. Refresh to see the reply.",
          }));
          return;
        }
        setConnection("reconnecting");
        await new Promise((r) =>
          setTimeout(r, Math.min(1000 * failures, 5000)),
        );
        if (controller.signal.aborted) return;
      }
    } finally {
      if (!controller.signal.aborted) {
        abortRef.current = null;
        setBusy(false);
        setStatus("");
        setRunId(null);
        setStopping(false);
        setConnection("idle");
        eventsRef.current.onRunEnd?.();
      }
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
      const { run_id } = await api<{ run_id: string }>(`/projects/${id}/chat`, {
        method: "POST",
        body: JSON.stringify({ message: text }),
      });
      await follow(run_id);
    } catch (err) {
      // e.g. 409 "Busy…" or the server is down
      updateLast((m) => ({
        ...m,
        error: err instanceof Error ? err.message : "Request failed",
      }));
      setBusy(false);
    }
  }

  /** Ask the server to stop. The run still saves the work done so far, then sends "done". */
  async function stop() {
    if (!runId || stopping) return;
    setStopping(true);
    setStatus("Stopping…");
    try {
      await api(`/runs/${runId}/cancel`, { method: "POST" });
    } catch {
      setStopping(false); // let the user try again
    }
  }

  return {
    messages,
    busy,
    status,
    plan,
    connection,
    stopping,
    send,
    stop,
    canStop: runId !== null,
  };
}
