import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Terms of Service",
  description:
    "Terms governing access to OpenOCR's AI OCR web studio, REST API, free credits, accounts, and acceptable use at https://openocr.pro.",
  path: "/terms",
  keywords: ["OpenOCR terms of service", "OCR API terms", "acceptable use policy"],
});

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
