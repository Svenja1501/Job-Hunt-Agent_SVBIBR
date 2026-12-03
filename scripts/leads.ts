// Reads and writes the leads table in job_leads.md (the table below "Last run:").

import { readFileSync, writeFileSync } from "node:fs";

export const LEADS_FILE = "job_leads.md";
export const COLUMNS = ["Source", "Role", "Company", "Location", "Link", "MatchReason", "Notes", "OutreachStatus"] as const;
export type Lead = Record<(typeof COLUMNS)[number], string> & { line: number };

const HEADER = /^\|\s*Source\s*\|\s*Role\s*\|\s*Company\s*\|/;

export const splitRow = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
export const leadKey = (l: { Company: string; Role: string }) =>
  `${l.Company}|${l.Role}`.toLowerCase().replace(/\((m|w|d|f|gn|all genders)[^)]*\)/g, "").replace(/[^a-z0-9äöüß|]+/g, "");
export const linkOf = (cell: string) => cell.match(/\]\((https?:[^)\s]+)\)/)?.[1] ?? (cell.match(/https?:\S+/)?.[0] ?? "");

export function parseLeads(text: string): Lead[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => HEADER.test(l));
  if (start < 0) return [];
  const out: Lead[] = [];
  for (let i = start + 2; i < lines.length && lines[i].trim().startsWith("|"); i++) {
    const cells = splitRow(lines[i]);
    if (cells.length < COLUMNS.length) continue;
    const lead = { line: i } as Lead;
    COLUMNS.forEach((c, k) => (lead[c] = cells[k]));
    out.push(lead);
  }
  return out;
}

export const readLeads = (file = LEADS_FILE) => parseLeads(readFileSync(file, "utf8"));

// Writes changed Notes/OutreachStatus cells back; every other line stays byte for byte.
export function writeLeads(changed: Lead[], file = LEADS_FILE) {
  const text = readFileSync(file, "utf8");
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  for (const l of changed) {
    const clean = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
    lines[l.line] = `| ${COLUMNS.map((c) => clean(l[c])).join(" | ")} |`;
  }
  writeFileSync(file, lines.join(nl));
}
