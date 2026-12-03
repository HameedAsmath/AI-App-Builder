"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ExternalLinkIcon,
  MonitorIcon,
  RotateCwIcon,
  SmartphoneIcon,
  TabletIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const DEVICES = [
  { id: "desktop", label: "Desktop", width: null, Icon: MonitorIcon },
  { id: "tablet", label: "Tablet (768px)", width: 768, Icon: TabletIcon },
  { id: "mobile", label: "Mobile (375px)", width: 375, Icon: SmartphoneIcon },
] as const;

type Props = {
  previewUrl: string | null;
  waking: boolean;
  authEnabled: boolean;
  reloadToken: number; // bump to reload the iframe
};

function IconButton({ label, onClick, active, children }: {
  label: string;
  onClick?: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            aria-pressed={active}
            onClick={onClick}
            className={active ? "bg-muted text-foreground" : ""}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function PreviewPanel({ previewUrl, waking, authEnabled, reloadToken }: Props) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [device, setDevice] = useState<(typeof DEVICES)[number]["id"]>("desktop");
  const width = DEVICES.find((d) => d.id === device)?.width;

  function reload() {
    if (iframe.current && previewUrl) iframe.current.src = previewUrl;
  }

  // Reload after each agent reply (DOM update only, no state)
  useEffect(() => {
    if (reloadToken > 0 && iframe.current && previewUrl) iframe.current.src = previewUrl;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a new token
  }, [reloadToken]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground">
          <span className={`size-1.5 shrink-0 rounded-full ${previewUrl && !waking ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
          <span className="truncate font-mono">{previewUrl ? previewUrl.replace(/^https?:\/\//, "") : "No preview yet"}</span>
        </div>
        <div className="flex items-center">
          {DEVICES.map(({ id, label, Icon }) => (
            <IconButton key={id} label={label} active={device === id} onClick={() => setDevice(id)}>
              <Icon />
            </IconButton>
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          <IconButton label="Reload preview" onClick={reload}>
            <RotateCwIcon />
          </IconButton>
          {previewUrl && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Open preview in a new tab"
                    render={<a href={previewUrl} target="_blank" rel="noopener noreferrer" />}
                    nativeButton={false}
                  />
                }
              >
                <ExternalLinkIcon />
              </TooltipTrigger>
              <TooltipContent>Open in a new tab</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {authEnabled && previewUrl && !waking && (
        <div className="shrink-0 border-b bg-amber-50 px-4 py-1.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          This app has login. Test sign-up and sign-in in a{" "}
          <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline">
            new tab ↗
          </a>
        </div>
      )}

      {/* Frame */}
      <div className="relative min-h-0 flex-1 overflow-auto bg-muted/30">
        {waking ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-muted-foreground">
            <div className="relative size-12">
              <motion.span
                className="absolute inset-0 rounded-2xl bg-gradient-to-br from-violet-500 to-orange-400"
                animate={{ rotate: 360, borderRadius: ["30%", "50%", "30%"] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
              />
              <span className="absolute inset-[3px] rounded-[14px] bg-background" />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium text-foreground">Loading sandbox…</p>
              <p className="text-xs">Restoring your latest code</p>
            </div>
          </div>
        ) : previewUrl ? (
          <div
            className="mx-auto h-full transition-[width] duration-300"
            style={{ width: width ? `${width}px` : "100%" }}
          >
            <iframe
              ref={iframe}
              src={previewUrl}
              title="App preview"
              className={`h-full w-full bg-white ${width ? "border-x shadow-sm" : ""}`}
            />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Send a message to start building
          </div>
        )}
      </div>
    </div>
  );
}
