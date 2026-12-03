import { describe, expect, test } from "bun:test";
import baseConfig from "../scrape.config.json";
// Rule values are set here, so the tests don't depend on the values in scrape.config.json.
const config = baseConfig;
const rules = {
  ...baseConfig,
  askPartTime: true,
  dropRemoteLimitedTo: ["USA", "UK", "Canada", "Australia", "Switzerland"],
  flagRemoteOnlyIn: ["netherlands", "portugal"],
  hybridOkPlaces: ["musterstadt"],
};
import { companyFromUrl, embeddedBoards, fromAshby, fromLever, fromPersonioXml, isAccountingRole } from "./companies";
import { details, filterJob } from "./filter";

const glow = { name: "Acme", ats: "ashby" as const, id: "acme" };

describe("companyFromUrl", () => {
  test("recognises posting URLs of the four career sites", () => {
    expect(companyFromUrl("https://jobs.ashbyhq.com/acme/d5cb5219-c49e")).toEqual({ name: "acme", ats: "ashby", id: "acme" });
    expect(companyFromUrl("https://acme-gmbh.jobs.personio.de/job/123?language=de")).toEqual({ name: "acme-gmbh", ats: "personio", id: "acme-gmbh" });
    expect(companyFromUrl("https://beispiel.jobs.personio.com/job/9")?.ats).toBe("personio");
    expect(companyFromUrl("https://boards.greenhouse.io/foo/jobs/42")).toEqual({ name: "foo", ats: "greenhouse", id: "foo" });
    expect(companyFromUrl("https://job-boards.greenhouse.io/bar/jobs/7")?.id).toBe("bar");
    expect(companyFromUrl("https://jobs.lever.co/baz/abc-123")).toEqual({ name: "baz", ats: "lever", id: "baz" });
  });

  test("recognises the other five systems", () => {
    expect(companyFromUrl("https://mustergmbh.recruitee.com/")?.ats).toBe("recruitee");
    expect(companyFromUrl("https://samplecorp.bamboohr.com/careers")?.ats).toBe("bamboohr");
    expect(companyFromUrl("https://ats.rippling.com/sampleco/jobs")).toMatchObject({ ats: "rippling", id: "sampleco" });
    expect(companyFromUrl("https://join.com/companies/beispiel-gmbh")).toMatchObject({ ats: "join", id: "beispiel-gmbh" });
    expect(companyFromUrl("https://tenant1.wd3.myworkdayjobs.com/en-US/Example_Careers/details/x")).toMatchObject({
      ats: "workday", id: "tenant1", host: "tenant1.wd3.myworkdayjobs.com", site: "Example_Careers",
    });
    expect(companyFromUrl("https://job-boards.eu.greenhouse.io/exampleboard")?.id).toBe("exampleboard");
    expect(companyFromUrl("https://jobs.lever.co/ExampleCo")?.id).toBe("ExampleCo");
  });

  test("finds boards embedded in a career page", () => {
    const html = `<iframe src="https://boards.greenhouse.io/embed/job_board?for=beispiel&amp;b=x"></iframe>
      <script src="https://muster.jobs.personio.de/search.js"></script><a href="https://example.com/about">x</a>`;
    expect(embeddedBoards(html).map((c) => `${c.ats}/${c.id}`).sort()).toEqual(["greenhouse/beispiel", "personio/muster"]);
  });

  test("ignores other sites and malformed links", () => {
    expect(companyFromUrl("https://www.stepstone.de/stellenangebote--x")).toBeUndefined();
    expect(companyFromUrl("https://jobs.ashbyhq.com/")).toBeUndefined();
    expect(companyFromUrl("not a url")).toBeUndefined();
  });
});

describe("career page mapping", () => {
  test("maps an Ashby remote full-time posting and keeps it with a part-time flag", () => {
    const job = fromAshby(glow, {
      id: "d5cb",
      title: "Accounting Manager – Accounts Payable (all genders)",
      location: "Remote - Germany Only",
      isRemote: true,
      workplaceType: "Remote",
      employmentType: "FullTime",
      jobUrl: "https://jobs.ashbyhq.com/acme/d5cb",
      publishedAt: "2026-10-21T16:01:14Z",
      descriptionPlain: "Eingangsrechnungen in DATEV buchen",
    });
    expect(job.job_id).toBe("ashby:d5cb");
    expect(details(job)).toMatchObject({ hours: "Vollzeit", posted: "2026-10-21", workFromHome: true });
    expect(filterJob(job, rules)).toEqual({ keep: true, flags: ["ask about part-time"] });
  });

  test("keeps only accounting roles from a career page", () => {
    const base = fromAshby(glow, { id: "x", title: "Performance Marketing Manager", isRemote: true });
    expect(isAccountingRole(base, config.roleWords)).toBe(false);
    expect(isAccountingRole({ ...base, title: "Kreditorenbuchhalter (m/w/d)" }, config.roleWords)).toBe(true);
    expect(isAccountingRole({ ...base, title: "Accountant Accounts Receivable" }, config.roleWords)).toBe(true);
  });

  test("maps Lever and Personio postings", () => {
    const lever = fromLever({ name: "Acme", ats: "lever", id: "acme" }, {
      id: "1", text: "Accountant", categories: { location: "Berlin", commitment: "Part-time" }, workplaceType: "remote", hostedUrl: "https://jobs.lever.co/acme/1",
    });
    expect(details(lever)).toMatchObject({ hours: "Teilzeit", workFromHome: true });

    const xml = `<workzag-jobs><position><id>42</id><office>Remote</office><name><![CDATA[Debitorenbuchhalter (m/w/d)]]></name><schedule>part-time</schedule></position></workzag-jobs>`;
    const [p] = fromPersonioXml({ name: "Beispiel", ats: "personio", id: "beispiel" }, xml);
    expect(p.title).toBe("Debitorenbuchhalter (m/w/d)");
    expect(p.apply_options?.[0].link).toBe("https://beispiel.jobs.personio.de/job/42");
    expect(details(p).hours).toBe("Teilzeit");
  });
});
