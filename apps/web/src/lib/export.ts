import { ExtractionResult, ParsedTable } from "./types";

export type ExportExtension = "csv" | "json" | "md" | "txt";

/**
 * Extracts a safe download filename stem from the user's uploaded document/image/sample name,
 * stripping directory segments and the trailing file extension while preserving dots, spaces,
 * underscores, and hyphens in the original name.
 */
export function getExportBaseName(
  rawFileName?: string | null,
  fallbackDocType?: string | null
): string {
  const fallback =
    (fallbackDocType || "extraction")
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_") || "extraction";

  if (!rawFileName || !rawFileName.trim()) {
    return fallback;
  }

  const leafName = rawFileName.trim().split(/[\\/]/).pop() || "";
  const sanitized = leafName.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  const dotIdx = sanitized.lastIndexOf(".");
  const stem = (dotIdx > 0 ? sanitized.slice(0, dotIdx) : sanitized).trim();

  return stem || fallback;
}

/**
 * Builds the final export filename using the original uploaded name plus target extension.
 */
export function buildExportFilename(
  rawFileName: string | null | undefined,
  ext: ExportExtension,
  fallbackDocType?: string | null,
  suffix: string = ""
): string {
  const base = getExportBaseName(rawFileName, fallbackDocType);
  return `${base}${suffix}.${ext}`;
}

export function escapeCsvCell(value: unknown): string {
  const text = String(value ?? "").replace(/\r?\n/g, " ").replace(/"/g, '""');
  return `"${text}"`;
}

export function convertTableToCsv(rows: any[]): string {
  if (!rows || rows.length === 0) return "";
  return rows
    .map((row) => {
      const cells = Array.isArray(row) ? row : Object.values(row || {});
      return cells.map((cell) => escapeCsvCell(cell)).join(",");
    })
    .join("\n");
}

function flattenStructuredObject(
  obj: unknown,
  prefix: string = "",
  out: Array<{ key: string; label: string; value: string; confidence?: number; page?: number }> = []
) {
  if (!obj || typeof obj !== "object") return out;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => flattenStructuredObject(item, `${prefix}[${idx}]`, out));
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const nextKey = prefix ? `${prefix}.${k}` : k;
    if (v === null || v === undefined || v === "") continue;
    if (typeof v === "object") {
      flattenStructuredObject(v, nextKey, out);
    } else {
      const label = nextKey
        .split(/[._]/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
      out.push({ key: nextKey, label, value: String(v) });
    }
  }
  return out;
}

/**
 * Serializes extracted fields, tables, or fallback text into an RFC-4180 CSV document.
 */
export function convertResultToCsv(result: ExtractionResult, normalizedFields: any[] = []): string {
  const lines: string[] = [];

  const fieldsToExport =
    normalizedFields.length > 0
      ? normalizedFields
      : !Array.isArray(result.fields)
      ? flattenStructuredObject(result.fields)
      : [];

  if (fieldsToExport.length > 0) {
    lines.push(["Category", "Field", "Key", "Value", "Confidence", "Page"].map(escapeCsvCell).join(","));
    for (const f of fieldsToExport) {
      const conf =
        typeof f.confidence === "number" ? `${Math.round(f.confidence * 100)}%` : "";
      const page = f.page ?? 1;
      lines.push(
        ["field", f.label || f.key || "", f.key || "", f.value ?? "", conf, page]
          .map(escapeCsvCell)
          .join(",")
      );
    }
  }

  const tables: ParsedTable[] = result.tables || [];
  if (tables.length > 0) {
    tables.forEach((table, tIdx) => {
      if (!table?.rows || table.rows.length === 0) return;
      if (lines.length > 0) {
        lines.push("");
      }
      if (fieldsToExport.length > 0 || tables.length > 1) {
        lines.push(
          [`Table #${tIdx + 1}`, `Page ${table.page || 1}`].map(escapeCsvCell).join(",")
        );
      }
      const tableCsv = convertTableToCsv(table.rows);
      if (tableCsv) {
        lines.push(tableCsv);
      }
    });
  }

  if (lines.length === 0) {
    const rawText = result.text || result.markdown || result.summary || "";
    lines.push(["Line", "Content"].map(escapeCsvCell).join(","));
    rawText
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)
      .forEach((line, idx) => {
        lines.push([idx + 1, line].map(escapeCsvCell).join(","));
      });
  }

  return lines.join("\n");
}
