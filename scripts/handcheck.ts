// Adds career pages the scrape keeps failing to read to the "Check by hand" list at the top of
// job_leads.md, so the user checks them manually. Only adds rows, never changes or removes one.
// Blocked (HTTP 401/403/429, certificate errors): after 2 days with the error in the last 14 days.
// Other errors (timeouts, 5xx, parse errors): after 3 days. Personio boards that are offline
// (no open jobs) are not failures and are not added.
// Run: bun run handcheck (bun run word runs it too)

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import config from "../scrape.config.json";
import type { Company } from "./companies";

const LEADS_FILE = "job_leads.md";
type Failure = { name: string; ats: string; id: string; error: string; days: Set<string> };

export function failures(dayFiles: { day: string; text: string }[]): Failure[] {
  const out = new Map<string, Failure>();
  for (const { day, text } of dayFiles) {
    for (const m of text.matchAll(/^- Career page (.+?) \(([a-z]+)\/([^)]+)\): (.+)$/gm)) {
      const [, name, ats, id, error] = m;
      const f = out.get(name) ?? { name, ats, id, error, days: new Set<string>() };
      f.days.add(day);
      f.error = error;
      out.set(name, f);
    }
  }
  return [...out.values()];
}

const blocked = (e: string) => /HTTP (401|403|429)|certificate/i.test(e);
export const due = (f: Failure) => f.days.size >= (blocked(f.error) ? 2 : 3);

function careerUrl(f: Failure): string {
  const all = [...(config.watchCompanies as Company[]), ...(existsSync("jobs/discovered-companies.json") ? JSON.parse(readFileSync("jobs/discovered-companies.json", "utf8")) : [])] as Company[];
  const c = all.find((x) => x.name === f.name || (x.ats === f.ats && x.id === f.id));
  if (c?.url) return c.url;
  const id = c?.id ?? f.id;
  switch (f.ats) {
    case "ashby": return `https://jobs.ashbyhq.com/${id}`;
    case "personio": return `https://${id}.jobs.personio.de/`;
    case "greenhouse": return `https://job-boards.greenhouse.io/${id}`;
    case "lever": return `https://jobs.lever.co/${id}`;
    case "recruitee": return `https://${id}.recruitee.com/`;
    case "bamboohr": return `https://${id}.bamboohr.com/careers`;
    case "rippling": return `https://ats.rippling.com/${id}/jobs`;
    case "join": return `https://join.com/companies/${id}`;
    case "workday": return c?.host && c?.site ? `https://${c.host}/${c.site}` : `https://${id}.myworkdayjobs.com/`;
    default: return f.id.startsWith("http") ? f.id : `https://${f.id}`;
  }
}

const reason = (e: string) =>
  /HTTP 403|HTTP 401/.test(e) ? "blocks automated access (403)" : /HTTP 429/.test(e) ? "rate-limits automated access (429)" :
  /certificate/i.test(e) ? "site certificate error" : `keeps failing (${e.slice(0, 40)})`;

export function addRows(leadsText: string, rows: string[]): string {
  const lines = leadsText.split(/\r?\n/);
  const nl = leadsText.includes("\r\n") ? "\r\n" : "\n";
  const head = lines.findIndex((l) => /^\|\s*Company\s*\|\s*Where to look\s*\|/.test(l));
  if (head < 0) return leadsText;
  let end = head + 2;
  while (end < lines.length && lines[end].trim().startsWith("|")) end++;
  lines.splice(end, 0, ...rows);
  return lines.join(nl);
}

export function updateHandCheck(today = new Date().toLocaleDateString("sv-SE")): string[] {
  if (!existsSync(LEADS_FILE) || !existsSync("jobs")) return [];
  const since = new Date(Date.now() - 14 * 86_400_000).toLocaleDateString("sv-SE");
  const dayFiles = readdirSync("jobs")
    .map((f) => f.match(/^(\d{4}-\d{2}-\d{2})\.md$/)?.[1])
    .filter((d): d is string => !!d && d >= since)
    .map((day) => ({ day, text: readFileSync(`jobs/${day}.md`, "utf8") }));
  const text = readFileSync(LEADS_FILE, "utf8");
  const listed = text.split(/\r?\n/).filter((l) => l.startsWith("| ")).map((l) => l.split("|")[1].trim().toLowerCase());
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöü]+/g, "");
  const fresh = failures(dayFiles).filter(due).filter((f) => !listed.some((n) => norm(n) === norm(f.name) || norm(n).startsWith(norm(f.name)) || norm(f.name).startsWith(norm(n))));
  if (!fresh.length) return [];
  const rows = fresh.map((f) => `| ${f.name} | [Karriereseite](${careerUrl(f)}) | ${reason(f.error)} since ${[...f.days].sort()[0]}; still tried daily (added automatically ${today}) |`);
  writeFileSync(LEADS_FILE, addRows(text, rows));
  return fresh.map((f) => f.name);
}

if (import.meta.main) {
  const added = updateHandCheck();
  console.log(added.length ? `Added to "Check by hand": ${added.join(", ")}` : `"Check by hand": nothing new.`);
}
