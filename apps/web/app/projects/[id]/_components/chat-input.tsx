"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpIcon, SquareIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const SUGGESTIONS = [
  "Build a todo app with a database",
  "Make a landing page for my bakery",
  "Add a dark mode toggle",
];

type Props = {
  disabled: boolean;
  placeholder: string;
  showSuggestions: boolean;
  onSend: (text: string) => void;
  onStop?: () => void; // set while a run can be stopped → Send turns into Stop
  stopping?: boolean;
};

export function ChatInput({ disabled, placeholder, showSuggestions, onSend, onStop, stopping }: Props) {
  const [text, setText] = useState("");

  // Esc stops the agent from anywhere on the page
  useEffect(() => {
    if (!onStop) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) onStop?.();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStop]);

  function submit() {
    const value = text.trim();
    if (!value || disabled) return;
    onSend(value);
    setText("");
  }

  return (
    <div>
      {showSuggestions && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => setText(s)}
              className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="relative rounded-xl border bg-card shadow-sm transition-shadow focus-within:ring-3 focus-within:ring-ring/30"
      >
        <label htmlFor="chat-input" className="sr-only">
          Message
        </label>
        {/* field-sizing: content → grows with the text, capped by max-h */}
        <Textarea
          id="chat-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          disabled={disabled}
          rows={2}
          className="max-h-48 min-h-[72px] resize-none border-0 bg-transparent pr-12 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="absolute right-2 bottom-2 size-8">
          <AnimatePresence initial={false} mode="popLayout">
            {onStop ? (
              <motion.div
                key="stop"
                initial={{ scale: 0.6, opacity: 0, rotate: -90 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.6, opacity: 0, rotate: 90 }}
                transition={{ type: "spring", stiffness: 420, damping: 26 }}
                className="relative size-8"
              >
                {/* Spinning gradient ring = the agent is working */}
                <span
                  aria-hidden
                  className={`absolute -inset-[3px] rounded-full bg-[conic-gradient(from_0deg,var(--color-violet-500),var(--color-orange-400),transparent_70%)] ${stopping ? "opacity-30" : "animate-spin [animation-duration:1.4s]"}`}
                />
                <button
                  type="button"
                  onClick={onStop}
                  disabled={stopping}
                  aria-label={stopping ? "Stopping" : "Stop generating (Esc)"}
                  title={stopping ? "Stopping…" : "Stop (Esc)"}
                  className="group relative flex size-8 items-center justify-center rounded-full bg-foreground text-background shadow-md transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95 disabled:cursor-wait"
                >
                  {stopping ? (
                    <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  ) : (
                    <SquareIcon className="size-3 fill-current transition-transform group-hover:scale-110" />
                  )}
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="send"
                initial={{ scale: 0.6, opacity: 0, rotate: 90 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.6, opacity: 0, rotate: -90 }}
                transition={{ type: "spring", stiffness: 420, damping: 26 }}
              >
                <Button
                  type="submit"
                  size="icon-sm"
                  aria-label="Send message"
                  disabled={disabled || !text.trim()}
                  className="size-8 rounded-full"
                >
                  <ArrowUpIcon />
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </form>
      <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
        {onStop ? "Esc to stop · your work so far is kept" : "Enter to send · Shift + Enter for a new line"}
      </p>
    </div>
  );
}
