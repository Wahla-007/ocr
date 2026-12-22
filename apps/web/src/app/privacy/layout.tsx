import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Privacy Policy",
  description:
    "How OpenOCR collects, processes, protects, and minimizes account, telemetry, and document extraction data across https://openocr.pro.",
  path: "/privacy",
  keywords: ["OpenOCR privacy policy", "AI OCR data retention", "zero data leakage OCR"],
});

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
