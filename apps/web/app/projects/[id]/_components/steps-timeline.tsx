"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";

/** The agent's actions ("Editing app/page.tsx") as a compact timeline. */
export function StepsTimeline({ steps, live }: { steps: string[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const expanded = live || open; // always open while running, collapsible afterwards

  return (
    <div className="mb-2 text-xs text-muted-foreground">
      {!live && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={expanded}
          className="mb-1 flex items-center gap-1 rounded hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <ChevronRightIcon className={`size-3.5 transition-transform ${expanded ? "rotate-90" : ""}`} />
          {steps.length} step{steps.length === 1 ? "" : "s"}
        </button>
      )}

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.ol
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="relative space-y-1.5 overflow-hidden pl-1"
          >
            {/* vertical line */}
            <span aria-hidden className="absolute top-2 bottom-2 left-[9px] w-px bg-border" />
            {steps.map((step, i) => {
              const current = live && i === steps.length - 1;
              return (
                <motion.li
                  key={i}
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.18 }}
                  className="relative flex items-center gap-2"
                >
                  <span className="relative z-10 flex size-[18px] shrink-0 items-center justify-center rounded-full border bg-background">
                    {current ? (
                      <span className="size-2.5 animate-spin rounded-full border-[1.5px] border-violet-500 border-t-transparent" />
                    ) : (
                      <CheckIcon className="size-3 text-emerald-500" />
                    )}
                  </span>
                  <span className={`truncate ${current ? "text-foreground" : ""}`}>{step}</span>
                </motion.li>
              );
            })}
          </motion.ol>
        )}
      </AnimatePresence>
    </div>
  );
}
