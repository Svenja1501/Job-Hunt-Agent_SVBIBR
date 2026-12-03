import { describe, expect, test } from "bun:test";
import baseConfig from "../scrape.config.json";
// Example rule values are set here, so the tests don't depend on the values in scrape.config.json.
const config = baseConfig;
const rules = {
  ...baseConfig,
  askPartTime: true,
  dropRemoteLimitedTo: ["USA", "UK", "Canada", "Australia", "Switzerland"],
  flagRemoteOnlyIn: ["netherlands", "portugal"],
  hybridOkPlaces: ["musterstadt"],
};
import { details, filterJob, sameJobKey, type Job } from "./filter";

const job = (over: Partial<Job>): Job => ({ title: "Debitorenbuchhalter (m/w/d)", company_name: "Beispiel GmbH", ...over });

describe("filterJob", () => {
  test("keeps a remote part-time AR role without flags", () => {
    const v = filterJob(job({ title: "Debitorenbuchhalter Teilzeit (remote)" }), rules);
    expect(v).toEqual({ keep: true, flags: [] });
  });

  test("keeps remote full-time but flags part-time", () => {
    const v = filterJob(job({ detected_extensions: { work_from_home: true, schedule_type: "Vollzeit" } }), rules);
    expect(v).toEqual({ keep: true, flags: ["ask about part-time"] });
  });

  test("drops roles that aren't remote", () => {
    const v = filterJob(job({ location: "München", description: "Arbeit im Büro" }), rules);
    expect(v).toEqual({ keep: false, reason: "not remote" });
  });

  test("drops junior and team-lead titles", () => {
    expect(filterJob(job({ title: "Junior Buchhalter remote" }), rules).keep).toBe(false);
    expect(filterJob(job({ title: "Teamleiter Kreditoren remote" }), rules).keep).toBe(false);
  });

  test("does not mistake 'international' for 'intern'", () => {
    expect(filterJob(job({ title: "International Accountant remote" }), rules).keep).toBe(true);
  });

  test("drops avoided industries by company name", () => {
    const v = filterJob(job({ company_name: "Beispiel Brauerei AG", title: "Buchhalter remote" }), rules);
    expect(v).toEqual({ keep: false, reason: "industry (brauerei)" });
  });

  test("reads hours, salary and remote from the plain extensions list", () => {
    const j = job({ title: "Debitorenbuchhalter (m/w/d)", extensions: ["vor 5 Tagen", "40.000 € bis 48.000 € pro Jahr", "Homeoffice", "Vollzeit"] });
    expect(details(j)).toEqual({ hours: "Vollzeit", posted: "vor 5 Tagen", salary: "40.000 € bis 48.000 € pro Jahr", workFromHome: true });
    expect(filterJob(j, rules)).toEqual({ keep: true, flags: ["ask about part-time"] });
  });

  test("flags minijobs", () => {
    const v = filterJob(job({ title: "Minijob Buchhalter remote" }), rules);
    expect(v).toEqual({ keep: true, flags: ["ask about part-time", "check: minijob"] });
  });

  test("keeps freelance and interim ads, marked as such", () => {
    const v = filterJob(job({ title: "Interim Finanzbuchhalter (m/w/d) remote" }), rules);
    expect(v).toMatchObject({ keep: true, flags: expect.arrayContaining(["freelance/interim"]) });
  });

  test("drops titles that say the job is only partly remote", () => {
    for (const title of ["Debitorenbuchhalter - anteilig Remote", "Kreditorenbuchhalter SAP (90% remote)", "Accounts Payable – hybrides Arbeiten (Remote & Präsenz)", "Senior Group Accountant // 50% Remote"]) {
      expect(filterJob(job({ title }), rules)).toEqual({ keep: false, reason: "not fully remote (title)" });
    }
    expect(filterJob(job({ title: "Finanzbuchhalter 100% remote" }), rules).keep).toBe(true);
  });

  test("drops non-accounting roles and developer jobs", () => {
    expect(filterJob(job({ title: "Account Manager (Homeoffice)" }), rules)).toEqual({ keep: false, reason: "not an accounting role" });
    expect(filterJob(job({ title: "SAP Developer (Accounts Payable Integration) remote" }), rules).keep).toBe(false);
  });

  test("matches the same ad from different sites", () => {
    const a = job({ title: "Mitarbeiter Finanzbuchhaltung (m/w/d) – Teilzeit 20 h / remote", company_name: "CENDAS" });
    const b = job({ title: "Mitarbeiter Finanzbuchhaltung (m/w/d) - Teilzeit 20 h / remote", company_name: "CENDAS GmbH" });
    expect(sameJobKey(a)).toBe(sameJobKey(b));
  });

  test("flags possible hybrid and industry mentions in the description", () => {
    const v = filterJob(job({ title: "Buchhalter remote", description: "Hybrid, 2 Tage vor Ort. Kunde aus der Rüstung." }), rules);
    expect(v).toEqual({ keep: true, flags: ["ask about part-time", "check: may be hybrid", "check industry (rüstung)"] });
  });
});

describe("country restriction", () => {
  const job = (description: string, location = "Anywhere") => ({
    title: "Accounts Payable Specialist", company_name: "Acme", location, description,
    detected_extensions: { work_from_home: true },
  });
  test("drops ads limited to countries listed in the rules", () => {
    expect(filterJob(job("Candidates must reside in the United States."), rules)).toEqual({ keep: false, reason: "remote limited to USA" });
    expect(filterJob(job("You must have the right to work in the UK."), rules)).toMatchObject({ keep: false });
    expect(filterJob(job("We are unable to sponsor visas.", "Toronto, ON, Canada"), rules)).toMatchObject({ keep: false });
    expect(filterJob(job("This role is remote (Australia only)."), rules)).toMatchObject({ keep: false });
  });
  test("keeps open or EU-wide ads, and only flags countries not listed", () => {
    expect(filterJob(job("Remote in the US or Europe."), rules)).toMatchObject({ keep: true });
    expect(filterJob(job("Let us know. Our clients are in the USA and Canada."), rules)).toMatchObject({ keep: true });
    expect(filterJob(job("Remote within Switzerland."), { ...rules, dropRemoteLimitedTo: [] })).toMatchObject({ keep: true, flags: expect.arrayContaining(["check: remote limited to Switzerland"]) });
  });
  test("flags foreign locations without a stated restriction", () => {
    const v = filterJob(job("Fully remote role.", "Austin, TX"), rules);
    expect(v).toMatchObject({ keep: true, flags: expect.arrayContaining(["check: remote from Germany allowed?"]) });
  });
});

describe("places where hybrid is fine", () => {
  test("keeps hybrid and on-site ads there, marked as such", () => {
    const v = filterJob(job({ title: "Accounts Payable Specialist (hybrid)", location: "Musterstadt", description: "3 days in the office" }), rules);
    expect(v).toMatchObject({ keep: true, flags: expect.arrayContaining(["Musterstadt: hybrid ok"]) });
    expect(filterJob(job({ title: "Buchhalter", location: "Musterstadt" }), rules)).toMatchObject({ keep: true });
  });
  test("still drops hybrid ads elsewhere", () => {
    expect(filterJob(job({ title: "Kreditorenbuchhalter (hybrid)", location: "München" }), rules)).toMatchObject({ keep: false });
  });
});
