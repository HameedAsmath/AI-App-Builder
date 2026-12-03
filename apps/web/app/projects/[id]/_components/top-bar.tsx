"use client";

import Link from "next/link";
import { ChevronLeftIcon, ExternalLinkIcon } from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Project, PublishStatus } from "@/lib/types";

import { PublishButton } from "./publish-button";

type Props = {
  project: Project | null;
  previewUrl: string | null;
  busy: boolean;
  publish: {
    status: PublishStatus | null;
    start: () => void;
    justPublished: boolean;
    setJustPublished: (v: boolean) => void;
  };
};

export function TopBar({ project, previewUrl, busy, publish }: Props) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b bg-background px-3">
      <div className="flex min-w-0 items-center gap-1">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="Back to projects" render={<Link href="/projects" />} nativeButton={false} />
            }
          >
            <ChevronLeftIcon />
          </TooltipTrigger>
          <TooltipContent>All projects</TooltipContent>
        </Tooltip>
        {project ? (
          <h1 className="truncate text-sm font-medium">{project.name}</h1>
        ) : (
          <div className="h-4 w-32 animate-pulse rounded bg-muted" />
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <ThemeToggle />
        {previewUrl && (
          <Button
            variant="ghost"
            size="sm"
            render={<a href={previewUrl} target="_blank" rel="noopener noreferrer" />}
            nativeButton={false}
          >
            <ExternalLinkIcon />
            Open
          </Button>
        )}
        <PublishButton
          status={publish.status}
          disabled={busy}
          justPublished={publish.justPublished}
          onDismissCelebration={() => publish.setJustPublished(false)}
          onPublish={publish.start}
        />
      </div>
    </header>
  );
}
