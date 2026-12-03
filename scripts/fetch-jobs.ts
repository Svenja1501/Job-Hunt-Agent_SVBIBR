// Downloads the results of the cloud scrape (GitHub Actions workflow "daily-scrape")
// into jobs/, so the daily workflow can read them. Needs the GitHub CLI (gh) signed in.
// Each run is downloaded once; downloaded run IDs are kept in jobs/downloaded.json.

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOverview } from "./overview";

const JOBS_DIR = "jobs";
const DONE_FILE = `${JOBS_DIR}/downloaded.json`;

function gh(args: string[]): string {
  const r = Bun.spawnSync(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${r.stderr.toString().trim()}`);
  return r.stdout.toString();
}

mkdirSync(JOBS_DIR, { recursive: true });
const done = new Set<number>(existsSync(DONE_FILE) ? JSON.parse(readFileSync(DONE_FILE, "utf8")) : []);

type Run = { databaseId: number; createdAt: string; conclusion: string; status: string };
const runs = (JSON.parse(gh(["run", "list", "--workflow", "daily-scrape.yml", "--limit", "30", "--json", "databaseId,createdAt,conclusion,status"])) as Run[])
  .filter((r) => r.status === "completed" && !done.has(r.databaseId))
  .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

let added = 0;
for (const run of runs) {
  const tmp = mkdtempSync(join(tmpdir(), "scrape-"));
  try {
    gh(["run", "download", String(run.databaseId), "--dir", tmp]);
  } catch {
    // Runs that failed before uploading have no files; still note the failure in the log.
    appendFileSync(`${JOBS_DIR}/scrape.log`, `[cloud run ${run.databaseId} ${run.createdAt}] ${run.conclusion}, no results downloaded\n`);
    done.add(run.databaseId);
    rmSync(tmp, { recursive: true, force: true });
    continue;
  }
  const dir = join(tmp, readdirSync(tmp)[0] ?? "");
  for (const name of readdirSync(dir)) {
    const text = readFileSync(join(dir, name), "utf8");
    if (name === "discovered-companies.json") {
      // The cloud keeps the full list; the newest run's copy replaces the local one.
      writeFileSync(`${JOBS_DIR}/${name}`, text);
    } else if (name === "scrape.log") {
      appendFileSync(`${JOBS_DIR}/scrape.log`, text.endsWith("\n") ? text : `${text}\n`);
    } else if (name.endsWith(".md")) {
      const target = `${JOBS_DIR}/${name}`;
      if (!existsSync(target)) writeFileSync(target, text);
      else if (!readFileSync(target, "utf8").includes(text.trim())) appendFileSync(target, `\n## Cloud run ${run.databaseId}\n\n${text}`);
      added++;
    }
  }
  done.add(run.databaseId);
  rmSync(tmp, { recursive: true, force: true });
}

writeFileSync(DONE_FILE, JSON.stringify([...done], null, 2));
console.log(runs.length ? `Downloaded ${runs.length} cloud run(s), ${added} result file(s) into ${JOBS_DIR}/.` : "No new cloud runs.");
console.log(`Updated ${buildOverview()}`);
