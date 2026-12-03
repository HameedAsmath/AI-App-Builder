"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  ChevronRightIcon,
  FileCodeIcon,
  FileIcon,
  FileJsonIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  ImageIcon,
  PaletteIcon,
} from "lucide-react";

import type { FileEntry } from "@/lib/types";

type Node = { name: string; path: string; children?: Node[] };

/** ["app/page.tsx", "app/layout.tsx"] → nested folders first, then files, alphabetically */
function buildTree(files: FileEntry[]): Node[] {
  const root: Node = { name: "", path: "", children: [] };
  for (const { path } of files) {
    let node = root;
    const parts = path.split("/");
    parts.forEach((part, i) => {
      const isFile = i === parts.length - 1;
      const childPath = parts.slice(0, i + 1).join("/");
      let child = node.children!.find((c) => c.name === part && !!c.children === !isFile);
      if (!child) {
        child = { name: part, path: childPath, children: isFile ? undefined : [] };
        node.children!.push(child);
      }
      node = child;
    });
  }
  const sort = (nodes: Node[]): Node[] =>
    nodes
      .sort((a, b) => (!!b.children === !!a.children ? a.name.localeCompare(b.name) : b.children ? 1 : -1))
      .map((n) => (n.children ? { ...n, children: sort(n.children) } : n));
  return sort(root.children!);
}

function iconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext ?? "")) return FileCodeIcon;
  if (ext === "json") return FileJsonIcon;
  if (["css", "scss"].includes(ext ?? "")) return PaletteIcon;
  if (["md", "txt"].includes(ext ?? "")) return FileTextIcon;
  if (["png", "jpg", "jpeg", "gif", "svg", "ico", "webp"].includes(ext ?? "")) return ImageIcon;
  return FileIcon;
}

type Props = {
  files: FileEntry[];
  active: string | null;
  livePath: string | null;
  fresh: string[];
  onOpen: (path: string) => void;
};

export function FileTree({ files, active, livePath, fresh, onOpen }: Props) {
  const tree = useMemo(() => buildTree(files), [files]);
  const [toggled, setToggled] = useState<Record<string, boolean>>({ app: true });

  // A folder is open if the user opened it, or if it contains the active / live file
  function isOpen(path: string) {
    if (path in toggled) return toggled[path];
    return [active, livePath].some((p) => p?.startsWith(`${path}/`));
  }

  function render(nodes: Node[], depth: number): React.ReactNode {
    return nodes.map((node) => {
      const pad = { paddingLeft: 8 + depth * 12 };
      if (node.children) {
        const open = isOpen(node.path);
        const Icon = open ? FolderOpenIcon : FolderIcon;
        return (
          <li key={node.path}>
            <button
              type="button"
              style={pad}
              aria-expanded={open}
              onClick={() => setToggled((t) => ({ ...t, [node.path]: !open }))}
              className="flex w-full items-center gap-1 rounded-md py-1 pr-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <ChevronRightIcon className={`size-3 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
              <Icon className="size-3.5 shrink-0 text-sky-500" />
              <span className="truncate">{node.name}</span>
            </button>
            {open && <ul>{render(node.children, depth + 1)}</ul>}
          </li>
        );
      }

      const Icon = iconFor(node.name);
      const isActive = node.path === active;
      const isLive = node.path === livePath;
      const isFresh = fresh.includes(node.path);
      return (
        <li key={node.path}>
          <motion.button
            type="button"
            style={{ paddingLeft: 8 + depth * 12 + 16 }}
            onClick={() => onOpen(node.path)}
            aria-current={isActive ? "true" : undefined}
            initial={isFresh ? { backgroundColor: "rgba(139, 92, 246, 0.25)" } : false}
            animate={{ backgroundColor: "rgba(139, 92, 246, 0)" }}
            transition={{ duration: 2 }}
            className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none ${
              isActive ? "!bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate">{node.name}</span>
            {isLive && <span className="ml-auto size-1.5 shrink-0 animate-pulse rounded-full bg-violet-500" aria-label="Being written" />}
          </motion.button>
        </li>
      );
    });
  }

  return <ul className="text-xs">{render(tree, 0)}</ul>;
}
