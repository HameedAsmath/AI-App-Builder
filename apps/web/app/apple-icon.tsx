import { ImageResponse } from "next/og";

import { GRADIENT, SparklesMark } from "@/lib/brand";

// iPhone/iPad home-screen icon (iOS rounds the corners itself)
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundImage: GRADIENT,
        }}
      >
        <SparklesMark size={112} />
      </div>
    ),
    size,
  );
}
