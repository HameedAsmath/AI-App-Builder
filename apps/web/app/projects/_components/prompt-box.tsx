"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { ArrowUpIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

const IDEAS = [
  "A habit tracker with streaks",
  "A landing page for a coffee shop",
  "A team todo board with login",
  "A recipe book with search",
];

/** "What do you want to build?" → creates a project and opens it with this prompt. */
export function PromptBox({ onStart }: { onStart: (prompt: string) => Promise<void> }) {
  const [prompt, setPrompt] = useState("");
  const [starting, setStarting] = useState(false);

  async function start(text: string) {
    if (!text.trim() || starting) return;
    setStarting(true);
    try {
      await onStart(text.trim());
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(prompt);
        }}
        className="relative rounded-2xl border bg-card p-2 shadow-lg shadow-violet-500/5 transition-shadow focus-within:shadow-violet-500/15 focus-within:ring-3 focus-within:ring-violet-500/20"
      >
        <label htmlFor="new-app-prompt" className="sr-only">
          What do you want to build?
        </label>
        <textarea
          id="new-app-prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              start(prompt);
            }
          }}
          rows={3}
          placeholder="What do you want to build?"
          className="w-full resize-none bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground"
          disabled={starting}
        />
        <div className="flex justify-end">
          <Button type="submit" size="icon" aria-label="Start building" disabled={!prompt.trim() || starting}>
            {starting ? (
              <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <ArrowUpIcon />
            )}
          </Button>
        </div>
      </form>

      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {IDEAS.map((idea, i) => (
          <motion.button
            key={idea}
            type="button"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 + i * 0.05, duration: 0.2 }}
            onClick={() => setPrompt(idea)}
            disabled={starting}
            className="rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {idea}
          </motion.button>
        ))}
      </div>
    </div>
  );
}
