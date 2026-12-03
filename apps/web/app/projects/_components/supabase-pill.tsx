"use client";

import { useEffect, useState } from "react";
import { DatabaseIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const CONNECT_URL = "/api/supabase/connect?next=/projects";

/** Supabase connection status, with Connect / Reconnect (same OAuth flow → fresh token). */
export function SupabasePill() {
  const [connected, setConnected] = useState<boolean | null>(null);

  useEffect(() => {
    api<{ connected: boolean }>("/supabase/status")
      .then((r) => setConnected(r.connected))
      .catch(() => setConnected(false));
  }, []);

  if (connected === null) {
    return <div className="h-7 w-40 animate-pulse rounded-full bg-muted" />;
  }

  if (!connected) {
    return (
      <a href={CONNECT_URL} className={buttonVariants({ variant: "outline", size: "sm" })}>
        <DatabaseIcon />
        Connect Supabase
      </a>
    );
  }

  return (
    <div className="flex h-7 items-center gap-2 rounded-full border bg-emerald-500/5 pr-1 pl-2.5 text-xs">
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
        <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
      </span>
      <span className="font-medium text-emerald-700 dark:text-emerald-400">
        Supabase connected
      </span>
      <a
        href={CONNECT_URL}
        className={cn(
          "rounded-full px-2 py-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        )}
      >
        Reconnect
      </a>
    </div>
  );
}
