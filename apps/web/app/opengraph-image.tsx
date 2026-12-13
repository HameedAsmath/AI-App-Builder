import { ImageResponse } from "next/og";

import { GRADIENT, SITE, SparklesMark } from "@/lib/brand";

// The preview card shown when the link is shared (WhatsApp, Slack, X, LinkedIn…)
export const alt = `${SITE.name} — ${SITE.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          backgroundColor: "#09090b",
          backgroundImage:
            "radial-gradient(circle at 85% 15%, rgba(217,70,239,0.35), transparent 45%), radial-gradient(circle at 10% 90%, rgba(139,92,246,0.3), transparent 40%)",
          color: "white",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <div
            style={{
              width: 112,
              height: 112,
              borderRadius: 28,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              backgroundImage: GRADIENT,
            }}
          >
            <SparklesMark size={64} />
          </div>
          <div style={{ fontSize: 72, fontWeight: 700, letterSpacing: -2 }}>{SITE.name}</div>
        </div>
        <div style={{ marginTop: 48, fontSize: 60, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.1 }}>
          {SITE.tagline}
        </div>
        <div style={{ marginTop: 24, fontSize: 30, color: "#a1a1aa", maxWidth: 900, lineHeight: 1.35 }}>
          Describe it. Watch it build live. Publish in one click.
        </div>
      </div>
    ),
    size,
  );
}
