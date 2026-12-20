import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Self-Hosted Air-Gapped OCR Deployment (Docker & VPC)",
  description:
    "Deploy OpenOCR on-premises with Docker Compose, PostgreSQL, Redis, local Ollama vision models, and zero outbound telemetry for regulated finance and healthcare.",
  path: "/self-hosted",
  keywords: [
    "self-hosted OCR",
    "air-gapped OCR Docker",
    "on-premise invoice extraction",
    "private PDF to JSON",
    "Ollama vision OCR",
  ],
});

export default function SelfHostedLayout({ children }: { children: React.ReactNode }) {
  return children;
}
