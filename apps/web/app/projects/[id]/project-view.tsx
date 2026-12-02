"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

type Project = {
  id: string;
  name: string;
  preview_url: string | null;
  published_url: string | null;
  auth_enabled: boolean;
};
type Todo = {
  content: string;
  status: "pending" | "in_progress" | "completed";
};
type Msg = { role: "user" | "assistant"; content: string; steps?: string[] };

export function ProjectView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [waking, setWaking] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [supabaseConnected, setSupabaseConnected] = useState<boolean | null>(
    null,
  );
  const [plan, setPlan] = useState<Todo[]>([]);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Load project + chat history
  useEffect(() => {
    api<{ connected: boolean }>("/supabase/status")
      .then((r) => setSupabaseConnected(r.connected))
      .catch(() => {});
    api<Project>(`/projects/${id}`)
      .then((p) => {
        setProject(p);
      })
      .catch(() => router.push("/projects"));
    api<Msg[]>(`/projects/${id}/messages`)
      .then(setMessages)
      .catch(() => {});
  }, [id, router]);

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
      const r = await api<{ alive: boolean }>(`/projects/${id}/sandbox`).catch(
        () => null,
      );
      if (!r || r.alive) return;

      // Dead → hide the iframe, show "Loading sandbox…", restore from R2
      setWaking(true);
      api<{ preview_url: string }>(`/projects/${id}/sandbox`, {
        method: "POST",
      })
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

  function appendToLast(text: string) {
    setMessages((prev) => {
      const copy = [...prev];
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { ...last, content: last.content + text };
      return copy;
    });
  }

  // Add a step line ("Editing app/page.tsx") to the last assistant message
  function addStep(text: string) {
    setMessages((prev) => {
      const copy = [...prev];
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { ...last, steps: [...(last.steps ?? []), text] };
      return copy;
    });
  }

  function reloadPreview() {
    if (iframeRef.current && previewUrl) iframeRef.current.src = previewUrl;
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;

    setInput("");
    setBusy(true);
    setPlan([]);
    setMessages((prev) => [
      ...prev,
      { role: "user", content: text },
      { role: "assistant", content: "" },
    ]);

    const res = await fetch(`/api/projects/${id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text }),
    });
    if (!res.ok || !res.body) {
      appendToLast("⚠️ Request failed");
      setBusy(false);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      for (const event of events) {
        if (!event.startsWith("data: ")) continue;
        const data = JSON.parse(event.slice(6));
        if (data.type === "token") appendToLast(data.text);
        if (data.type === "status") setStatus(data.text);
        if (data.type === "preview") setPreviewUrl(data.url);
        if (data.type === "error") appendToLast(`\n\n⚠️ ${data.message}`);
        if (data.type === "step") addStep(data.text);
        if (data.type === "plan") setPlan(data.todos);
      }
    }
    setBusy(false);
    reloadPreview();
    // The agent may have changed the project (e.g. turned on login) → refresh it
    api<Project>(`/projects/${id}`)
      .then(setProject)
      .catch(() => {});
  }

  return (
    <main className="flex h-screen flex-col">
      {/* Top bar */}
      <header className="flex items-center justify-between border-b px-4 py-2">
        <div className="flex items-center gap-3">
          <Link
            href="/projects"
            className="text-sm text-muted-foreground hover:underline"
          >
            ← Projects
          </Link>
          <span className="font-semibold">{project?.name}</span>
        </div>

        {supabaseConnected === false && (
          <a
            href={`/api/supabase/connect?next=/projects/${id}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Connect Supabase
          </a>
        )}
        {supabaseConnected && (
          <span className="flex items-center gap-2 text-sm text-emerald-600">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Supabase connected
            {/* Same OAuth flow again → new token (e.g. after adding scopes) */}
            <a
              href={`/api/supabase/connect?next=/projects/${id}`}
              className="text-xs text-muted-foreground underline hover:text-foreground"
            >
              Reconnect
            </a>
          </span>
        )}
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Chat */}
        <section className="flex w-[420px] flex-col border-r p-4">
          <div className="flex-1 space-y-3 overflow-y-auto">
            {messages.length === 0 && (
              <p className="text-muted-foreground">
                Describe the app you want to build.
              </p>
            )}
            {messages.map((m, i) => {
              const isLive = busy && i === messages.length - 1;
              return (
                <div
                  key={i}
                  className={`whitespace-pre-wrap rounded-lg p-3 text-sm ${m.role === "user" ? "ml-8 bg-muted" : "mr-8 border"}`}
                >
                  {m.steps && m.steps.length > 0 && (
                    <ul className="mb-2 space-y-1 text-xs text-muted-foreground">
                      {m.steps.map((s, j) => (
                        <li key={j}>
                          {isLive && j === m.steps!.length - 1 ? "⏳" : "✓"} {s}
                        </li>
                      ))}
                    </ul>
                  )}
                  {m.content || (m.steps?.length ? "" : "…")}
                </div>
              );
            })}
          </div>

          {busy && plan.length > 0 && (
            <ul className="mt-2 space-y-1 border-t pt-2 text-xs">
              {plan.map((t, i) => (
                <li
                  key={i}
                  className={
                    t.status === "completed"
                      ? "text-muted-foreground line-through"
                      : ""
                  }
                >
                  {t.status === "completed"
                    ? "☑"
                    : t.status === "in_progress"
                      ? "▶"
                      : "☐"}{" "}
                  {t.content}
                </li>
              ))}
            </ul>
          )}

          {status && (
            <p className="mt-2 text-xs text-muted-foreground">{status}</p>
          )}

          <form onSubmit={send} className="mt-2 flex gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Create a todo application"
              disabled={busy || waking}
            />
            <Button type="submit" disabled={busy || waking}>
              {busy ? "…" : "Send"}
            </Button>
          </form>
        </section>

        {/* Preview */}
        <section className="flex flex-1 flex-col">
          <div className="flex items-center justify-between border-b px-4 py-2 text-xs text-muted-foreground">
            <span className="truncate">{previewUrl ?? "No preview yet"}</span>
            {previewUrl && (
              <div className="flex shrink-0 items-center gap-1">
                {/* Full page outside the iframe: logins, Google sign-in, mobile testing */}
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  Open ↗
                </a>
                <Button variant="ghost" size="sm" onClick={reloadPreview}>
                  Reload
                </Button>
              </div>
            )}
          </div>
          {project?.auth_enabled && previewUrl && !waking && (
            <div className="border-b bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
              This app has login. Test sign-up and sign-in in a{" "}
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                new tab ↗
              </a>
            </div>
          )}
          {waking ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Loading sandbox…
            </div>
          ) : previewUrl ? (
            <iframe ref={iframeRef} src={previewUrl} className="flex-1" />
          ) : (
            <div className="flex flex-1 items-center justify-center text-muted-foreground">
              Send a message to start building
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
