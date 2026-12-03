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
import { fromGoodjobsHtml, plain } from "./boards";
import { filterJob, type Job } from "./filter";

const ad = (over: Partial<Job>): Job => ({
  title: "Accounts Payable Specialist", company_name: "Acme", location: "Remote", via: "Himalayas",
  detected_extensions: { work_from_home: true }, ...over,
});

describe("job boards", () => {
  test("reads title, company and link from a goodjobs search card", () => {
    const html = `<a href="https://goodjobs.eu/jobs/buchhalterin-acme" target="_blank" class="jobcard"
      x-data="cardTracking(JSON.parse('{\u0022entityType\u0022:\u0022job\u0022,\u0022gtmImpression\u0022:{\u0022job\u0022:{\u0022jobId\u0022:\u0022a1\u0022,\u0022JobPosition\u0022:\u0022Buchhalter*in \\/ Controller*in\u0022,\u0022jobCompanyName\u0022:\u0022Acme e.V.\u0022}}}'))">`;
    const [j] = fromGoodjobsHtml(html);
    expect(j).toMatchObject({ title: "Buchhalter*in / Controller*in", company_name: "Acme e.V.", remoteUnknown: true });
    expect(j.apply_options?.[0].link).toBe("https://goodjobs.eu/jobs/buchhalterin-acme");
    expect(filterJob(j, rules)).toMatchObject({ keep: true, flags: expect.arrayContaining(["check: remote not stated"]) });
  });

  test("uses the board's remote-only-in field", () => {
    expect(filterJob(ad({ remoteOnlyIn: "Philippines" }), rules)).toEqual({ keep: false, reason: "remote only in Philippines" });
    expect(filterJob(ad({ remoteOnlyIn: "United States, Canada" }), rules)).toEqual({ keep: false, reason: "remote only in USA" });
    expect(filterJob(ad({ remoteOnlyIn: "EMEA, UK" }), rules)).toMatchObject({ keep: true });
    expect(filterJob(ad({ remoteOnlyIn: "Worldwide" }), rules)).toMatchObject({ keep: true });
    expect(filterJob(ad({ remoteOnlyIn: "Netherlands" }), rules)).toMatchObject({ keep: true, flags: expect.arrayContaining(["check: remote only in Netherlands"]) });
  });

  test("turns HTML descriptions into plain text", () => {
    expect(plain("<p>Remote &amp; part-time</p><ul><li>SAP</li></ul>")).toBe("Remote & part-time SAP");
  });
});

import { fromLinkedinResult } from "./linkedin";

describe("LinkedIn via Google", () => {
  test("reads role, company and city from the result title", () => {
    const j = fromLinkedinResult({
      title: "Kreditorenbuchhalter*in bei Vorwerk Gruppe — Wien | LinkedIn",
      link: "https://at.linkedin.com/jobs/view/kreditorenbuchhalter-in-at-vorwerk-gruppe-4321987654?trk=x",
      snippet: "100% remote möglich",
    });
    expect(j).toMatchObject({ title: "Kreditorenbuchhalter*in", company_name: "Vorwerk Gruppe", location: "Wien", job_id: "linkedin:4321987654" });
    expect(j?.apply_options?.[0].link).toBe("https://at.linkedin.com/jobs/view/kreditorenbuchhalter-in-at-vorwerk-gruppe-4321987654");
  });
  test("takes the company from the link when the title has none, and skips other links", () => {
    expect(fromLinkedinResult({ title: "Kreditorenbuchhalter:in (m/w/d) - 100% Remote", link: "https://de.linkedin.com/jobs/view/kreditorenbuchhalter-in-at-acme-gmbh-4100000001" }))
      .toMatchObject({ company_name: "acme gmbh" });
    expect(fromLinkedinResult({ title: "x", link: "https://www.google.com/goto?url=abc" })).toBeUndefined();
  });
});
