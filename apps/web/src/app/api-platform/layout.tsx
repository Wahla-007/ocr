import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "API Platform Overview",
  description: "Explore OpenOCR REST API capabilities, endpoints, and developer SDK workflows.",
  path: "/api-platform",
  canonicalPath: "/api",
});

export default function ApiPlatformLayout({ children }: { children: React.ReactNode }) {
  return children;
}
