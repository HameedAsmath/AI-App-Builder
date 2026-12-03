"use client";

import Link from "next/link";
import { useState } from "react";
import { motion } from "motion/react";
import {
  DatabaseIcon,
  ExternalLinkIcon,
  GlobeIcon,
  KeyRoundIcon,
  MoreHorizontalIcon,
  Trash2Icon,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { timeAgo } from "@/lib/time";
import type { Project } from "@/lib/types";

// A stable gradient per project, picked from its id
const GRADIENTS = [
  "from-violet-500 via-fuchsia-500 to-pink-500",
  "from-sky-500 via-cyan-500 to-emerald-400",
  "from-orange-400 via-rose-500 to-fuchsia-600",
  "from-emerald-500 via-teal-500 to-sky-600",
  "from-amber-400 via-orange-500 to-red-500",
  "from-indigo-500 via-blue-500 to-cyan-400",
];

function gradientFor(id: string) {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return GRADIENTS[hash % GRADIENTS.length];
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?"
  );
}

export function ProjectCard({
  project,
  index,
  onDelete,
}: {
  project: Project;
  index: number;
  onDelete: (id: string) => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const href = `/projects/${project.id}`;

  async function confirmDelete() {
    setDeleting(true);
    try {
      await onDelete(project.id);
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.25, delay: Math.min(index, 8) * 0.04, ease: "easeOut" }}
      className="group relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-within:ring-3 focus-within:ring-ring/40"
    >
      {/* Thumbnail */}
      <Link
        href={href}
        aria-label={`Open ${project.name}`}
        className={`relative flex h-32 items-center justify-center bg-gradient-to-br ${gradientFor(project.id)} outline-none`}
      >
        <span className="text-3xl font-semibold tracking-tight text-white/90 drop-shadow-sm transition-transform duration-300 group-hover:scale-110">
          {initials(project.name)}
        </span>
        {project.published_url && (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            Live
          </span>
        )}
      </Link>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <Link href={href} className="min-w-0 outline-none">
            <h3 className="truncate font-medium leading-tight">{project.name}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Edited {timeAgo(project.updated_at)}
            </p>
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Actions for ${project.name}`}
                  className="-mr-1.5 -mt-1 shrink-0 opacity-60 group-hover:opacity-100"
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem render={<Link href={href} />}>
                <ExternalLinkIcon />
                Open
              </DropdownMenuItem>
              {project.published_url && (
                <DropdownMenuItem
                  render={<a href={project.published_url} target="_blank" rel="noopener noreferrer" />}
                >
                  <GlobeIcon />
                  Visit live site
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
                <Trash2Icon />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
          {project.last_message ?? "No messages yet — open it and describe your app."}
        </p>

        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          {project.published_url && (
            <Badge
              variant="outline"
              render={<a href={project.published_url} target="_blank" rel="noopener noreferrer" />}
              className="border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
            >
              <GlobeIcon />
              Live
            </Badge>
          )}
          {project.published_url && project.has_changes && (
            <Badge variant="outline" className="border-amber-500/30 text-amber-700 dark:text-amber-400">
              <span className="size-1.5 rounded-full bg-amber-500" />
              Unpublished changes
            </Badge>
          )}
          {project.has_database && (
            <Badge variant="secondary">
              <DatabaseIcon />
              Database
            </Badge>
          )}
          {project.auth_enabled && (
            <Badge variant="secondary">
              <KeyRoundIcon />
              Login
            </Badge>
          )}
        </div>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{project.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The project and its chat history will be removed. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={confirmDelete}>
              {deleting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  );
}
