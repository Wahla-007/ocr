import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Support Center & Priority Engineering Helpdesk",
  description:
    "Get help with OpenOCR extraction jobs, API authentication, billing, self-hosted VPC deployments, and custom document schema validation.",
  path: "/support",
  keywords: ["OpenOCR support", "OCR API help", "document extraction troubleshooting"],
});

export default function SupportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
