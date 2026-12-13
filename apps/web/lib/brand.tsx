// The brand mark (same as the header logo), shared by the favicon, Apple icon and link preview image.

export const SITE = {
  name: "Loveable",
  url: "https://loveable.asmath.online",
  tagline: "Build apps by chatting with AI",
  description:
    "Describe the app you want and watch it come to life. Loveable writes the code, runs a live preview and publishes it for you.",
};

// violet-500 → fuchsia-500 → orange-400, like the header logo
export const GRADIENT = "linear-gradient(135deg, #8b5cf6 0%, #d946ef 50%, #fb923c 100%)";

/** Lucide "sparkles" in white, for next/og images. */
export function SparklesMark({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="white"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
      <path d="M20 2v4" />
      <path d="M22 4h-4" />
      <circle cx="4" cy="20" r="2" />
    </svg>
  );
}
