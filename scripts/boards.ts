// Remote job boards read directly every day through their public feeds (no key, no
// SerpApi credits). Each reader returns Google-Jobs-shaped results so the same filter
// applies. Boards that ask for it (Remote OK, Jobicy, Remotive) are credited by name in
// the "Via" column, and every link goes to the board's own ad.

import type { Job } from "./filter";

export type BoardConfig = {
  enabled: string[];
  himalayasQueries: string[];
  goodjobsQueries: string[];
  arbeitnowPages: number;
};

const UA = { "user-agent": "job-hunt-agent (personal job search)" };

async function get(url: string, as: "json" | "text" = "json"): Promise<any> {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return as === "json" ? res.json() : res.text();
}

const decode = (s = "") =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
// Plain text for the filter (remote and country checks); long ads are cut.
export const plain = (html = "") => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 6000);
const day = (d?: string | number) => {
  if (d === undefined || d === "") return undefined;
  const t = new Date(typeof d === "number" && d < 1e12 ? d * 1000 : d);
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString().slice(0, 10);
};
const hours = (s = "") => (/part[- ]?time|teilzeit/i.test(s) ? "Teilzeit" : /full[- ]?time|vollzeit/i.test(s) ? "Vollzeit" : s);
const money = (min?: number, max?: number, cur = "$") => (min || max ? `${cur}${min ?? "?"}–${max ?? "?"}` : undefined);

function job(board: string, id: string | number, o: {
  title: string; company: string; location?: string; description?: string; link: string;
  posted?: string; schedule?: string; salary?: string; remote?: boolean; remoteUnknown?: boolean;
  onlyIn?: string; // the board's own "remote only in these countries" field
}): Job {
  return {
    job_id: `${board.toLowerCase().replace(/\s+/g, "")}:${id}`,
    title: decode(o.title).trim(),
    company_name: decode(o.company).trim(),
    location: o.location || "Remote",
    via: board,
    description: o.description,
    detected_extensions: { work_from_home: o.remote ?? true, posted_at: o.posted, schedule_type: o.schedule, salary: o.salary },
    apply_options: [{ title: board, link: o.link }],
    remoteUnknown: o.remoteUnknown,
    remoteOnlyIn: o.onlyIn,
  };
}

export async function remotive(): Promise<Job[]> {
  const body = await get("https://remotive.com/api/remote-jobs?category=finance");
  return (body.jobs ?? []).map((j: any) => job("Remotive", j.id, {
    title: j.title, company: j.company_name, location: j.candidate_required_location, description: plain(j.description),
    link: j.url, posted: day(j.publication_date), schedule: hours(j.job_type), salary: j.salary || undefined,
  }));
}

export async function remoteOk(): Promise<Job[]> {
  const body: any[] = await get("https://remoteok.com/api");
  return body.filter((j) => j.id && j.position).map((j) => job("Remote OK", j.id, {
    title: j.position, company: j.company, location: j.location, description: plain(j.description),
    link: j.url, posted: day(j.date), salary: money(j.salary_min || undefined, j.salary_max || undefined),
  }));
}

export async function himalayas(queries: string[]): Promise<Job[]> {
  const out: Job[] = [];
  for (const q of queries) {
    const body = await get(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}`);
    for (const j of body.jobs ?? []) {
      out.push(job("Himalayas", j.guid ?? j.applicationLink, {
        title: j.title, company: j.companyName,
        location: j.locationRestrictions?.length ? `Remote (${j.locationRestrictions.join(", ")} only)` : "Remote, worldwide",
        description: plain(`${j.locationRestrictions?.length ? `Remote only in ${j.locationRestrictions.join(", ")}. ` : ""}${j.description ?? j.excerpt}`),
        link: j.applicationLink ?? j.guid, onlyIn: j.locationRestrictions?.join(", "), posted: day(j.pubDate), schedule: hours(j.employmentType),
        salary: money(j.minSalary, j.maxSalary, `${j.currency ?? ""} `),
      }));
    }
  }
  return out;
}

export async function jobicy(): Promise<Job[]> {
  const body = await get("https://jobicy.com/api/v2/remote-jobs?count=50&industry=accounting-finance");
  return (body.jobs ?? []).map((j: any) => job("Jobicy", j.id, {
    title: j.jobTitle, company: j.companyName, location: `Remote (${j.jobGeo})`,
    description: plain(`${/anywhere|worldwide/i.test(j.jobGeo) ? "" : `Remote only in ${j.jobGeo}. `}${j.jobDescription ?? j.jobExcerpt}`),
    link: j.url, onlyIn: j.jobGeo, posted: day(j.pubDate), schedule: hours([j.jobType].flat().join(" ")),
  }));
}

export async function arbeitnow(pages: number): Promise<Job[]> {
  const out: Job[] = [];
  for (let p = 1; p <= pages; p++) {
    const body = await get(`https://www.arbeitnow.com/api/job-board-api?page=${p}`);
    for (const j of body.data ?? []) {
      out.push(job("Arbeitnow", j.slug, {
        title: j.title, company: j.company_name, location: j.location, description: plain(j.description),
        link: j.url, posted: day(j.created_at), schedule: hours((j.job_types ?? []).join(" ")), remote: j.remote === true,
      }));
    }
    if (!body.links?.next) break;
  }
  return out;
}

export async function workingNomads(): Promise<Job[]> {
  const body: any[] = await get("https://www.workingnomads.com/api/exposed_jobs/");
  return body.map((j) => job("Working Nomads", j.url, {
    title: j.title, company: j.company_name, location: j.location ? `Remote (${j.location})` : "Remote",
    description: plain(`${j.location && !/anywhere|worldwide/i.test(j.location) ? `Remote only in ${j.location}. ` : ""}${j.description}`),
    link: j.url, onlyIn: j.location, posted: day(j.pub_date),
  }));
}

// The category feeds return 403, so the full feed is read and filtered like every source.
export async function weWorkRemotely(): Promise<Job[]> {
  const xml: string = await get("https://weworkremotely.com/remote-jobs.rss", "text");
  const tag = (item: string, t: string) => decode(item.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`))?.[1] ?? "").trim();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const [company, ...rest] = tag(item, "title").split(": ");
    const region = tag(item, "region");
    return job("We Work Remotely", tag(item, "guid") || tag(item, "link"), {
      title: rest.join(": ") || company, company: rest.length ? company : "", location: region ? `Remote (${region})` : "Remote",
      description: plain(`${region && !/anywhere/i.test(region) ? `Remote only in ${region}. ` : ""}${tag(item, "description")}`),
      link: tag(item, "link"), onlyIn: region, posted: day(tag(item, "pubDate")), schedule: hours(tag(item, "type")),
    });
  });
}

// goodjobs has no feed; its search page carries each ad's title and company in the card's data.
export function fromGoodjobsHtml(html: string): Job[] {
  const out: Job[] = [];
  for (const m of html.matchAll(/href="(https:\/\/goodjobs\.eu\/jobs\/[^"]+)"[\s\S]{0,400}?cardTracking\(JSON\.parse\('([^']+)'\)/g)) {
    try {
      const data = JSON.parse(m[2].replace(/\\u0022/g, '"').replace(/\\\\/g, "\\").replace(/\\\//g, "/"));
      const j = data.gtmImpression?.job ?? {};
      if (!j.JobPosition) continue;
      out.push(job("goodjobs", j.jobId ?? m[1], {
        title: j.JobPosition, company: j.jobCompanyName ?? "", location: "Germany (goodjobs, work mode not stated)", link: m[1], remote: false, remoteUnknown: true,
      }));
    } catch {}
  }
  return out;
}

export async function goodjobs(queries: string[]): Promise<Job[]> {
  const out: Job[] = [];
  for (const q of queries) out.push(...fromGoodjobsHtml(await get(`https://goodjobs.eu/jobs?search=${encodeURIComponent(q)}`, "text")));
  return out;
}

export const BOARDS: Record<string, (c: BoardConfig) => Promise<Job[]>> = {
  "We Work Remotely": () => weWorkRemotely(),
  "Remote OK": () => remoteOk(),
  Remotive: () => remotive(),
  Himalayas: (c) => himalayas(c.himalayasQueries),
  "Working Nomads": () => workingNomads(),
  Jobicy: () => jobicy(),
  Arbeitnow: (c) => arbeitnow(c.arbeitnowPages),
  goodjobs: (c) => goodjobs(c.goodjobsQueries),
};
