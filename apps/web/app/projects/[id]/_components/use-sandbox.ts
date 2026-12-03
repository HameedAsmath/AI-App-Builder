"use client";

import { useEffect, useState } from "react";

import { api } from "@/lib/api";

/** Wakes the project's sandbox on open and restores it if it expires. */
export function useSandbox(id: string, busy: boolean) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [waking, setWaking] = useState(true);

  // Wake the sandbox when the project opens
  useEffect(() => {
    api<{ preview_url: string }>(`/projects/${id}/sandbox`, { method: "POST" })
      .then((r) => setPreviewUrl(r.preview_url))
      .catch(() => {})
      .finally(() => setWaking(false));
  }, [id]);

  // Detect an expired sandbox: check every 60s and when the tab becomes visible again
  useEffect(() => {
    if (busy || waking) return; // a chat or wake is already handling the sandbox

    async function check() {
      if (document.hidden) return;
      const r = await api<{ alive: boolean }>(`/projects/${id}/sandbox`).catch(() => null);
      if (!r || r.alive) return;

      // Dead → hide the iframe, show "Loading sandbox…", restore from R2
      setWaking(true);
      api<{ preview_url: string }>(`/projects/${id}/sandbox`, { method: "POST" })
        .then((w) => setPreviewUrl(w.preview_url))
        .catch(() => {})
        .finally(() => setWaking(false));
    }

    const timer = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [id, busy, waking]);

  return { previewUrl, setPreviewUrl, waking };
}
