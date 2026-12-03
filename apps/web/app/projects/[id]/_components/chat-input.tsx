"use client";

import { useState } from "react";
import { ArrowUpIcon } from "lucide-react";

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
};

export function ChatInput({ disabled, placeholder, showSuggestions, onSend }: Props) {
  const [text, setText] = useState("");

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
        <Button
          type="submit"
          size="icon-sm"
          aria-label="Send message"
          disabled={disabled || !text.trim()}
          className="absolute right-2 bottom-2"
        >
          <ArrowUpIcon />
        </Button>
      </form>
      <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
        Enter to send · Shift + Enter for a new line
      </p>
    </div>
  );
}
