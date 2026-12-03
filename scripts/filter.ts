// Applies the hard filter rules from job_search_profile.md to one Google Jobs result.

export type Job = {
  job_id?: string;
  title: string;
  company_name: string;
  location?: string;
  via?: string;
  description?: string;
  // Google Jobs returns details either as detected_extensions or as a plain
  // extensions list, e.g. ["vor 5 Tagen", "40.000 € bis 48.000 € pro Jahr", "Homeoffice", "Vollzeit"].
  detected_extensions?: { posted_at?: string; schedule_type?: string; work_from_home?: boolean; salary?: string };
  extensions?: string[];
  apply_options?: { title: string; link: string }[];
  share_link?: string;
  // Set by sources that can't see the work mode (plain career pages, Workday lists):
  // the ad is kept with a flag instead of being dropped as "not remote".
  remoteUnknown?: boolean;
  // Job boards' own "remote only in" field, e.g. "India" or "United States, Canada".
  remoteOnlyIn?: string;
};

export type Details = { hours: string; posted: string; salary: string; workFromHome: boolean };

export function details(job: Job): Details {
  const ext = job.detected_extensions ?? {};
  const list = job.extensions ?? [];
  const pick = (re: RegExp) => list.find((e) => re.test(e)) ?? "";
  return {
    hours: ext.schedule_type ?? pick(/vollzeit|teilzeit|full[- ]?time|part[- ]?time|minijob|aushilfe|praktikum|befristet/i),
    posted: ext.posted_at ?? pick(/^vor |ago$|stunde|tag|day|hour|woche|week/i),
    salary: ext.salary ?? pick(/€|eur\b|\$|£|chf\b/i),
    workFromHome: ext.work_from_home === true || list.some((e) => /homeoffice|home office|remote|work from home/i.test(e)),
  };
}

export type Rules = {
  dropTitle: string[]; avoidIndustry: string[]; remoteWords: string[]; roleWords: string[];
  // Personal rules, all optional (set in scrape.config.json):
  askPartTime?: boolean;            // flag ads that don't mention part-time
  dropRemoteLimitedTo?: string[];   // drop ads that limit remote work / a work permit to these countries (USA, UK, Canada, Australia, Switzerland); other limits are only flagged
  flagRemoteOnlyIn?: string[];      // board "remote only in" values that are flagged instead of dropped
  hybridOkPlaces?: string[];        // places where hybrid or on-site is fine
};

export type Verdict = { keep: true; flags: string[] } | { keep: false; reason: string };

const findWord = (text: string, words: string[]) =>
  words.find((w) => text.toLowerCase().includes(w.toLowerCase()));

export function filterJob(job: Job, rules: Rules): Verdict {
  const title = job.title ?? "";
  const d = details(job);

  if (!findWord(title, rules.roleWords)) return { keep: false, reason: "not an accounting role" };

  const titleHit = findWord(title, rules.dropTitle);
  if (titleHit) return { keep: false, reason: `role type (${titleHit})` };

  // Places where hybrid or on-site is fine (rules.hybridOkPlaces).
  const place = findWord(`${job.location ?? ""} ${job.remoteOnlyIn ?? ""}`, rules.hybridOkPlaces ?? []);
  const hybridOk = !!place;

  // Titles that say the job is only partly remote, e.g. "hybrides Arbeiten", "90% remote".
  if (!hybridOk && /hybrid|präsenz|anteilig|\b[1-9]\d?\s?%\s*(remote|home)/i.test(title)) {
    return { keep: false, reason: "not fully remote (title)" };
  }

  const industryHit = findWord(`${job.company_name} ${title}`, rules.avoidIndustry);
  if (industryHit) return { keep: false, reason: `industry (${industryHit})` };

  const remoteText = `${title} ${job.location ?? ""} ${job.description ?? ""}`;
  // A board's "remote only in <countries>" field: open (worldwide, Europe, Germany) passes;
  // countries in rules.flagRemoteOnlyIn are flagged; anything else is dropped.
  const onlyIn = job.remoteOnlyIn?.trim();
  const regionFlag = onlyIn && !OTHER_REGION.test(onlyIn) && !!findWord(onlyIn, rules.flagRemoteOnlyIn ?? []);
  if (onlyIn && !OTHER_REGION.test(onlyIn) && !regionFlag) return { keep: false, reason: `remote only in ${findCountry(onlyIn) ?? onlyIn.split(",")[0].trim()}` };
  const restriction = countryRestriction(remoteText);
  if (restriction && (rules.dropRemoteLimitedTo ?? []).includes(restriction)) {
    return { keep: false, reason: `remote limited to ${restriction}` };
  }
  const flags: string[] = [];
  if (place) flags.push(`${place[0].toUpperCase()}${place.slice(1)}: hybrid ok`);
  if (restriction) flags.push(`check: remote limited to ${restriction}`);
  if (regionFlag) flags.push(`check: remote only in ${onlyIn}`);
  if (!hybridOk && !d.workFromHome && !findWord(remoteText, rules.remoteWords)) {
    if (!job.remoteUnknown) return { keep: false, reason: "not remote" };
    flags.push("check: remote not stated");
  }

  if (rules.askPartTime && !/teilzeit|part[- ]?time|media jornada|jornada parcial|tiempo parcial/i.test(`${d.hours} ${title}`)) {
    flags.push("ask about part-time");
  }
  if (!hybridOk && /hybrid|vor ort|on-site|onsite|präsenz|anteilig|teilweise/i.test(remoteText)) {
    flags.push("check: may be hybrid");
  }
  if (/minijob|aushilfe/i.test(`${d.hours} ${title}`)) {
    flags.push("check: minijob");
  }
  // Freelance and interim ads are kept; the flag only says what they are.
  if (/freelance|freiberuf|freie mitarbeit|interim|contractor|contract/i.test(`${d.hours} ${title}`)) {
    flags.push("freelance/interim");
  }
  const descIndustry = findWord(job.description ?? "", rules.avoidIndustry);
  if (descIndustry) flags.push(`check industry (${descIndustry})`);
  if (findCountry(job.location ?? "") || /,\s*[A-Z]{2,3}\b/.test(job.location ?? "")) {
    if (!OTHER_REGION.test(remoteText)) flags.push("check: remote from Germany allowed?");
  }

  return { keep: true, flags };
}

// Countries whose remote-only or work-permit clauses are recognised (see rules.dropRemoteLimitedTo).
// Abbreviations are matched case-sensitively so that the word "us" doesn't count.
const COUNTRIES: [string, RegExp][] = [
  ["USA", /\b(?:[Uu]nited [Ss]tates|U\.S\.A?\.?|USA?\b|[Aa]merica\b)/],
  ["UK", /\b(?:[Uu]nited [Kk]ingdom|U\.K\.|UK\b|(?:[Gg]reat )?[Bb]ritain|[Ee]ngland)/],
  ["Canada", /\b[Cc]anad(?:a|ian)/],
  ["Australia", /\b[Aa]ustralia/],
  ["Switzerland", /\b(?:[Ss]witzerland|[Ss]chweiz|CH\b)/],
];
const findCountry = (text: string) => COUNTRIES.find(([, re]) => re.test(text))?.[0];
// Mentions that make a clause not exclusive, e.g. "remote in the US or Europe".
const OTHER_REGION = /\b(?:europe|european|eu\b|emea|germany|deutschland|worldwide|anywhere|global(?:ly)?|international)/i;

// Phrases after which a country name limits who can do the job remotely.
const RESTRICTING = [
  /(?:must|need to|needs to|required to|should|have to)\s+(?:be\s+)?(?:currently\s+)?(?:a\s+)?(?:reside|residing|resident|live|living|located|based)\s+(?:in|within)/gi,
  /(?:residents?|citizens?)\s+(?:of|in)/gi,
  /(?:authori[sz]ed|authori[sz]ation|eligible|eligibility|right|permission)\s+to\s+work\s+(?:in|within|for)/gi,
  /work\s+(?:authori[sz]ation|permit|visa)\s+(?:in|for)/gi,
  /(?:open|available|limited|restricted)\s+(?:only\s+)?to\s+(?:candidates|applicants|people|those)\s+(?:who\s+(?:live|reside)\s+|based\s+|located\s+|residing\s+|living\s+)?(?:in|within)/gi,
  /remote\s*(?:[-–—,:(|/]\s*(?:only\s+)?(?:in|within|from)?\s*|\s+(?:only\s+)?(?:in|within|from)\s+)/gi,
  /(?:only|exclusively)\s+(?:hire|hiring|considering|accepting)\s+(?:candidates\s+|applicants\s+)?(?:in|from|within)/gi,
];
const NO_SPONSORSHIP = /(?:no|not|unable to|cannot|can't|will not|won't|do not|does not|don't)\s+(?:currently\s+)?(?:offer\s+|provide\s+|able to\s+)?(?:visa\s+|work\s+permit\s+|employment\s+)?sponsor/i;

// Returns the country an ad limits remote work (or a work permit) to, if it says so explicitly.
export function countryRestriction(text: string): string | undefined {
  for (const re of RESTRICTING) {
    for (const m of text.matchAll(re)) {
      const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 45);
      const country = findCountry(after.replace(/^\s*(?:the\s+)?/i, ""));
      if (country && !OTHER_REGION.test(after)) return country;
    }
  }
  // "US only", "UK-only", "(Canada only)".
  for (const [name, re] of COUNTRIES) {
    if (new RegExp(`${re.source}\\s*[-–(]?\\s*[Oo]nly\\b`).test(text)) return name;
  }
  if (NO_SPONSORSHIP.test(text)) {
    const country = findCountry(text);
    if (country) return country;
  }
  return undefined;
}

export function jobKey(job: Job): string {
  return job.job_id ?? sameJobKey(job);
}

// The same ad often appears on several sites with different IDs; this key matches them
// by company and title, ignoring legal forms, "(m/w/d)" and punctuation.
export function sameJobKey(job: Job): string {
  const norm = (s = "") =>
    s.toLowerCase()
      .replace(/\((m|w|d|f|gn|all genders)[^)]*\)/g, "")
      .replace(/\b(gmbh|ag|e\.?v\.?|mbh|kg|co|ug|se|germany|deutschland)\b/g, "")
      .replace(/[^a-z0-9äöüß]+/g, "");
  return `t:${norm(job.company_name)}|${norm(job.title)}`;
}
