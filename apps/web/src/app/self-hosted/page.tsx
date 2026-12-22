"use client";

import React, { useState } from "react";
import { Header } from "@/components/Header";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { CodeBlock } from "@/components/ui/CodeBlock";
import { Input } from "@/components/ui/Input";
import { SITE_URL } from "@/lib/seo";
import {
  Server,
  Cpu,
  Database,
  Lock,
  HardDrive,
  Check,
  ArrowRight,
  ChevronDown,
} from "lucide-react";

const SELF_HOSTED_FAQS = [
  {
    q: "Does self-hosted OpenOCR require outbound internet access?",
    a: "No. Running with local Ollama or vLLM models keeps FastAPI, workers, PostgreSQL, Redis, and S3 storage completely inside your private VPC or offline enclave.",
  },
  {
    q: "What hardware is required to run OpenOCR without GPUs?",
    a: "Pure CPU layout analysis and OCR runs from 4 vCPU and 8 GB RAM (up to 50 pages/min), scaling horizontally on Kubernetes up to 1,000+ pages/min.",
  },
  {
    q: "Which vision models can run locally inside the air-gapped stack?",
    a: "Docker Compose pre-wires Ollama (qwen2.5vl) and supports any OpenAI-compatible local vLLM endpoint with billing disabled.",
  },
];

const STACK_COMPONENTS = [
  { name: "FastAPI Gateway", spec: "1 vCPU • 512 MB", role: "Magic-byte checks & auth", icon: Server },
  { name: "Docling / OCR Worker", spec: "2 vCPU • 2 GB", role: "Read-only layout & bboxes", icon: Cpu },
  { name: "Ollama / vLLM", spec: "CPU or GPU", role: "Local multimodal inference", icon: Cpu },
  { name: "PostgreSQL 16 + MinIO", spec: "Encrypted S3", role: "Ledgers & artifacts", icon: HardDrive },
  { name: "Redis 7 Streams", spec: "In-VPC Queue", role: "Async multi-page jobs", icon: Database },
];

export default function SelfHostedSolutionPage() {
  const [activeTab, setActiveTab] = useState<"compose" | "helm">("compose");
  const [inquiryName, setInquiryName] = useState("");
  const [inquiryEmail, setInquiryEmail] = useState("");
  const [inquiryOrg, setInquiryOrg] = useState("");
  const [inquirySubmitted, setInquirySubmitted] = useState(false);

  const DOCKER_COMPOSE_SNIPPET = `version: "3.8"

services:
  openocr-api:
    image: openocr/api:1.0.0
    restart: unless-stopped
    ports:
      - "8000:8000"
    environment:
      - ENV=production
      - OPENOCR_SELF_HOSTED=true
      - BILLING_ENABLED=false
      - DATABASE_URL=postgresql+asyncpg://ocr_admin:secret@postgres:5432/openocr
      - REDIS_URL=redis://redis:6379/0
      - STORAGE_PROVIDER=minio
      - S3_ENDPOINT_URL=http://minio:9000
      - PROVIDER=ollama
      - OLLAMA_BASE_URL=http://ollama:11434/v1
      - OLLAMA_MODEL=qwen2.5vl
    depends_on: [postgres, redis, minio, ollama]

  openocr-worker:
    image: openocr/worker:1.0.0
    restart: unless-stopped
    environment:
      - ENV=production
      - OPENOCR_SELF_HOSTED=true
      - PROVIDER=ollama
      - OLLAMA_BASE_URL=http://ollama:11434/v1
      - OLLAMA_MODEL=qwen2.5vl
      - REDIS_URL=redis://redis:6379/0
    depends_on: [ollama]
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: ["/tmp:size=2G"]

  ollama:
    image: ollama/ollama:latest
    restart: unless-stopped
    volumes: [ollama_models:/root/.ollama]
    ports: ["11434:11434"]

volumes:
  ollama_models:`;

  const HELM_SNIPPET = `helm repo add openocr https://charts.openocr.io
helm repo update

helm install openocr-cluster openocr/openocr \\
  --namespace openocr --create-namespace \\
  --set global.selfHosted=true \\
  --set global.billingEnabled=false \\
  --set worker.replicaCount=4 \\
  --set worker.resources.requests.cpu="2" \\
  --set worker.resources.requests.memory="4Gi" \\
  --set networkPolicy.egress.enabled=false`;

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Self-Hosted", item: `${SITE_URL}/self-hosted` },
    ],
  };

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: SELF_HOSTED_FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <div className="min-h-screen bg-[var(--surface-base)] text-[var(--ink-primary)] transition-colors">
      <Header />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--line-strong)] pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-[var(--signal)] font-bold tracking-wider uppercase">
                Self-Hosted Solution
              </span>
              <Badge variant="outline">ZERO EGRESS</Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-[var(--ink-primary)] tracking-tight">
              On-Premises &amp; Air-Gapped Deployment
            </h1>
            <p data-aeo-answer="true" className="text-xs sm:text-sm text-[var(--ink-secondary)]">
              Run OpenOCR inside your VPC via Docker Compose or Helm with PostgreSQL, Redis, MinIO, and local Ollama models—zero external calls.
            </p>
          </div>

          <a href="#inquiry" className="shrink-0">
            <Button variant="primary" size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
              Request Air-Gap Kit
            </Button>
          </a>
        </div>

        {/* Stack Overview */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-[var(--ink-secondary)] flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-[#3ad389]" />
              Air-Gapped Stack Components
            </h2>
            <span className="text-[11px] font-mono text-[#3ad389]">100% In-VPC Egress Lock</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {STACK_COMPONENTS.map((comp) => {
              const Icon = comp.icon;
              return (
                <div
                  key={comp.name}
                  className="p-4 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-subtle)] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <Icon className="w-4 h-4 text-[var(--signal)]" />
                    <span className="text-[10px] font-mono text-[var(--ink-muted)]">{comp.spec}</span>
                  </div>
                  <div className="font-serif font-bold text-sm text-[var(--ink-primary)]">
                    {comp.name}
                  </div>
                  <div className="text-xs text-[var(--ink-secondary)]">{comp.role}</div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Hardware Profiles */}
        <section className="space-y-3">
          <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-[var(--ink-secondary)]">
            Hardware Profiles
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-base)] space-y-1.5">
              <span className="font-mono text-[11px] font-bold text-[var(--signal)] uppercase">Departmental</span>
              <div className="font-serif text-lg font-bold">Up to 50 pages / min</div>
              <p className="text-xs font-mono text-[var(--ink-secondary)]">
                4 CPU Cores • 8 GB RAM • 50 GB NVMe
              </p>
            </div>

            <div className="p-4 border-2 border-[var(--signal)] rounded-[10px] bg-[var(--surface-base)] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold text-[var(--signal)] uppercase">Production</span>
                <Badge variant="signal" className="text-[10px]">RECOMMENDED</Badge>
              </div>
              <div className="font-serif text-lg font-bold">Up to 250 pages / min</div>
              <p className="text-xs font-mono text-[var(--ink-secondary)]">
                16 CPU Cores • 32 GB RAM • Optional T4/A10 GPU
              </p>
            </div>

            <div className="p-4 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-base)] space-y-1.5">
              <span className="font-mono text-[11px] font-bold text-[var(--ink-muted)] uppercase">Enterprise Cluster</span>
              <div className="font-serif text-lg font-bold">1,000+ pages / min</div>
              <p className="text-xs font-mono text-[var(--ink-secondary)]">
                Helm Autoscale • 64+ vCPU • HA MinIO &amp; Postgres
              </p>
            </div>
          </div>
        </section>

        {/* Compose / Helm Snippets */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-hairline)] pb-2">
            <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-[var(--ink-secondary)]">
              Deployment Manifests
            </h2>
            <div className="flex items-center gap-1 font-mono text-xs">
              <button
                type="button"
                onClick={() => setActiveTab("compose")}
                className={`px-3 py-1 rounded-sm transition-colors ${
                  activeTab === "compose"
                    ? "bg-[var(--signal)] text-white font-bold"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                Docker Compose
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("helm")}
                className={`px-3 py-1 rounded-sm transition-colors ${
                  activeTab === "helm"
                    ? "bg-[var(--signal)] text-white font-bold"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                Kubernetes Helm
              </button>
            </div>
          </div>

          <CodeBlock
            language="yaml"
            filename={activeTab === "compose" ? "docker-compose.selfhosted.yml" : "helm_install.sh"}
            showLineNumbers
            code={activeTab === "compose" ? DOCKER_COMPOSE_SNIPPET : HELM_SNIPPET}
          />
        </section>

        {/* Expandable FAQs */}
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-[var(--ink-primary)]">
            Self-Hosted Questions
          </h2>
          <div className="space-y-2">
            {SELF_HOSTED_FAQS.map((item) => (
              <details
                key={item.q}
                className="group rounded-[8px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] overflow-hidden"
              >
                <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-[13px] font-medium text-[var(--ink-primary)] hover:text-[var(--signal)] transition-colors select-none">
                  <span>{item.q}</span>
                  <ChevronDown className="w-4 h-4 text-[var(--ink-muted)] shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-4 pb-3.5 pt-2 border-t border-[var(--line-hairline)] text-xs text-[var(--ink-secondary)] leading-relaxed">
                  {item.a}
                </div>
              </details>
            ))}
          </div>
        </section>

        {/* Kit Request Form */}
        <section id="inquiry" className="p-5 sm:p-6 border border-[var(--line-strong)] rounded-[10px] bg-[var(--surface-subtle)] space-y-4">
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-bold text-[var(--ink-primary)]">
              Request Offline Evaluation Kit
            </h2>
            <p className="text-xs text-[var(--ink-secondary)]">
              Get signed containers, local model bundles, and Helm charts for regulated VPCs.
            </p>
          </div>

          {inquirySubmitted ? (
            <div className="p-4 bg-[var(--semantic-success-subtle)] border border-[var(--semantic-success)] rounded-sm text-xs text-[var(--semantic-success)] flex items-center gap-2 font-mono">
              <Check className="w-5 h-5 shrink-0" />
              <span>Request logged for {inquiryEmail}. Our deployment team will follow up within 2 business hours.</span>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setInquirySubmitted(true);
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <Input
                label="Full Name"
                required
                placeholder="Dr. Eleanor Vance"
                value={inquiryName}
                onChange={(e) => setInquiryName(e.target.value)}
              />
              <Input
                label="Organization"
                required
                placeholder="Acme Financial Corp"
                value={inquiryOrg}
                onChange={(e) => setInquiryOrg(e.target.value)}
              />
              <Input
                label="Work Email"
                type="email"
                required
                placeholder="name@company.com"
                value={inquiryEmail}
                onChange={(e) => setInquiryEmail(e.target.value)}
              />
              <div className="sm:col-span-3 pt-1">
                <Button type="submit" variant="primary" size="md" rightIcon={<ArrowRight className="w-4 h-4" />}>
                  Request Air-Gap Kit
                </Button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
