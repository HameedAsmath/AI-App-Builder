"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckIcon, CopyIcon, ExternalLinkIcon, RocketIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PublishStatus } from "@/lib/types";

type Props = {
  status: PublishStatus | null;
  disabled: boolean; // the agent is busy
  justPublished: boolean;
  onDismissCelebration: () => void;
  onPublish: () => void;
};

// Small sparkle burst shown once after a successful publish
function Burst() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {Array.from({ length: 8 }, (_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        return (
          <motion.span
            key={i}
            className="absolute top-1/2 left-1/2 size-1.5 rounded-full bg-gradient-to-br from-violet-500 to-orange-400"
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: Math.cos(angle) * 34, y: Math.sin(angle) * 22, opacity: 0, scale: 0.4 }}
            transition={{ duration: 0.7, ease: "easeOut" }}
          />
        );
      })}
    </span>
  );
}

export function PublishButton({ status, disabled, justPublished, onDismissCelebration, onPublish }: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Popover opens by itself after a successful publish
  const isOpen = open || justPublished;

  function setOpenState(next: boolean) {
    setOpen(next);
    if (!next) onDismissCelebration();
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy the link");
    }
  }

  if (!status) {
    return <div className="h-8 w-24 animate-pulse rounded-lg bg-muted" />;
  }

  if (status.publishing) {
    return (
      <Button size="sm" disabled aria-live="polite" className="min-w-36">
        <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        <span className="max-w-48 truncate">{status.progress ?? "Publishing…"}</span>
      </Button>
    );
  }

  if (!status.published_url) {
    // has_changes is false only when nothing has been saved yet
    const nothingYet = !status.has_changes;
    return (
      <Button
        size="sm"
        onClick={onPublish}
        disabled={disabled || nothingYet}
        title={nothingYet ? "Build something first" : undefined}
      >
        <RocketIcon />
        Publish
      </Button>
    );
  }

  const url = status.published_url;
  const label = status.has_changes ? "Update" : "Live";

  return (
    <Popover open={isOpen} onOpenChange={setOpenState}>
      <PopoverTrigger
        render={
          <Button size="sm" variant={status.has_changes ? "default" : "outline"} className="relative" />
        }
      >
        {justPublished && <Burst />}
        <span
          className={`size-2 rounded-full ${status.has_changes ? "bg-amber-400" : "bg-emerald-500"}`}
          aria-hidden
        />
        {label}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <AnimatePresence initial={false}>
          {justPublished && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center gap-2 font-medium"
            >
              <SparklesIcon className="size-4 text-violet-500" />
              Your app is live!
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-1 pl-2">
          <span className="min-w-0 flex-1 truncate font-mono text-xs">{url.replace(/^https?:\/\//, "")}</span>
          <Button variant="ghost" size="icon-xs" aria-label="Copy link" onClick={() => copy(url)}>
            {copied ? <CheckIcon /> : <CopyIcon />}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Open live site"
            render={<a href={url} target="_blank" rel="noopener noreferrer" />}
            nativeButton={false}
          >
            <ExternalLinkIcon />
          </Button>
        </div>

        {status.has_changes ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              You have changes that aren’t live yet.
            </p>
            <Button
              size="sm"
              className="w-full"
              disabled={disabled}
              onClick={() => {
                setOpenState(false);
                onPublish();
              }}
            >
              <RocketIcon />
              {disabled ? "Wait for the reply to finish" : "Update live site"}
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckIcon className="size-3.5 text-emerald-500" />
            Up to date with your latest changes
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
