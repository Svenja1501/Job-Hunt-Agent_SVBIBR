// Which Google Jobs (SerpApi) searches run on a given day, and catching up on days when the
// monthly SerpApi allowance was used up.
//  - German queries: `queriesPerDay` of `queries`, taking turns (4 of 5 → each runs 4 days in 5).
//  - Country searches: `internationalQueries.perDay` of the list, taking turns.
//  - Catch-up: when SerpApi answers "run out of searches", the scrape remembers the first such
//    day; on the first day it works again, it also runs every search those days would have run
//    (once each). Google Jobs lists ads from the last weeks, so the ads are still found.
//    The state lives in jobs/seen.json as two marker entries, so the cloud cache keeps it.

export type Where = { location: string; hl: string; gl: string };
export type Planned = { label: string; q: string; where?: Where; country?: string };
export type Plan = {
  location: string; language: string; country: string;
  queries: string[]; queriesPerDay?: number;
  internationalQueries: { perDay: number; searches: (Where & { country: string; q: string })[] };
  serpapiCatchUpFrom?: string;
};

export const dayOf = (date: string) => Math.floor(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
const dateOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

const rotate = <T>(list: T[], perDay: number, day: number) =>
  Array.from({ length: Math.min(perDay, list.length) }, (_, i) => list[(day * perDay + i) % list.length]);

export function searchesForDay(plan: Plan, day: number): Planned[] {
  const german = rotate(plan.queries, plan.queriesPerDay ?? plan.queries.length, day)
    .map((q) => ({ label: `Google Jobs "${q}"`, q }));
  const intl = rotate(plan.internationalQueries.searches, plan.internationalQueries.perDay, day)
    .map((s) => ({ label: `Google Jobs ${s.country} "${s.q}"`, q: s.q, where: s, country: s.country }));
  return [...german, ...intl];
}

const keyOf = (p: Planned) => `${p.q}|${p.where?.location ?? ""}|${p.where?.hl ?? ""}`;

// Every search the days from `since` up to (not including) `today` would have run, once each,
// minus the ones running today anyway.
export function catchUpSearches(plan: Plan, since: string, today: number): Planned[] {
  const todays = new Set(searchesForDay(plan, today).map(keyOf));
  const out = new Map<string, Planned>();
  for (let d = dayOf(since); d < today; d++) {
    for (const p of searchesForDay(plan, d)) {
      const k = keyOf(p);
      if (!todays.has(k) && !out.has(k)) out.set(k, { ...p, label: `${p.label} (catch-up for ${dateOf(d)})` });
    }
  }
  return [...out.values()];
}

export const PAUSED = "__serpapi_paused_since:";
export const DONE = "__serpapi_catchup_done:";
export const outOfSearches = (message: string) => /run out of searches|searches? (limit|quota)/i.test(message);

// The day to catch up from: remembered pause, else the configured start if not done yet.
export function pausedSince(seen: Set<string>, plan: Plan): string | undefined {
  const marked = [...seen].find((k) => k.startsWith(PAUSED))?.slice(PAUSED.length);
  if (marked) return marked;
  const from = plan.serpapiCatchUpFrom;
  return from && !seen.has(DONE + from) ? from : undefined;
}
