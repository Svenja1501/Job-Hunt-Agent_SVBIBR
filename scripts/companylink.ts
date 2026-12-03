// A link to the hiring company for the Word tables, from what is known, never guessed:
//  1. "web: <url>" in the lead's Notes (the daily run takes it from the ad or the company's
//     profile on the job board);
//  2. the company's own career board (Personio, Ashby, Greenhouse, …) or own site when the ad
//     link is there rather than on a job board;
//  3. the company's career page from the watch list;
//  4. otherwise a web search for the company name.

import { existsSync, readFileSync } from "node:fs";
import config from "../scrape.config.json";
import type { Company } from "./companies";

export type CompanyLink = { label: "Website" | "Karriereseite" | "suchen"; url: string };

// Job boards and aggregators: their links say nothing about the company's own site.
const JOB_BOARD = /(^|\.)(stepstone|indeed|linkedin|xing|jobleads|jooble|studysmarter|trabajo|jobgether|bebee|jobicy|remoteok|himalayas|weworkremotely|remotive|workingnomads|arbeitnow|goodjobs|freelance|ziprecruiter|glassdoor|builtin|remote|google|jobijoba|stellenanzeigen|monster|careerjet|talent|kununu|jobware|meinestadt|jobbydoo|totaljobs|reed|cv-library|recruit|dice|teal|jobs\.ca|hessen\.jobs|franken\.jobs|9am|jobtensor|homeoffice-minijob|zuhausejobs|remotejobs|dedyn)\./i;
// Career-system boards that belong to one company: the first path part (or subdomain) is the company.
const ATS = /(jobs\.ashbyhq\.com|jobs\.(eu\.)?lever\.co|(job-)?boards(\.eu)?\.greenhouse\.io|ats\.rippling\.com|join\.com\/companies|\.jobs\.personio\.(de|com)|\.recruitee\.com|\.bamboohr\.com|\.myworkdayjobs\.com)/i;

const norm = (s = "") => s.toLowerCase().replace(/\((m|w|d|f|gn)[^)]*\)|\(.*?\)/g, "").replace(/\b(gmbh|ag|se|kg|ltd|inc|e\.?v\.?)\b/g, "").replace(/[^a-z0-9äöüß]+/g, "");

function boardRoot(u: URL): string {
  const parts = u.pathname.split("/").filter(Boolean);
  if (/join\.com/i.test(u.host)) return `${u.origin}/companies/${parts[1] ?? ""}`;
  if (/ashbyhq|lever\.co|greenhouse|rippling/i.test(u.host)) return `${u.origin}/${parts[0] ?? ""}`;
  return u.origin;
}

let watch: Company[] | undefined;
function watchList(): Company[] {
  if (!watch) {
    const discovered = existsSync("jobs/discovered-companies.json") ? JSON.parse(readFileSync("jobs/discovered-companies.json", "utf8")) : [];
    watch = [...(config.watchCompanies as Company[]), ...discovered];
  }
  return watch;
}

export function companyLink(company: string, adUrl = "", notes = ""): CompanyLink {
  const web = notes.match(/\bweb:\s*(https?:\/\/[^\s;|\])]+)/i)?.[1];
  if (web) return { label: "Website", url: web };
  try {
    const u = new URL(adUrl);
    if (ATS.test(u.href)) return { label: "Karriereseite", url: boardRoot(u) };
    if (!JOB_BOARD.test(`${u.host}.`)) return { label: "Website", url: u.origin };
  } catch {}
  const name = norm(company.split(/[;(]/)[0]);
  if (name.length > 2) {
    const c = watchList().find((x) => norm(x.name) === name || norm(x.id) === name);
    if (c?.url) return { label: "Karriereseite", url: c.url };
  }
  const q = company.split(/[;(]/)[0].trim() || company;
  return { label: "suchen", url: `https://www.google.com/search?q=${encodeURIComponent(q)}` };
}
