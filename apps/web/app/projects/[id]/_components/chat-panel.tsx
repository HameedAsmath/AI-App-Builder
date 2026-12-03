"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircleIcon, ArrowDownIcon, SparklesIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Msg, Todo } from "@/lib/types";

import { ChatInput } from "./chat-input";
import { Markdown } from "./markdown";
import { PlanCard } from "./plan-card";
import { StepsTimeline } from "./steps-timeline";

type Props = {
  messages: Msg[] | null;
  busy: boolean;
  waking: boolean;
  publishing: boolean;
  status: string;
  plan: Todo[];
  onSend: (text: string) => void;
};

function Message({ msg, live }: { msg: Msg; live: boolean }) {
  if (msg.role === "user") {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="ml-10 rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground"
      >
        {msg.content}
      </motion.div>
    );
  }

  const thinking = live && !msg.content && !msg.steps?.length && !msg.error;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className="flex gap-2.5"
    >
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-orange-400 text-white">
        <SparklesIcon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        {msg.steps && msg.steps.length > 0 && <StepsTimeline steps={msg.steps} live={live} />}
        {thinking ? (
          <span className="flex gap-1 py-2" aria-label="Thinking">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            ))}
          </span>
        ) : (
          msg.content && <Markdown text={msg.content} />
        )}
        {msg.error && (
          <div role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertCircleIcon className="mt-px size-3.5 shrink-0" />
            {msg.error}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function ChatPanel({ messages, busy, waking, publishing, status, plan, onSend }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  }

  function scrollToBottom(smooth = true) {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }

  // Follow new content, unless the user scrolled up to read
  useEffect(() => {
    if (atBottom) scrollToBottom(false);
  }, [messages, atBottom]);

  const disabled = busy || waking || publishing;
  const placeholder = waking
    ? "Starting the sandbox…"
    : publishing
      ? "Publishing… you can chat again when it's done"
      : busy
        ? "Working on it…"
        : "Ask for a change or a new feature";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className="h-full space-y-5 overflow-y-auto px-4 py-4">
          {messages === null ? (
            <div className="space-y-4">
              <Skeleton className="ml-auto h-10 w-2/3 rounded-2xl" />
              <Skeleton className="h-16 w-5/6 rounded-2xl" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/15 to-orange-400/15">
                <SparklesIcon className="size-5 text-violet-500" />
              </div>
              <p className="font-medium">Describe the app you want</p>
              <p className="mt-1 max-w-64 text-sm text-muted-foreground">
                I’ll plan it, write the code, and show it live in the preview.
              </p>
            </div>
          ) : (
            messages.map((m, i) => (
              <Message key={i} msg={m} live={busy && i === messages.length - 1} />
            ))
          )}
        </div>

        <AnimatePresence>
          {!atBottom && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="absolute bottom-3 left-1/2 -translate-x-1/2"
            >
              <Button size="xs" variant="outline" className="rounded-full shadow-md" onClick={() => scrollToBottom()}>
                <ArrowDownIcon />
                Jump to latest
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="border-t bg-background/60 px-3 pt-2 pb-3">
        <PlanCard todos={plan} visible={busy} />
        <AnimatePresence>
          {busy && status && (
            <motion.p
              key="status"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              aria-live="polite"
              className="text-shimmer mb-2 truncate px-1 text-xs font-medium"
            >
              {status}
            </motion.p>
          )}
        </AnimatePresence>
        <ChatInput
          disabled={disabled}
          placeholder={placeholder}
          showSuggestions={messages?.length === 0 && !disabled}
          onSend={onSend}
        />
      </div>
    </div>
  );
}
