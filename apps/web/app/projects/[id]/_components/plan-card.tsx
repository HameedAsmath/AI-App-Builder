"use client";

import { AnimatePresence, motion } from "motion/react";
import { CheckIcon, ListTodoIcon } from "lucide-react";

import type { Todo } from "@/lib/types";

/** The agent's plan (write_todos), pinned above the input while it works. */
export function PlanCard({ todos, visible }: { todos: Todo[]; visible: boolean }) {
  const done = todos.filter((t) => t.status === "completed").length;
  const percent = todos.length ? Math.round((done / todos.length) * 100) : 0;

  return (
    <AnimatePresence>
      {visible && todos.length > 0 && (
        <motion.section
          aria-label="Plan"
          initial={{ opacity: 0, height: 0, y: 8 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={{ opacity: 0, height: 0, y: 8 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="overflow-hidden"
        >
          <div className="mb-2 rounded-xl border bg-card p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium">
                <ListTodoIcon className="size-3.5 text-violet-500" />
                Plan
              </span>
              <span className="text-muted-foreground tabular-nums">
                {done}/{todos.length}
              </span>
            </div>

            <div className="mb-2.5 h-1 overflow-hidden rounded-full bg-muted">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500"
                initial={false}
                animate={{ width: `${percent}%` }}
                transition={{ duration: 0.4, ease: "easeOut" }}
              />
            </div>

            <ul className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
              {todos.map((todo, i) => (
                <motion.li
                  key={`${i}-${todo.content}`}
                  layout
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: i * 0.03 }}
                  className="flex items-start gap-2"
                >
                  <span className="mt-0.5 flex size-3.5 shrink-0 items-center justify-center">
                    {todo.status === "completed" ? (
                      <motion.span
                        initial={{ scale: 0.4 }}
                        animate={{ scale: 1 }}
                        className="flex size-3.5 items-center justify-center rounded-full bg-emerald-500 text-white"
                      >
                        <CheckIcon className="size-2.5" strokeWidth={3} />
                      </motion.span>
                    ) : todo.status === "in_progress" ? (
                      <span className="relative flex size-2.5">
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-violet-400 opacity-70" />
                        <span className="relative inline-flex size-2.5 rounded-full bg-violet-500" />
                      </span>
                    ) : (
                      <span className="size-2.5 rounded-full border border-muted-foreground/40" />
                    )}
                  </span>
                  <span
                    className={
                      todo.status === "completed"
                        ? "text-muted-foreground line-through decoration-muted-foreground/50"
                        : todo.status === "in_progress"
                          ? "font-medium text-foreground"
                          : "text-muted-foreground"
                    }
                  >
                    {todo.content}
                  </span>
                </motion.li>
              ))}
            </ul>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
