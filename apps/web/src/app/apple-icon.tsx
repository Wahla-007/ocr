import { ImageResponse } from "next/og";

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
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#141413",
          color: "#FBF9F5",
          borderRadius: 36,
          border: "6px solid #C85A32",
          fontFamily: "monospace",
        }}
      >
        <div style={{ fontSize: 64, fontWeight: 800, color: "#C85A32", lineHeight: 1 }}>{"//"}</div>
        <div style={{ fontSize: 22, fontWeight: 700, marginTop: 8, letterSpacing: 1 }}>OpenOCR</div>
      </div>
    ),
    { ...size }
  );
}
