// A prompt typed on the projects page, sent automatically once the new project's sandbox is ready.

const key = (projectId: string) => `pending-prompt:${projectId}`;

export function savePendingPrompt(projectId: string, prompt: string) {
  try {
    sessionStorage.setItem(key(projectId), prompt);
  } catch {
    // storage blocked (private mode) → the user just types it again
  }
}

/** Returns the prompt once, then forgets it. */
export function takePendingPrompt(projectId: string): string | null {
  try {
    const prompt = sessionStorage.getItem(key(projectId));
    sessionStorage.removeItem(key(projectId));
    return prompt;
  } catch {
    return null;
  }
}

/** "Build a habit tracker with streaks" → "Habit tracker with streaks" */
export function nameFromPrompt(prompt: string): string {
  const words = prompt
    .replace(/^(please\s+)?(build|create|make|design)\s+(me\s+)?(an?\s+|the\s+)?/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .join(" ");
  // Don't end on a dangling word: "A counter page with" → "A counter page"
  const name =
    words.replace(/[.,!?]+$/, "").replace(/(\s+(with|and|for|a|an|the|to|of|that|in|on))+$/i, "") ||
    "Untitled project";
  return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 60);
}
