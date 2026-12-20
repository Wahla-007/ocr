import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "API Keys, Quickstart Snippets & Developer Console",
  description:
    "Generate live OpenOCR API keys, copy cURL/Python/Node integration snippets, and test synchronous or queued document extraction endpoints.",
  path: "/api",
  keywords: [
    "OCR API key",
    "REST OCR quickstart",
    "Python OCR API",
    "TypeScript document extraction",
  ],
});

export default function ApiPageLayout({ children }: { children: React.ReactNode }) {
  return children;
}
