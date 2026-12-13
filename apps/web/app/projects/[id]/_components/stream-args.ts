import { Allow, parse } from "partial-json";

export type StreamedArgs = { file_path?: string; content?: string; new_string?: string };

/** The file path from a tool call's streamed JSON args, but only once the path string is complete.
 *  A half-streamed path ("/home/user/app/.love") would open — and fetch — a file that doesn't exist. */
export function completePath(raw: string): string | undefined {
  try {
    // Without Allow.STR, an unfinished string is left out instead of returned half-written
    const args: StreamedArgs = parse(raw, Allow.ALL & ~Allow.STR) ?? {};
    return typeof args.file_path === "string" && args.file_path ? args.file_path : undefined;
  } catch {
    return undefined; // not parseable yet
  }
}

/** All args so far, unfinished strings included: the live code view shows half-written content. */
export function partialArgs(raw: string): StreamedArgs {
  try {
    return parse(raw, Allow.ALL) ?? {};
  } catch {
    return {};
  }
}
