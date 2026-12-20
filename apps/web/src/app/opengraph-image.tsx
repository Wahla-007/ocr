import { ImageResponse } from "next/og";

export const alt = "OpenOCR — Light Table Studio & AI Document Extraction Platform";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#FBF9F5",
          color: "#141413",
          padding: "56px 64px",
          fontFamily: "sans-serif",
          borderTop: "10px solid #C85A32",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 8,
                background: "#141413",
                color: "#FBF9F5",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: "monospace",
                fontSize: 24,
                fontWeight: 800,
              }}
            >
              {"//"}
            </div>
            <span style={{ fontSize: 30, fontWeight: 800, letterSpacing: -0.5 }}>OpenOCR</span>
          </div>
          <span
            style={{
              fontFamily: "monospace",
              fontSize: 18,
              color: "#C85A32",
              border: "2px solid #E5DFD3",
              background: "#F4EFE6",
              padding: "8px 16px",
              borderRadius: 6,
              fontWeight: 700,
            }}
          >
            LIGHT TABLE STUDIO // v1.2
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 60, fontWeight: 800, lineHeight: 1.08, letterSpacing: -1.5 }}>
            Structured Document Extraction with Zero Templates
          </div>
          <div style={{ fontSize: 26, color: "#4A4842", lineHeight: 1.35 }}>
            Extract validated JSON, Markdown tables & bounding boxes from multi-page invoices, bank
            statements, receipts & passports.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "2px solid #E5DFD3",
            paddingTop: 22,
            fontFamily: "monospace",
            fontSize: 20,
            color: "#5C5852",
          }}
        >
          <span>openocr.pro • REST API • Self-Hosted Docker</span>
          <span style={{ color: "#141413", fontWeight: 700 }}>$0.001 / page • Air-Gap Ready</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
