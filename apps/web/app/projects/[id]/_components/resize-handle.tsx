"use client";

import { useRef } from "react";

type Props = {
  width: number;
  min: number;
  max: number;
  onChange: (width: number) => void;
};

/** Drag (or arrow keys) to resize the panel on its left. */
export function ResizeHandle({ width, min, max, onChange }: Props) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const clamp = (w: number) => Math.min(max, Math.max(min, w));

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize chat panel"
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, width };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current) onChange(clamp(start.current.width + e.clientX - start.current.x));
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(clamp(width - 24));
        if (e.key === "ArrowRight") onChange(clamp(width + 24));
      }}
      className="group relative z-10 w-px shrink-0 cursor-col-resize bg-border outline-none"
    >
      {/* wider invisible hit area + visible highlight on hover/focus */}
      <span className="absolute inset-y-0 -left-1.5 -right-1.5" />
      <span className="absolute inset-y-0 -left-px w-[3px] bg-violet-500 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
    </div>
  );
}
