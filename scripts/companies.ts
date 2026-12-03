// Reads job ads straight from company career pages (applicant tracking systems with
// public job-board APIs). No API key and no SerpApi searches needed.
// Every ad is mapped to the same Job shape as Google Jobs results.

import type { Job } from "./filter";

export type Ats = "ashby" | "personio" | "greenhouse" | "lever" | "recruitee" | "workday" | "bamboohr" | "rippling" | "join" | "page";
// host/site are only needed for Workday; url only for "page" (a company's own career page).
export type Company = { name: string; ats: Ats; id: string; host?: string; site?: string; url?: string };

const strip = (html = "") => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const hours = (s = "") => (/part|teilzeit/i.test(s) ? "Teilzeit" : /full|vollzeit/i.test(s) ? "Vollzeit" : s);
const day = (s?: string | number) => (s ? new Date(s).toLocaleDateString("sv-SE") : undefined);

async function getJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, headers: { accept: "application/json", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function fromAshby(c: Company, p: any): Job {
  const remote = p.isRemote === true || /remote/i.test(p.workplaceType ?? "");
  return {
    job_id: `ashby:${p.id}`,
    title: p.title,
    company_name: c.name,
    location: p.location,
    via: "Karriereseite (Ashby)",
    description: p.descriptionPlain ?? strip(p.descriptionHtml),
    detected_extensions: { work_from_home: remote, schedule_type: hours(p.employmentType), posted_at: day(p.publishedAt) },
    apply_options: [{ title: c.name, link: p.jobUrl }],
  };
}

export function fromGreenhouse(c: Company, p: any): Job {
  return {
    job_id: `greenhouse:${p.id}`,
    title: p.title,
    company_name: c.name,
    location: p.location?.name,
    via: "Karriereseite (Greenhouse)",
    description: strip(p.content?.replace(/&lt;/g, "<").replace(/&gt;/g, ">")),
    detected_extensions: { posted_at: day(p.updated_at) },
    apply_options: [{ title: c.name, link: p.absolute_url }],
  };
}

export function fromLever(c: Company, p: any): Job {
  return {
    job_id: `lever:${p.id}`,
    title: p.text,
    company_name: c.name,
    location: p.categories?.location,
    via: "Karriereseite (Lever)",
    description: p.descriptionPlain ?? strip(p.description),
    detected_extensions: {
      work_from_home: /remote/i.test(p.workplaceType ?? ""),
      schedule_type: hours(p.categories?.commitment),
      posted_at: day(p.createdAt),
    },
    apply_options: [{ title: c.name, link: p.hostedUrl }],
  };
}

export function fromPersonioXml(c: Company, xml: string): Job[] {
  const tag = (block: string, name: string) => block.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`))?.[1]?.trim();
  return [...xml.matchAll(/<position>([\s\S]*?)<\/position>/g)].map(([, b]) => {
    const id = tag(b, "id");
    return {
      job_id: `personio:${c.id}:${id}`,
      title: tag(b, "name") ?? "",
      company_name: c.name,
      location: tag(b, "office"),
      via: "Karriereseite (Personio)",
      description: strip(b.match(/<jobDescriptions>([\s\S]*?)<\/jobDescriptions>/)?.[1]),
      detected_extensions: { schedule_type: hours(tag(b, "schedule")), posted_at: day(tag(b, "createdAt")) },
      apply_options: [{ title: c.name, link: `https://${c.id}.jobs.personio.de/job/${id}` }],
    };
  });
}

export function fromRecruitee(c: Company, p: any): Job {
  return {
    job_id: `recruitee:${p.id}`,
    title: p.title,
    company_name: c.name,
    location: [p.city, p.country].filter(Boolean).join(", "),
    via: "Karriereseite (Recruitee)",
    description: strip(p.description),
    detected_extensions: {
      work_from_home: p.remote === true,
      schedule_type:
        p.min_hours_per_week && p.max_hours_per_week ? `${p.min_hours_per_week}–${p.max_hours_per_week} h` : hours(p.employment_type_code),
      posted_at: day(p.published_at ?? p.created_at),
    },
    apply_options: [{ title: c.name, link: p.careers_url }],
  };
}

export function fromBamboo(c: Company, p: any): Job {
  const loc = [p.location?.city, p.location?.state, p.location?.country].filter(Boolean).join(", ");
  return {
    job_id: `bamboohr:${c.id}:${p.id}`,
    title: p.jobOpeningName,
    company_name: c.name,
    location: loc,
    via: "Karriereseite (BambooHR)",
    detected_extensions: {
      work_from_home: p.isRemote === true || /remote/i.test(`${p.locationType ?? ""} ${loc}`),
      schedule_type: hours(p.employmentStatusLabel ?? ""),
    },
    apply_options: [{ title: c.name, link: `https://${c.id}.bamboohr.com/careers/${p.id}` }],
  };
}

export function fromRippling(c: Company, p: any): Job {
  const loc = (p.locations ?? []).map((l: any) => l.name).join("; ");
  return {
    job_id: `rippling:${p.id}`,
    title: p.name,
    company_name: c.name,
    location: loc,
    via: "Karriereseite (Rippling)",
    detected_extensions: { work_from_home: /remote/i.test(loc) },
    apply_options: [{ title: c.name, link: p.url }],
  };
}

export function fromWorkday(c: Company, p: any): Job {
  const remote = /remote/i.test(`${p.locationsText ?? ""} ${p.title ?? ""}`);
  return {
    job_id: `workday:${c.host}:${p.externalPath}`,
    title: p.title,
    company_name: c.name,
    location: p.locationsText,
    via: "Karriereseite (Workday)",
    remoteUnknown: !remote,
    detected_extensions: { work_from_home: remote, schedule_type: hours(p.timeType ?? ""), posted_at: p.postedOn },
    apply_options: [{ title: c.name, link: `https://${c.host}/en-US/${c.site}${p.externalPath}` }],
  };
}

// JOIN pages embed their job list as JSON (__NEXT_DATA__); collect every object with a title and an idParam.
export function fromJoinHtml(c: Company, html: string): Job[] {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  const found = new Map<string, any>();
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (typeof n.idParam === "string" && typeof n.title === "string") found.set(n.idParam, n);
    for (const v of Object.values(n)) walk(v);
  };
  walk(JSON.parse(m[1]));
  return [...found.values()].map((p) => {
    const text = JSON.stringify(p);
    return {
      job_id: `join:${p.idParam}`,
      title: p.title,
      company_name: c.name,
      location: p.city?.cityName ?? p.city?.name,
      via: "Karriereseite (JOIN)",
      detected_extensions: {
        work_from_home: /remote|home[- ]?office/i.test(`${p.title} ${text}`),
        schedule_type: hours(p.employmentType?.name ?? ""),
      },
      apply_options: [{ title: c.name, link: `https://join.com/companies/${c.id}/${p.idParam}` }],
    };
  });
}

const JOB_TITLE_HINT =
  /\((m|w|d|f|gn|all genders|mwd|wmd)[^)]*\)|m\/w\/d|w\/m\/d|\b(buchhalter|accountant|manager|specialist|spezialist|sachbearbeiter|referent|mitarbeiter|assistenz|assistant|controller|analyst|consultant|berater|kaufm)/i;

// A company's own career page: read the page and keep links whose text could be a job title.
// Works for plain HTML pages; pages that load their jobs with JavaScript return nothing.
export function fromCareerPageHtml(c: Company, html: string): Job[] {
  const jobs = new Map<string, Job>();
  for (const [, href, inner] of html.matchAll(/<a\b[^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = strip(inner);
    if (text.length < 8 || text.length > 160) continue;
    // Only link texts that read like a job title, not menu items such as "Vereinfache deine Buchhaltung".
    if (!JOB_TITLE_HINT.test(text)) continue;
    let link: string;
    try {
      link = new URL(href.replace(/&amp;/g, "&"), c.url).toString();
    } catch {
      continue;
    }
    const remote = /remote|home[- ]?office|mobil/i.test(text);
    jobs.set(`${text}|${link}`, {
      job_id: `page:${link}`,
      title: text,
      company_name: c.name,
      via: "Karriereseite",
      remoteUnknown: !remote,
      detected_extensions: { work_from_home: remote, schedule_type: hours(text) },
      apply_options: [{ title: c.name, link }],
    });
  }
  return [...jobs.values()];
}

export async function fetchCompany(c: Company): Promise<Job[]> {
  switch (c.ats) {
    case "recruitee": {
      const data = await getJson(`https://${c.id}.recruitee.com/api/offers/`);
      return (data.offers ?? []).map((p: any) => fromRecruitee(c, p));
    }
    case "bamboohr": {
      const data = await getJson(`https://${c.id}.bamboohr.com/careers/list`);
      return (data.result ?? []).map((p: any) => fromBamboo(c, p));
    }
    case "rippling": {
      const data = await getJson(`https://ats.rippling.com/api/v2/board/${c.id}/jobs`);
      return (data.items ?? (Array.isArray(data) ? data : [])).map((p: any) => fromRippling(c, p));
    }
    case "workday": {
      // Workday boards can be large: only ask for postings matching accounting keywords.
      const all: Job[] = [];
      for (const searchText of ["accounting", "Buchhaltung", "accounts payable", "accounts receivable"]) {
        const data = await getJson(`https://${c.host}/wday/cxs/${c.id}/${c.site}/jobs`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ limit: 20, offset: 0, searchText }),
        });
        all.push(...(data.jobPostings ?? []).map((p: any) => fromWorkday(c, p)));
      }
      return all;
    }
    case "join": {
      const res = await fetch(`https://join.com/companies/${c.id}`, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return fromJoinHtml(c, await res.text());
    }
    case "page": {
      const res = await fetch(c.url!, { headers: { "user-agent": "Mozilla/5.0 (job-hunt-agent)" }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const jobs = fromCareerPageHtml(c, html);
      // Many career pages embed a board from one of the supported systems (e.g. a Personio
      // or Recruitee widget). Read that board too, under the company's name.
      for (const board of embeddedBoards(html)) {
        try {
          jobs.push(...(await fetchCompany({ ...board, name: c.name })));
        } catch {
          // An embedded board that can't be read is ignored; the page links still count.
        }
      }
      return jobs;
    }
    case "ashby": {
      const data = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${c.id}`);
      return (data.jobs ?? []).filter((p: any) => p.isListed !== false).map((p: any) => fromAshby(c, p));
    }
    case "greenhouse": {
      const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${c.id}/jobs?content=true`);
      return (data.jobs ?? []).map((p: any) => fromGreenhouse(c, p));
    }
    case "lever": {
      const data = await getJson(`https://api.lever.co/v0/postings/${c.id}?mode=json`);
      return (Array.isArray(data) ? data : []).map((p: any) => fromLever(c, p));
    }
    case "personio": {
      // Personio boards live on .de or .com; try both.
      for (const tld of ["de", "com"]) {
        const res = await fetch(`https://${c.id}.jobs.personio.${tld}/xml?language=de`);
        if (res.ok) return fromPersonioXml(c, await res.text());
      }
      throw new Error("HTTP 404 on jobs.personio.de and .com");
    }
  }
}

// Turns a job-posting URL from one of the supported career sites into the company
// whose board it belongs to, e.g. https://jobs.ashbyhq.com/acme/<id> → ashby/acme.
export function companyFromUrl(url: string): Company | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return undefined;
  }
  const host = u.hostname.toLowerCase();
  // Keep the original case: some boards (e.g. Lever "ExampleCo") are case-sensitive.
  const first = u.pathname.split("/").filter(Boolean)[0];
  const make = (ats: Company["ats"], id?: string): Company | undefined =>
    id && /^[a-z0-9][a-z0-9._-]*$/i.test(id) ? { name: id, ats, id } : undefined;
  if (host === "jobs.ashbyhq.com") return make("ashby", first);
  if (host === "api.ashbyhq.com") return make("ashby", u.pathname.split("/").filter(Boolean).at(-1));
  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") return make("lever", first);
  if (host === "api.lever.co") return make("lever", u.pathname.split("/").filter(Boolean)[2]);
  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host === "job-boards.eu.greenhouse.io") {
    // Embedded boards look like boards.greenhouse.io/embed/job_board?for=<company>.
    return make("greenhouse", first === "embed" ? (u.searchParams.get("for") ?? undefined) : first);
  }
  if (host === "boards-api.greenhouse.io") return make("greenhouse", u.pathname.split("/").filter(Boolean)[2]);
  const recruitee = host.match(/^([a-z0-9-]+)\.recruitee\.com$/);
  if (recruitee) return make("recruitee", recruitee[1]);
  const bamboo = host.match(/^([a-z0-9-]+)\.bamboohr\.com$/);
  if (bamboo) return make("bamboohr", bamboo[1]);
  if (host === "ats.rippling.com") return make("rippling", first);
  if (host === "join.com" && first === "companies") return make("join", u.pathname.split("/").filter(Boolean)[1]);
  const workday = host.match(/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/);
  if (workday) {
    const parts = u.pathname.split("/").filter(Boolean);
    const site = /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] ?? "") ? parts[1] : parts[0];
    const c = make("workday", workday[1]);
    return c && site ? { ...c, host, site } : undefined;
  }
  const personio = host.match(/^([a-z0-9-]+)\.jobs\.personio\.(de|com)$/);
  if (personio) return make("personio", personio[1]);
  return undefined;
}

// Finds boards of supported systems referenced anywhere in a page (links, iframes, scripts).
export function embeddedBoards(html: string): Company[] {
  const found = new Map<string, Company>();
  for (const [raw] of html.matchAll(/https?:\/\/[^\s"'<>()\\]+/g)) {
    const c = companyFromUrl(raw.replace(/&amp;/g, "&"));
    if (c && !["embed", "api", "www", "jobs", "careers"].includes(c.id.toLowerCase())) found.set(companyKey(c), c);
  }
  return [...found.values()];
}

export const companyKey = (c: Company) => (c.ats === "page" ? `page:${c.url}` : `${c.ats}:${c.id}`).toLowerCase();

export const isAccountingRole = (job: Job, roleWords: string[]) =>
  roleWords.some((w) => job.title.toLowerCase().includes(w.toLowerCase()));
