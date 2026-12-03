"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import type { PublishStatus } from "@/lib/types";

/** Publish state from the backend; polls every 2s while a publish is running. */
export function usePublish(id: string) {
  const [status, setStatus] = useState<PublishStatus | null>(null);
  const [justPublished, setJustPublished] = useState(false);
  const wasPublishing = useRef(false);

  function apply(next: PublishStatus) {
    // Publishing just finished → success celebration or error toast
    if (wasPublishing.current && !next.publishing) {
      if (next.last_error) {
        toast.error("Publish failed", {
          description: next.last_error,
          action: { label: "Try again", onClick: () => start() },
        });
      } else if (next.published_url) {
        setJustPublished(true);
      }
    }
    wasPublishing.current = next.publishing;
    setStatus(next);
  }

  async function refresh() {
    try {
      apply(await api<PublishStatus>(`/projects/${id}/publish`));
    } catch {
      // keep the last known state
    }
  }

  async function start() {
    try {
      await api(`/projects/${id}/publish`, { method: "POST" });
      wasPublishing.current = true;
      setStatus((s) => ({
        publishing: true,
        progress: "Starting…",
        published_url: s?.published_url ?? null,
        has_changes: s?.has_changes ?? true,
        last_error: null,
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not start publishing";
      if (message.toLowerCase().includes("busy")) {
        toast.warning("Wait for the current reply to finish");
      } else {
        toast.error(message);
      }
    }
  }

  // Initial state
  useEffect(() => {
    api<PublishStatus>(`/projects/${id}/publish`)
      .then((s) => {
        wasPublishing.current = s.publishing;
        setStatus(s);
      })
      .catch(() => {});
  }, [id]);

  // Poll while publishing
  const publishing = status?.publishing ?? false;
  useEffect(() => {
    if (!publishing) return;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh only reads stable refs/setters
  }, [publishing, id]);

  return { status, start, refresh, justPublished, setJustPublished };
}
