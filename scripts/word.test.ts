import { describe, expect, test } from "bun:test";
import { letterDoc, parseDraft } from "./letter";
import { leadKey, parseLeads } from "./leads";
import { notesTable, rowId } from "./word";

describe("Word files", () => {
  test("reads the notes table back from document XML", () => {
    const tc = (s: string) => `<w:tc><w:p><w:r><w:t xml:space="preserve">${s}</w:t></w:r></w:p></w:tc>`;
    const xml = `<w:tbl><w:tr>${tc("Stelle")}</w:tr></w:tbl><w:tbl><w:tr>${tc("Nr.")}${tc("Status")}${tc("Meine Notizen")}</w:tr><w:tr>${tc("L1")}${tc("applied")}${tc("Gehalt &amp; Start fragen")}</w:tr></w:tbl>`;
    expect(notesTable(xml)).toEqual([["Nr.", "Status", "Meine Notizen"], ["L1", "applied", "Gehalt & Start fragen"]]);
  });
  test("row ids are stable and short", () => {
    expect(rowId("acme|buchhalter")).toBe(rowId("acme|buchhalter"));
    expect(rowId("acme|buchhalter")).toMatch(/^L[0-9A-Z]{1,5}$/);
  });
  test("parses the leads table", () => {
    const md = "# Job leads\n\n| Source | Role | Company | Location | Link | MatchReason | Notes | OutreachStatus |\n|---|---|---|---|---|---|---|---|\n| X | Kreditorenbuchhalter (m/w/d) | Acme GmbH | Remote | [Ad](https://a.b/c) | 3 – AP | full-time | new 2026-11-11 |\n";
    const [l] = parseLeads(md);
    expect(l).toMatchObject({ Company: "Acme GmbH", OutreachStatus: "new 2026-11-11", line: 4 });
    expect(leadKey(l)).toBe("acmegmbh|kreditorenbuchhalter");
  });
});

describe("letter", () => {
  const md = `# Outreach draft: Acme GmbH – Kreditorenbuchhaltung\n\nAnschrift: Hauptstr. 1, 12345 Berlin\n\n---\n\n**Betreff:** Ihre Stelle Kreditorenbuchhaltung\n\nSehr geehrte Frau Muster,\n\nErster Absatz.\nNoch eine Zeile.\n\nZweiter Absatz.\n\nMit freundlichen Grüßen\nErika Beispiel\n`;
  test("reads subject, salutation, body, closing and address from a draft", () => {
    const d = parseDraft(md);
    expect(d).toMatchObject({
      company: "Acme GmbH", role: "Kreditorenbuchhaltung", subject: "Ihre Stelle Kreditorenbuchhaltung",
      salutation: "Sehr geehrte Frau Muster,", body: ["Erster Absatz. Noch eine Zeile.", "Zweiter Absatz."],
      closing: "Mit freundlichen Grüßen", name: "Erika Beispiel", address: ["Hauptstr. 1", "12345 Berlin"], english: false,
    });
  });
  test("builds a Word document", () => {
    expect(letterDoc(parseDraft(md), {})).toBeDefined();
  });
});

import { addRows, due, failures } from "./handcheck";

describe("Check by hand", () => {
  const day = (d: string, err: string) => ({ day: d, text: `Failed searches:\n- Career page Acme (page/acme.com): ${err}\n` });
  test("adds blocked pages after 2 days and other errors after 3", () => {
    expect(failures([day("2026-11-10", "HTTP 403"), day("2026-11-11", "HTTP 403")]).filter(due).map((f) => f.name)).toEqual(["Acme"]);
    expect(failures([day("2026-11-10", "HTTP 521"), day("2026-11-11", "HTTP 521")]).filter(due)).toEqual([]);
    expect(failures([day("2026-11-10", "timeout"), day("2026-11-11", "timeout"), day("2026-11-12", "timeout")]).filter(due)).toHaveLength(1);
  });
  test("appends rows at the end of the Check by hand table only", () => {
    const md = "# Job leads\n\n## Check by hand\n\n| Company | Where to look | Why not automatic |\n|---|---|---|\n| A | x | y |\n\nLast run: 2026-11-16\n";
    expect(addRows(md, ["| B | z | w |"])).toBe(md.replace("| A | x | y |\n", "| A | x | y |\n| B | z | w |\n"));
  });
});

import { companyLink } from "./companylink";

describe("company link", () => {
  test("prefers a website noted by the daily run", () => {
    expect(companyLink("Acme", "https://de.indeed.com/x", "full-time; web: https://acme.de; deadline 2026-12-01")).toEqual({ label: "Website", url: "https://acme.de" });
  });
  test("uses the company's own career board or site", () => {
    expect(companyLink("Musterfirma", "https://musterfirma.jobs.personio.de/job/2780996")).toEqual({ label: "Karriereseite", url: "https://musterfirma.jobs.personio.de" });
    expect(companyLink("Example Health", "https://jobs.lever.co/examplehealth/81faf685")).toEqual({ label: "Karriereseite", url: "https://jobs.lever.co/examplehealth" });
    expect(companyLink("Example Corp", "https://example-corp.com/careers/3830645")).toEqual({ label: "Website", url: "https://example-corp.com" });
  });
  test("falls back to a web search for job-board ads", () => {
    expect(companyLink("Muster (Schweiz) AG", "https://bebee.com/ch/jobs/x")).toEqual({ label: "suchen", url: "https://www.google.com/search?q=Muster" });
  });
});
