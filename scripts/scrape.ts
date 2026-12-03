// Daily scrape. Sources:
//  1. Google Jobs via SerpApi (config.queries).
//  2. Company career pages (Ashby, Personio, Greenhouse, Lever): the watch list in the
//     config plus companies discovered earlier (jobs/discovered-companies.json).
//  3. Every few days, a Google web search limited to those career sites finds new
//     companies with accounting roles and adds them to the discovered list.
// Applies the profile's hard filters and writes new results to jobs/YYYY-MM-DD.md.
// Never touches job_leads.md. Bun loads SERPAPI_API_KEY from .env; it is never printed.
// Flags: --only-watch (career pages only, no SerpApi), --career-search (force step 3, uses SEARCHAPI_API_KEY).

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import config from "../scrape.config.json";
import { type Company, companyFromUrl, companyKey, fetchCompany, isAccountingRole } from "./companies";
import { BOARDS } from "./boards";
import { fromLinkedinResult } from "./linkedin";
import { catchUpSearches, DONE, outOfSearches, PAUSED, pausedSince, searchesForDay, type Plan, type Planned } from "./serpapi-plan";
import { details, filterJob, jobKey, sameJobKey, type Job } from "./filter";

const JOBS_DIR = "jobs";
const SEEN_FILE = `${JOBS_DIR}/seen.json`;
const DISCOVERED_FILE = `${JOBS_DIR}/discovered-companies.json`;
const onlyWatch = process.argv.includes("--only-watch");
const dayNumber = Math.floor(Date.now() / 86_400_000);
// --career-search forces it (also together with --only-watch, which skips Google Jobs).
const runCareerSearch =
  process.argv.includes("--career-search") || (!onlyWatch && dayNumber % config.careerSiteSearch.everyDays === 0);

const apiKey = process.env.SERPAPI_API_KEY;
if (!apiKey && !onlyWatch) {
  console.error("SERPAPI_API_KEY is missing. Add it to .env (see .env.example).");
  process.exit(1);
}

// watch = a list of every role (career page or job board), filtered to accounting roles first.
type Source = { label: string; watch: boolean; board?: boolean; serp?: boolean; key?: string; country?: string; run: () => Promise<Job[]> };

async function serpapi(params: Record<string, string>, label: string): Promise<any> {
  const query = new URLSearchParams({ ...params, api_key: apiKey! });
  const res = await fetch(`https://serpapi.com/search.json?${query}`);
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  // No results is reported as an error by SerpApi; treat it as an empty result.
  if (body.error && /hasn't returned any results/i.test(body.error)) return {};
  // Never log the request URL: it contains the API key.
  if (!res.ok || body.error) throw new Error(`SerpApi error for ${label}: ${body.error ?? `HTTP ${res.status}`}`);
  return body;
}

type Where = { location: string; hl: string; gl: string };
const germany: Where = { location: config.location, hl: config.language, gl: config.country };

async function search(query: string, where: Where = germany): Promise<Job[]> {
  // Google Jobs has no country code for some places (e.g. Australia): then only the location name is sent.
  const params: Record<string, string> = { engine: "google_jobs", q: query, location: where.location, hl: where.hl };
  if (where.gl) params.gl = where.gl;
  const body = await serpapi(params, `"${query}"`);
  return (body.jobs_results ?? []) as Job[];
}

// Google web search restricted to the career sites, limited to the past week.
async function discoverCompanies(): Promise<{ companies: Company[]; failures: string[] }> {
  const { sites, queries } = config.careerSiteSearch;
  const siteFilter = sites.map((s) => `site:${s}`).join(" OR ");
  const companies: Company[] = [];
  const failures: string[] = [];
  const key = process.env.SEARCHAPI_API_KEY;
  if (!key) return { companies, failures: ["Career-site search skipped: SEARCHAPI_API_KEY is missing"] };
  for (const q of queries) {
    try {
      const params = new URLSearchParams({ engine: "google", q: `${siteFilter} ${q}`, hl: config.language, gl: config.country, num: "30", api_key: key });
      const res = await fetch(`https://www.searchapi.io/api/v1/search?${params}`);
      const body = (await res.json().catch(() => ({}))) as { organic_results?: { link: string }[]; error?: string };
      // Never log the request URL: it contains the API key.
      if (!res.ok || body.error) throw new Error(`SearchAPI error for career-site search "${q}": ${body.error ?? `HTTP ${res.status}`}`);
      for (const r of body.organic_results ?? []) {
        const c = companyFromUrl(r.link);
        if (c) companies.push(c);
      }
    } catch (err) {
      failures.push((err as Error).message);
    }
  }
  return { companies, failures };
}

// Public LinkedIn ads through Google: one query per career-search day, taking turns.
async function linkedinSearch(query: string): Promise<Job[]> {
  const key = process.env.SEARCHAPI_API_KEY;
  if (!key) throw new Error("LinkedIn search skipped: SEARCHAPI_API_KEY is missing");
  const params = new URLSearchParams({ engine: "google", q: `site:linkedin.com/jobs/view ${query}`, hl: config.language, gl: config.country, num: "30", time_period: "last_week", api_key: key });
  const res = await fetch(`https://www.searchapi.io/api/v1/search?${params}`);
  const body = (await res.json().catch(() => ({}))) as { organic_results?: any[]; error?: string };
  // Never log the request URL: it contains the API key.
  if (!res.ok || body.error) throw new Error(`SearchAPI error for LinkedIn search "${query}": ${body.error ?? `HTTP ${res.status}`}`);
  return (body.organic_results ?? []).map(fromLinkedinResult).filter(Boolean) as Job[];
}

// SearchAPI credits don't renew on the current plan, so the report shows what is left.
async function searchapiCredits(): Promise<number | undefined> {
  const key = process.env.SEARCHAPI_API_KEY;
  if (!key) return undefined;
  try {
    const res = await fetch(`https://www.searchapi.io/api/v1/me?${new URLSearchParams({ api_key: key })}`);
    const body = (await res.json()) as { account?: { remaining_credits?: number } };
    return body.account?.remaining_credits;
  } catch {
    return undefined;
  }
}

class BoardOffline extends Error {}

function watchSource(c: Company): Source {
  return {
    label: `${c.name} (${c.ats})`,
    watch: true,
    key: companyKey(c),
    run: async () => {
      try {
        return await fetchCompany(c);
      } catch (err) {
        // A Personio board answers 404 while the company has no open jobs; it comes back when they post again.
        if (c.ats === "personio" && /HTTP 404/.test((err as Error).message)) throw new BoardOffline(c.name);
        throw new Error(`Career page ${c.name} (${c.ats}/${c.id}): ${(err as Error).message}`);
      }
    },
  };
}

const cell = (s: string | undefined) => (s ?? "").replace(/\|/g, "/").replace(/\s+/g, " ").trim();

async function main() {
  mkdirSync(JOBS_DIR, { recursive: true });
  const seen = new Set<string>(existsSync(SEEN_FILE) ? JSON.parse(readFileSync(SEEN_FILE, "utf8")) : []);
  const today = new Date().toLocaleDateString("sv-SE");
  const failures: string[] = [];

  // Watch list = companies in the config + companies discovered on earlier runs.
  const discovered: Company[] = existsSync(DISCOVERED_FILE) ? JSON.parse(readFileSync(DISCOVERED_FILE, "utf8")) : [];
  const watch = new Map<string, Company>();
  for (const c of [...(config.watchCompanies as Company[]), ...discovered]) watch.set(companyKey(c), c);

  const newCompanies: Company[] = [];
  if (runCareerSearch) {
    const result = await discoverCompanies();
    failures.push(...result.failures);
    for (const c of result.companies) {
      if (watch.has(companyKey(c))) continue;
      watch.set(companyKey(c), c);
      newCompanies.push(c);
    }
  }

  // Google Jobs: German and country searches take turns (serpapi-plan.ts). After days without
  // SerpApi searches left, the missed searches are added once the allowance is back.
  const plan = config as unknown as Plan;
  const since = onlyWatch ? undefined : pausedSince(seen, plan);
  const catchUp = since ? catchUpSearches(plan, since, dayNumber) : [];
  const google = (p: Planned): Source => ({ label: p.label, watch: false, serp: true, country: p.country, run: () => search(p.q, p.where) });

  const sources: Source[] = [
    ...(onlyWatch ? [] : searchesForDay(plan, dayNumber).map(google)),
    ...catchUp.map(google),
    // Remote job boards: free, so they also run with --only-watch.
    ...Object.entries(BOARDS)
      .filter(([name]) => config.jobBoards.enabled.includes(name))
      .map(([name, read]) => ({
        label: `Job board ${name}`,
        watch: true,
        board: true,
        run: async () => {
          try { return await read(config.jobBoards); } catch (err) { throw new Error(`Job board ${name}: ${(err as Error).message}`); }
        },
      })),
    ...[...watch.values()].map(watchSource),
  ];
  if (runCareerSearch && config.linkedinSearch.queries.length) {
    const qs = config.linkedinSearch.queries;
    const q = qs[Math.floor(dayNumber / config.careerSiteSearch.everyDays) % qs.length];
    sources.push({ label: `LinkedIn via Google "${q}"`, watch: false, run: () => linkedinSearch(q) });
  }

  let found = 0;
  let duplicates = 0;
  const dropped: Record<string, number> = {};
  const kept: { job: Job; flags: string[]; query: string }[] = [];
  const companiesWithRoles = new Set<string>();

  let sourceFailures = 0;
  const offline: string[] = [];
  let noSearchesLeft = false;
  let serpOk = 0;
  for (const source of sources) {
    let results: Job[];
    // Once SerpApi says the allowance is used up, the other Google Jobs searches are skipped.
    if (source.serp && noSearchesLeft) { sourceFailures++; continue; }
    try {
      results = await source.run();
      if (source.serp) serpOk++;
    } catch (err) {
      if (err instanceof BoardOffline) { offline.push(err.message); continue; }
      if (source.serp && outOfSearches((err as Error).message)) noSearchesLeft = true;
      failures.push((err as Error).message);
      sourceFailures++;
      continue;
    }
    // Career pages list every role the company has; keep only accounting roles.
    if (source.watch) {
      results = results.filter((job) => isAccountingRole(job, config.roleWords));
      if (results.length && source.key) companiesWithRoles.add(source.key);
    }
    for (const job of results) {
      found++;
      const key = jobKey(job);
      const same = sameJobKey(job);
      if (seen.has(key) || seen.has(same)) { duplicates++; continue; }
      seen.add(key);
      seen.add(same);
      const verdict = filterJob(job, config);
      if (verdict.keep && source.country && !verdict.flags.some((f) => f.startsWith("check: remote from Germany"))) {
        verdict.flags.push(`check: remote from Germany allowed? (${source.country} search)`);
      }
      if (verdict.keep) kept.push({ job, flags: verdict.flags, query: source.label });
      else dropped[verdict.reason] = (dropped[verdict.reason] ?? 0) + 1;
    }
  }

  if (sourceFailures + offline.length === sources.length) {
    failures.forEach((f) => console.error(f));
    console.error("All searches failed; nothing written.");
    process.exit(1);
  }

  // Remember newly discovered companies only if they really have accounting roles.
  const added = newCompanies.filter((c) => companiesWithRoles.has(companyKey(c)));
  if (added.length) writeFileSync(DISCOVERED_FILE, JSON.stringify([...discovered, ...added], null, 2));
  // Remember a SerpApi pause, or close it once the missed searches have run.
  let serpLine = "";
  if (noSearchesLeft) {
    if (![...seen].some((k) => k.startsWith(PAUSED))) seen.add(PAUSED + (since ?? today));
    serpLine = `Google Jobs: SerpApi has no searches left this month; the missed searches run once the allowance is back (paused since ${since ?? today}).`;
  } else if (since && serpOk > 0) {
    for (const k of [...seen]) if (k.startsWith(PAUSED)) seen.delete(k);
    seen.add(DONE + since);
    serpLine = `Google Jobs: caught up ${catchUp.length} searches missed since ${since}.`;
  }

  const credits = runCareerSearch ? await searchapiCredits() : undefined;
  const careerLine = runCareerSearch
    ? `Career-site search: ran; new companies on the watch list: ${added.length ? added.map((c) => `${c.id} (${c.ats})`).join(", ") : "none"}`
    : "Career-site search: not today";

  const droppedTotal = Object.values(dropped).reduce((a, b) => a + b, 0);
  const lines = [
    `# Scrape ${today}`,
    "",
    `Sources: ${sources.length} (${sources.filter((s) => !s.watch).length} Google Jobs searches, ${sources.filter((s) => s.board).length} job boards, ${sources.filter((s) => s.watch && !s.board).length} career pages) | Found: ${found} | Already seen: ${duplicates} | Dropped: ${droppedTotal} | Kept: ${kept.length}`,
    "",
    careerLine,
    serpLine,
    credits !== undefined ? `SearchAPI credits left: ${credits}${credits < 20 ? " (running low: career-site and LinkedIn searches stop at 0)" : ""}` : "",
    offline.length ? `Personio boards offline (no open jobs right now): ${offline.join(", ")}` : "",
    droppedTotal ? `Dropped by reason: ${Object.entries(dropped).map(([r, n]) => `${r}: ${n}`).join(", ")}` : "",
    failures.length ? `\nFailed searches:\n${failures.map((f) => `- ${f}`).join("\n")}` : "",
    "",
    "Not yet verified: open each ad before adding it to job_leads.md.",
    "",
    "| Role | Company | Location | Hours | Salary | Posted | Via | Link | Flags |",
    "|---|---|---|---|---|---|---|---|---|",
    ...kept.map(({ job, flags }) => {
      const d = details(job);
      const link = job.apply_options?.[0]?.link ?? job.share_link ?? "";
      return `| ${cell(job.title)} | ${cell(job.company_name)} | ${cell(job.location)} | ${cell(d.hours)} | ${cell(d.salary)} | ${cell(d.posted)} | ${cell(job.via)} | ${link ? `[Ad](${link})` : ""} | ${cell(flags.join("; "))} |`;
    }),
    "",
  ];

  const outFile = `${JOBS_DIR}/${today}.md`;
  const text = lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
  if (!existsSync(outFile)) {
    writeFileSync(outFile, text);
  } else if (kept.length > 0) {
    // A second run on the same day adds a new section instead of overwriting the first.
    const time = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    appendFileSync(outFile, `\n${text.replace(`# Scrape ${today}`, `## Later run ${time}`)}`);
  }
  writeFileSync(SEEN_FILE, JSON.stringify([...seen], null, 2));

  console.log(`[${new Date().toISOString()}] found ${found}, new ${found - duplicates}, kept ${kept.length} -> ${outFile}`);
  failures.forEach((f) => console.error(f));
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
