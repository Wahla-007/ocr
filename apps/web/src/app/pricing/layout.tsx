import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Pricing & Credit Packs — $0.0010/page OCR API",
  description:
    "Compare OpenOCR pricing in USD and PKR: Free Light Table trial, Starter packs ($10 / Rs 2,800), Developer ($29/mo), Pro Scale ($49/mo), and self-hosted enterprise.",
  path: "/pricing",
  keywords: [
    "OCR API pricing",
    "document extraction pricing",
    "AWS Textract alternative pricing",
    "invoice OCR cost",
    "OpenOCR pricing",
  ],
});

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
