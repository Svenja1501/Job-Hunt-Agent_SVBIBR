import { describe, expect, test } from "bun:test";
import config from "../scrape.config.json";
import { catchUpSearches, dayOf, DONE, outOfSearches, PAUSED, pausedSince, searchesForDay, type Plan } from "./serpapi-plan";

// A fixed plan, so the tests don't depend on the searches in scrape.config.json.
const country = (c: string) => ["accounts payable", "accounts receivable", "accountant"].map((q) => ({ country: c, location: c, gl: "", hl: "en", q: `remote ${q}` }));
const plan = {
  ...(config as unknown as Plan),
  queries: ["Debitorenbuchhalter remote", "Kreditorenbuchhalter remote", "Finanzbuchhalter remote", "accounts receivable remote", "Accounts Payable remote"],
  queriesPerDay: 4,
  internationalQueries: { perDay: 2, searches: [...country("UK"), ...country("Netherlands"), ...country("Ireland"), ...country("Malta")] },
} as Plan;

describe("Google Jobs plan", () => {
  test("runs 6 searches a day: 4 German in turn plus 2 country searches", () => {
    const day = dayOf("2026-12-08");
    expect(searchesForDay(plan, day)).toHaveLength(6);
    const german = new Set<string>();
    for (let d = day; d < day + 5; d++) searchesForDay(plan, d).filter((p) => !p.where).forEach((p) => german.add(p.q));
    expect(german.size).toBe(plan.queries.length);
  });
  test("catches up every missed search once, without today's", () => {
    const today = dayOf("2026-12-08");
    const missed = catchUpSearches(plan, "2026-12-02", today);
    const keys = missed.map((p) => `${p.q}|${p.where?.location ?? ""}`);
    expect(new Set(keys).size).toBe(keys.length);
    const todays = new Set(searchesForDay(plan, today).map((p) => `${p.q}|${p.where?.location ?? ""}`));
    expect(keys.some((k) => todays.has(k))).toBe(false);
    expect(missed.length).toBeGreaterThan(10);
    expect(missed.length).toBeLessThanOrEqual(5 + 12);
  });
  test("remembers the pause and the configured start", () => {
    expect(pausedSince(new Set([PAUSED + "2026-12-05"]), plan)).toBe("2026-12-05");
    expect(pausedSince(new Set(), { ...plan, serpapiCatchUpFrom: "2026-12-02" })).toBe("2026-12-02");
    expect(pausedSince(new Set([DONE + "2026-12-02"]), { ...plan, serpapiCatchUpFrom: "2026-12-02" })).toBeUndefined();
    expect(outOfSearches("SerpApi error for \"x\": Your account has run out of searches.")).toBe(true);
  });
});
