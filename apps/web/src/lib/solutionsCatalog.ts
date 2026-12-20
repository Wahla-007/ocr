export interface SolutionFaq {
  question: string;
  answer: string;
}

export interface SolutionSpec {
  slug: string;
  shortTitle: string;
  title: string;
  metaDescription: string;
  keywords: string[];
  h1: string;
  categoryLabel: string;
  definitionQuestion: string;
  directAnswer: string;
  howItWorksSteps: { name: string; text: string }[];
  extractedFields: string[];
  validationRule: string;
  sampleJson: string;
  curlExample: string;
  faqs: SolutionFaq[];
}

export const SOLUTIONS_CATALOG: SolutionSpec[] = [
  {
    slug: "invoice-ocr",
    shortTitle: "Invoice OCR API",
    title: "Invoice OCR API — Extract PDF Invoices to JSON & Line Items",
    metaDescription:
      "Extract invoice numbers, vendor VAT/tax IDs, dates, line items, and totals from multi-page PDF and scanned invoices into validated JSON with bounding boxes.",
    keywords: [
      "invoice OCR API",
      "PDF invoice to JSON",
      "extract invoice line items",
      "accounts payable OCR",
      "automated invoice parsing",
    ],
    h1: "Invoice OCR API & Zero-Template PDF-to-JSON Extraction",
    categoryLabel: "AP Automation // Schema v1",
    definitionQuestion: "What does OpenOCR Invoice Extraction extract?",
    directAnswer:
      "OpenOCR Invoice OCR automatically parses commercial PDFs and photographed vendor bills into typed JSON containing supplier identity, invoice number, issue and due dates, tax IDs, currency, every table line item, and subtotal-to-total reconciliation with normalized bounding boxes—without requiring vendor templates.",
    howItWorksSteps: [
      {
        name: "Auto-orient and rasterize every invoice page",
        text: "OpenOCR normalizes tilted phone scans and renders multi-page invoice PDFs in memory without GPU dependencies.",
      },
      {
        name: "Classify layout and extract line-item tables",
        text: "The two-stage vision pipeline extracts vendor headers, PO numbers, line descriptions, unit prices, and tax rows across multi-page chunks.",
      },
      {
        name: "Reconcile invoice arithmetic deterministically",
        text: "Built-in validators cross-check line-item sums against subtotal, tax, shipping, discount, and grand total alongside chronological due dates.",
      },
    ],
    extractedFields: [
      "invoice_number",
      "issue_date",
      "due_date",
      "customer_po_number",
      "vendor_name",
      "vendor_vat_id",
      "customer_name",
      "subtotal",
      "tax_amount",
      "discount_amount",
      "total_amount",
      "currency",
      "line_items[]",
    ],
    validationRule: "subtotal + tax_amount + shipping_amount - discount_amount = total_amount (±0.01)",
    sampleJson: `{
  "doc_type": "invoice",
  "quality_score": 0.99,
  "fields": {
    "invoice_number": "INV-2026-0042",
    "vendor_name": "Northstar Studio LLC",
    "issue_date": "2026-12-01",
    "due_date": "2026-12-31",
    "currency": "USD",
    "subtotal": 1250.0,
    "tax_amount": 125.0,
    "total_amount": 1375.0,
    "line_items": [
      { "description": "API Infrastructure Audit", "quantity": 1, "unit_price": 1250.0, "amount": 1250.0 }
    ]
  }
}`,
    curlExample: `curl -X POST https://openocr.pro/v1/extract \\
  -H "Authorization: Bearer ocr_live_your_api_key" \\
  -F "file=@vendor_invoice.pdf" \\
  -F "output_format=json"`,
    faqs: [
      {
        question: "Do I need to configure templates for new vendor invoice layouts?",
        answer:
          "No. OpenOCR uses zero-template classification and structured schema extraction, so invoices from unfamiliar vendors work immediately on the first upload.",
      },
      {
        question: "Does OpenOCR extract line items spanning multiple invoice pages?",
        answer:
          "Yes. Multi-page invoices are processed in ordered page chunks with deterministic concatenation of line_items arrays and reconciliation of final summary totals.",
      },
      {
        question: "How does OpenOCR catch OCR misreads on invoice totals?",
        answer:
          "A deterministic validator checks line-item sums against subtotal and validates subtotal + tax + shipping - discount against total_amount, flagging any variance.",
      },
    ],
  },
  {
    slug: "bank-statement-ocr",
    shortTitle: "Bank Statement OCR",
    title: "Bank Statement OCR — PDF to CSV, JSON & Balance Reconciliation",
    metaDescription:
      "Convert multi-page PDF bank statements into clean CSV tables and reconciled JSON ledgers with opening balance, deposits, withdrawals, IBAN, and transaction rows.",
    keywords: [
      "bank statement OCR",
      "convert PDF bank statement to CSV",
      "bank statement to JSON API",
      "financial statement parser",
      "multi-page bank ledger OCR",
    ],
    h1: "Bank Statement OCR with Multi-Page Ledger Reconciliation",
    categoryLabel: "Underwriting & FinOps // Schema v1",
    definitionQuestion: "How does OpenOCR process multi-page bank statements?",
    directAnswer:
      "OpenOCR converts multi-page digital or scanned PDF bank statements into chronological transaction rows, CSV tables, and structured JSON. Across every page chunk, it preserves opening balance, aggregates deposits and withdrawals, reconciles opening + deposits - withdrawals against closing balance, and flags mismatches.",
    howItWorksSteps: [
      {
        name: "Ingest full multi-page PDF ledger",
        text: "All pages up to your plan limit (500 pages/doc on Developer/Pro) are rasterized and sequenced accurately.",
      },
      {
        name: "Extract account metadata and every transaction row",
        text: "Captures bank name, account holder, IBAN/routing number, currency, date, description, debit, credit, and running balance.",
      },
      {
        name: "Verify opening-to-closing balance math across chunks",
        text: "Multi-chunk reconciliation sums page deposits and withdrawals cleanly and checks opening + deposits - withdrawals = closing_balance.",
      },
    ],
    extractedFields: [
      "bank_name",
      "account_holder",
      "account_number",
      "iban",
      "routing_number",
      "statement_period",
      "currency",
      "opening_balance",
      "total_deposits",
      "total_withdrawals",
      "closing_balance",
      "transactions[]",
    ],
    validationRule: "opening_balance + total_deposits - total_withdrawals = closing_balance (±0.02)",
    sampleJson: `{
  "doc_type": "bank_statement",
  "fields": {
    "bank_name": "First Commercial Bank",
    "currency": "USD",
    "opening_balance": 13634.53,
    "total_deposits": 791999.0,
    "total_withdrawals": 705946.0,
    "closing_balance": 99687.53,
    "transactions_count": 66
  }
}`,
    curlExample: `curl -X POST https://openocr.pro/v1/extract \\
  -H "Authorization: Bearer ocr_live_your_api_key" \\
  -F "file=@statement_7pages.pdf" \\
  -F "output_format=json"`,
    faqs: [
      {
        question: "Can OpenOCR export bank statement tables directly to CSV?",
        answer:
          "Yes. Every extracted statement generates structured Markdown and downloadable CSV transaction tables alongside JSON in both Light Table Studio and the API.",
      },
      {
        question: "How are 10+ page bank statements reconciled across pages?",
        answer:
          "OpenOCR chunks pages cleanly, concatenates transactions in chronological page order, retains the opening balance from chunk 1 and closing balance from the final chunk, and reconciles flow totals mathematically.",
      },
      {
        question: "Is sensitive bank statement data stored or trained on?",
        answer:
          "No. Raw document bytes are never written to telemetry logs, and self-hosted Docker mode runs completely air-gapped inside your private VPC.",
      },
    ],
  },
  {
    slug: "receipt-ocr",
    shortTitle: "Receipt OCR API",
    title: "Receipt OCR API — Parse POS Receipts, Tax & Expense Line Items",
    metaDescription:
      "Turn crumpled retail, restaurant, and fuel receipts into structured expense JSON with merchant name, timestamp, subtotal, tax, tip, payment method, and line items.",
    keywords: [
      "receipt OCR API",
      "expense receipt scanner API",
      "POS receipt to JSON",
      "thermal receipt OCR",
      "receipt parser online",
    ],
    h1: "Receipt OCR API for Expense & Reimbursement Automation",
    categoryLabel: "Expense Intelligence // Schema v1",
    definitionQuestion: "How accurate is OpenOCR on mobile photos of thermal receipts?",
    directAnswer:
      "OpenOCR handles mobile camera perspective tilt, low-contrast thermal paper, and dense itemized POS layouts. It automatically rotates tilted images, extracts merchant metadata, line items, subtotal, tax, tip, and total paid, and validates subtotal + tax + tip against total_amount.",
    howItWorksSteps: [
      {
        name: "Auto-correct orientation and contrast",
        text: "Sideways or upside-down receipt captures are rotated before OCR and vision parsing.",
      },
      {
        name: "Extract merchant header and itemized purchases",
        text: "Identifies store name, location, date/time, card last-4 digits, and each purchased item with price.",
      },
      {
        name: "Validate receipt math automatically",
        text: "Checks subtotal + tax_amount + tip_amount against total_amount to flag faded or clipped totals.",
      },
    ],
    extractedFields: [
      "merchant_name",
      "merchant_address",
      "transaction_date",
      "transaction_time",
      "receipt_number",
      "payment_method",
      "subtotal",
      "tax_amount",
      "tip_amount",
      "total_amount",
      "currency",
      "line_items[]",
    ],
    validationRule: "subtotal + tax_amount + tip_amount = total_amount (±0.01)",
    sampleJson: `{
  "doc_type": "receipt",
  "fields": {
    "merchant_name": "Metro Market #849",
    "transaction_date": "2026-12-18",
    "subtotal": 32.81,
    "tax_amount": 3.28,
    "total_amount": 36.09,
    "currency": "USD"
  }
}`,
    curlExample: `curl -X POST https://openocr.pro/v1/extract \\
  -H "Authorization: Bearer ocr_live_your_api_key" \\
  -F "file=@coffee_receipt.jpg" \\
  -F "output_format=json"`,
    faqs: [
      {
        question: "What image formats are supported for receipt uploads?",
        answer:
          "OpenOCR accepts JPEG, PNG, WEBP, TIFF, and PDF files up to 100 MB, as well as instant clipboard screenshot pasting in Light Table Studio.",
      },
      {
        question: "Does OpenOCR validate tax and tip math on receipts?",
        answer:
          "Yes. Every receipt extraction runs deterministic reconciliation verifying subtotal + tax + tip against total_amount.",
      },
    ],
  },
  {
    slug: "passport-mrz-ocr",
    shortTitle: "Passport MRZ OCR",
    title: "Passport MRZ OCR API — ICAO 9303 Extraction & Check Digits",
    metaDescription:
      "Extract passport number, nationality, full name, date of birth, expiry date, and TD3 MRZ lines with deterministic ICAO 9303 check-digit verification.",
    keywords: [
      "passport MRZ OCR",
      "ICAO 9303 parser",
      "passport scanner API",
      "KYC passport OCR",
      "travel document OCR",
    ],
    h1: "Passport OCR & Deterministic ICAO 9303 MRZ Verification",
    categoryLabel: "KYC & Identity // Schema v1",
    definitionQuestion: "How does OpenOCR verify passport OCR accuracy?",
    directAnswer:
      "OpenOCR reads both the visual inspection zone (VIZ) and bottom Machine Readable Zone (MRZ) of TD3 passports, then computes ICAO Doc 9303 weighted modulus-10 check digits for passport number, birth date, expiry date, and composite checksums to guarantee zero character-substitution errors.",
    howItWorksSteps: [
      {
        name: "Extract VIZ fields and MRZ lines 1 & 2",
        text: "Parses surname, given names, country code, passport number, birth/expiry dates, and 44-character TD3 MRZ strings.",
      },
      {
        name: "Compute ICAO Doc 9303 check digits",
        text: "Applies weights [7, 3, 1] modulo 10 against document number, DOB, expiry, and composite MRZ check fields.",
      },
      {
        name: "Return verified KYC JSON + bounding boxes",
        text: "Outputs structured fields with per-field confidence and coordinate boxes for compliance audit review.",
      },
    ],
    extractedFields: [
      "passport_number",
      "country_code",
      "full_name",
      "surname",
      "given_names",
      "nationality",
      "date_of_birth",
      "sex",
      "expiry_date",
      "mrz_line_1",
      "mrz_line_2",
    ],
    validationRule: "ICAO 9303 Mod-10 check digits (weights 7, 3, 1) on doc no, DOB, expiry & composite",
    sampleJson: `{
  "doc_type": "passport",
  "validation": { "is_valid": true, "checks": [] },
  "fields": {
    "passport_number": "P12345678",
    "country_code": "GBR",
    "full_name": "JANE DOE",
    "date_of_birth": "1992-05-14",
    "expiry_date": "2031-05-14"
  }
}`,
    curlExample: `curl -X POST https://openocr.pro/v1/extract \\
  -H "Authorization: Bearer ocr_live_your_api_key" \\
  -F "file=@passport_scan.png" \\
  -F "output_format=json"`,
    faqs: [
      {
        question: "Why are ICAO check digits important in passport OCR?",
        answer:
          "Single-character OCR confusions like 0 vs O or 1 vs I fail the ICAO weighted Mod-10 checksum, giving your KYC workflow a deterministic mathematical proof of correctness.",
      },
      {
        question: "Can OpenOCR process passports on-premises for strict data residency?",
        answer:
          "Yes. Self-hosted OpenOCR deploys via Docker Compose inside your own VPC or air-gapped network with zero external data transfer.",
      },
    ],
  },
  {
    slug: "pdf-to-markdown-ocr",
    shortTitle: "PDF to Markdown OCR",
    title: "Multi-Page PDF to Markdown & Structured Tables OCR for AI & RAG",
    metaDescription:
      "Convert scanned or digital multi-page PDFs, research papers, reports, and contracts into clean page-by-page Markdown, JSON key points, and CSV tables.",
    keywords: [
      "PDF to Markdown OCR",
      "AI PDF parser for RAG",
      "extract tables from PDF",
      "multi-page PDF OCR online",
      "document to markdown API",
    ],
    h1: "Multi-Page PDF to Clean Markdown & Structured Tables for RAG",
    categoryLabel: "RAG & Knowledge Engineering // Schema v1",
    definitionQuestion: "Why use OpenOCR instead of naive PDF text extraction for RAG?",
    directAnswer:
      "Naive PDF extractors scramble multi-column layouts, flatten tables into unreadable strings, and fail completely on scanned PDFs. OpenOCR preserves heading hierarchy, converts complex tables into valid GitHub-Flavored Markdown and CSV, and extracts every single page cleanly for LLM ingestion and RAG pipelines.",
    howItWorksSteps: [
      {
        name: "Inspect PDF layers and rasterize all pages",
        text: "Combines digital PDF word coordinates with high-DPI rasterization so mixed text + scanned PDFs work seamlessly.",
      },
      {
        name: "Chunk multi-page documents for complete coverage",
        text: "Splits long reports into bounded multi-page chunks, preserving page-indexed headings, summaries, key points, and Markdown tables.",
      },
      {
        name: "Export Markdown, plain text, CSV, or JSON",
        text: "Download or copy page-ordered Markdown or structured JSON directly from the API or Light Table workspace.",
      },
    ],
    extractedFields: [
      "title",
      "summary",
      "page_contents[{page, heading, markdown}]",
      "key_points[]",
      "tables[{page, title, rows, markdown}]",
      "additional_fields[]",
    ],
    validationRule: "Deterministic page ordering & digital text-layer fallback guarantee 100% page coverage",
    sampleJson: `{
  "doc_type": "document",
  "page_count": 7,
  "markdown": "# Technical Report\\n\\n## Page 1 — Executive Overview\\n...",
  "tables": [
    { "page": 3, "rows": [["Metric", "Value"], ["Latency", "1.4s"]] }
  ]
}`,
    curlExample: `curl -X POST https://openocr.pro/v1/extract \\
  -H "Authorization: Bearer ocr_live_your_api_key" \\
  -F "file=@technical_report.pdf" \\
  -F "output_format=markdown"`,
    faqs: [
      {
        question: "Does OpenOCR handle PDFs where page 1 is text and pages 2–7 are scanned images?",
        answer:
          "Yes. OpenOCR rasterizes and runs vision understanding across all pages up to 500 pages per document while snapping coordinates against digital PDF text layers where available.",
      },
      {
        question: "How are tables returned in PDF-to-Markdown output?",
        answer:
          "Each table is emitted as both structured 2D row arrays in JSON, formatted GitHub-Flavored Markdown tables, and copy-ready CSV in the UI.",
      },
    ],
  },
  {
    slug: "id-card-ocr",
    shortTitle: "ID & Licence OCR",
    title: "National ID Card & Driver's Licence OCR API",
    metaDescription:
      "Extract full name, document number, date of birth, issue/expiry dates, address, and licence classes from national ID cards and driver's licences into JSON.",
    keywords: [
      "ID card OCR API",
      "drivers licence OCR",
      "KYC identity verification OCR",
      "national ID to JSON",
    ],
    h1: "National ID Card & Driver's Licence OCR Extraction API",
    categoryLabel: "Identity & Onboarding // Schema v1",
    definitionQuestion: "What fields does OpenOCR extract from ID cards and driver's licences?",
    directAnswer:
      "OpenOCR auto-distinguishes between national ID cards and driver's licences without pre-tagging, returning full legal name, document or licence number, date of birth, issuing authority, residential address, licence class/endorsements, issue/expiry dates, and pixel bounding boxes.",
    howItWorksSteps: [
      {
        name: "Auto-detect identity document category",
        text: "Classifies whether an upload is an ID card, driver's licence, or passport automatically.",
      },
      {
        name: "Extract normalized identity attributes",
        text: "Standardizes dates, names, issuing state/country, and licence classes into typed JSON.",
      },
      {
        name: "Check chronological validity & highlight bounding boxes",
        text: "Validates issue vs expiry dates and attaches Light Table coordinates for manual compliance sign-off.",
      },
    ],
    extractedFields: [
      "full_name",
      "document_number",
      "licence_number",
      "date_of_birth",
      "issue_date",
      "expiry_date",
      "issuing_country",
      "address",
      "licence_class",
    ],
    validationRule: "Chronological date validation (issue_date <= expiry_date & birth_date sanity checks)",
    sampleJson: `{
  "doc_type": "driving_licence",
  "fields": {
    "full_name": "ALEX MERCER",
    "licence_number": "DL-9948210",
    "date_of_birth": "1990-08-22",
    "expiry_date": "2030-08-22"
  }
}`,
    curlExample: `curl -X POST https://openocr.pro/v1/extract \\
  -H "Authorization: Bearer ocr_live_your_api_key" \\
  -F "file=@drivers_licence.jpg" \\
  -F "output_format=json"`,
    faqs: [
      {
        question: "Do I need separate API endpoints for ID cards, passports, and driver's licences?",
        answer:
          "No. A single POST /v1/extract call automatically detects the identity document type and routes to the matching schema.",
      },
    ],
  },
];

export function getSolutionBySlug(slug: string): SolutionSpec | undefined {
  return SOLUTIONS_CATALOG.find((s) => s.slug === slug);
}
