// Builds overview/index.md: one row per day with links to that day's scrape results
// (jobs/YYYY-MM-DD.md), the daily run's report (overview/reports/) and the copy of
// job_leads.md saved after that run (overview/leads/). Everything here is git-ignored.
// Run: bun run overview (fetch-jobs and the daily workflow run it too).

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const DIR = "overview";
const DAY = /^(\d{4}-\d{2}-\d{2})\.md$/;

const days = (dir: string) => (existsSync(dir) ? readdirSync(dir).map((f) => f.match(DAY)?.[1]).filter(Boolean) as string[] : []);
const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const sum = (text: string, label: string) =>
  [...text.matchAll(new RegExp(`${label}: (\\d+)`, "g"))].reduce((n, m) => n + Number(m[1]), 0);

export function buildOverview(): string {
  mkdirSync(`${DIR}/reports`, { recursive: true });
  mkdirSync(`${DIR}/leads`, { recursive: true });
  const all = [...new Set([...days("jobs"), ...days(`${DIR}/reports`), ...days(`${DIR}/leads`)])].sort().reverse();

  const rows = all.map((d) => {
    const scrape = read(`jobs/${d}.md`);
    const report = read(`${DIR}/reports/${d}.md`);
    const top = report.match(/^\s*1\.\s+(\d)\s+–\s+([^,–(]+)/m);
    return [
      d,
      scrape ? `[${sum(scrape, "Kept")} candidates](../jobs/${d}.md)` : "–",
      report ? `[report](reports/${d}.md)` : "–",
      report.match(/Saved: (\d+)/)?.[1] ?? "–",
      top ? `${top[1]} – ${top[2].trim()}` : "–",
      existsSync(`${DIR}/leads/${d}.md`) ? `[job_leads.md](leads/${d}.md)` : "–",
    ];
  });

  const text = [
    "# Daily overview",
    "",
    "One row per day, newest first. **Scrape** = unverified candidates from the morning scrape. **Report** = the daily Claude run's check of those ads. **Leads** = copy of `job_leads.md` right after that run. The current leads list is always [../job_leads.md](../job_leads.md).",
    "",
    "Rebuilt by `bun run overview`. Don't edit this file; write notes in `job_leads.md`.",
    "",
    "| Date | Scrape | Report | Saved | Top lead | Leads |",
    "|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.join(" | ")} |`),
    "",
  ].join("\n");
  writeFileSync(`${DIR}/index.md`, text);
  return `${DIR}/index.md (${rows.length} days)`;
}

if (import.meta.main) console.log(`Wrote ${buildOverview()}`);
