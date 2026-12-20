import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Developer Documentation, REST API & Document Schemas",
  description:
    "Complete OpenOCR REST API reference, cURL/Python/TypeScript examples, webhook HMAC verification, and strict JSON schemas for invoices, bank statements, and IDs.",
  path: "/docs",
  keywords: [
    "OpenOCR docs",
    "OCR REST API documentation",
    "JSON schema OCR",
    "HMAC webhook OCR",
    "PDF extraction API tutorial",
  ],
});

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
