import { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OpenOCR — AI OCR & Document Extraction Platform",
    short_name: "OpenOCR",
    description:
      "Structured JSON, Markdown tables, and bounding-box extraction for invoices, bank statements, receipts, and PDFs.",
    start_url: "/",
    display: "standalone",
    background_color: "#161618",
    theme_color: "#C85A32",
    icons: [
      {
        src: "/icon",
        sizes: "32x32",
        type: "image/png",
      },
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
