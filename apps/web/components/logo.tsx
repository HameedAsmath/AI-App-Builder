import Link from "next/link";
import { SparklesIcon } from "lucide-react";

export function Logo() {
  return (
    <Link
      href="/projects"
      className="flex items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 via-fuchsia-500 to-orange-400 text-white shadow-sm">
        <SparklesIcon className="size-4" />
      </span>
      <span>Loveable</span>
    </Link>
  );
}
