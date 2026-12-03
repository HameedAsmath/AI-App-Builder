// Client-only: makes @monaco-editor/react use the local monaco-editor package (no CDN).
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

// Each language service runs in its own web worker; Turbopack bundles them from these URLs
// and only downloads a worker when a file of that language is opened.
self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    const options: WorkerOptions = { type: "module" };
    switch (label) {
      case "typescript":
      case "javascript":
        return new Worker(new URL("monaco-editor/language/typescript/ts.worker.js", import.meta.url), options);
      case "json":
        return new Worker(new URL("monaco-editor/language/json/json.worker.js", import.meta.url), options);
      case "css":
      case "scss":
      case "less":
        return new Worker(new URL("monaco-editor/language/css/css.worker.js", import.meta.url), options);
      case "html":
        return new Worker(new URL("monaco-editor/language/html/html.worker.js", import.meta.url), options);
      default:
        return new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url), options);
    }
  },
};

loader.config({ monaco });
