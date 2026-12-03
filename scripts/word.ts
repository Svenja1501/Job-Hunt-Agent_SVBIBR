// Word files for reading and note-taking (all in the git-ignored overview/ folder):
//  - overview/word/YYYY-MM-DD.docx: the day's report, the leads saved that day (with the
//    columns "Meine Notizen" and "Status" to fill in) and the scrape's unverified candidates.
//  - overview/Uebersicht.docx: one row per day, each linking to that day's Word file.
// Before writing anything, notes and status changes typed into the day files are copied
// into job_leads.md (sync), so reminders can use them.
// Run: bun run word            (sync, then build missing day files, today's file and the overview)
//      bun run word --sync-only (only copy notes from Word into job_leads.md)

import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, Packer, PageOrientation, Paragraph,
  ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import JSZip from "jszip";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { companyLink } from "./companylink";
import { updateHandCheck } from "./handcheck";
import { leadKey, linkOf, readLeads, splitRow, writeLeads, type Lead } from "./leads";

const DIR = "overview";
const WORD_DIR = `${DIR}/word`;
const STATE_FILE = `${WORD_DIR}/state.json`;
const NOTES_HEADER = "Meine Notizen";
const DAY = /^(\d{4}-\d{2}-\d{2})\.md$/;

type RowState = { key: string; notes: string; status: string };
type State = Record<string, Record<string, RowState>>; // day -> row id -> state

const today = () => new Date().toLocaleDateString("sv-SE");
const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");
const loadState = (): State => (existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {});
const days = (dir: string) => (existsSync(dir) ? readdirSync(dir).map((f) => f.match(DAY)?.[1]).filter(Boolean) as string[] : []);
const german = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
// Short stable id per lead, shown in the first column so a row is found again after editing.
export const rowId = (key: string) => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `L${h.toString(36).slice(0, 5).toUpperCase()}`;
};

// ---------- reading a day file back (sync) ----------

const xmlText = (xml: string) =>
  [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
    .map(([p]) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(""))
    .join(" ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();

// Returns the cells of the table whose header row contains "Meine Notizen".
export function notesTable(documentXml: string): string[][] {
  for (const [tbl] of documentXml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)) {
    const rows = [...tbl.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(([tr]) => [...tr.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(([tc]) => xmlText(tc)));
    if (rows[0]?.some((c) => c.startsWith(NOTES_HEADER))) return rows;
  }
  return [];
}

const cleanNote = (s: string) => s.replace(/[\]|]/g, "/").replace(/\s+/g, " ").trim();
const withDate = (status: string) => (/\d{4}-\d{2}-\d{2}/.test(status) ? status : `${status} ${today()}`);

// Copies notes and status changes from the day files into job_leads.md. A note goes into
// Notes as "[Word <day>: <text>]" (that bracket is replaced when you edit the note again;
// nothing else in Notes is touched). Status is only taken when you changed it in Word.
export async function syncNotes(): Promise<string[]> {
  const state = loadState();
  const leads = readLeads();
  const byKey = new Map(leads.map((l) => [leadKey(l), l]));
  const changed = new Map<number, Lead>();
  const log: string[] = [];
  for (const day of Object.keys(state)) {
    const file = `${WORD_DIR}/${day}.docx`;
    if (!existsSync(file)) continue;
    let xml: string;
    try {
      xml = await (await JSZip.loadAsync(readFileSync(file))).file("word/document.xml")!.async("string");
    } catch (err) {
      log.push(`could not read ${file}: ${(err as Error).message}`);
      continue;
    }
    const rows = notesTable(xml);
    const header = rows[0] ?? [];
    const ni = header.findIndex((c) => c.startsWith(NOTES_HEADER));
    const si = header.findIndex((c) => c.startsWith("Status"));
    for (const row of rows.slice(1)) {
      const st = state[day][row[0]];
      if (!st) continue;
      const lead = byKey.get(st.key);
      if (!lead) continue;
      const note = cleanNote(row[ni] ?? "");
      if (note !== st.notes) {
        const tag = new RegExp(`\\s*;?\\s*\\[Word ${day}: [^\\]]*\\]`);
        const base = lead.Notes.replace(tag, "").trim();
        lead.Notes = note ? `${base}${base ? "; " : ""}[Word ${day}: ${note}]` : base;
        st.notes = note;
        changed.set(lead.line, lead);
        log.push(`${lead.Company}: note ${note ? "saved" : "removed"} (${day})`);
      }
      const status = (row[si] ?? "").trim();
      if (si >= 0 && status && status !== st.status) {
        lead.OutreachStatus = withDate(status);
        st.status = lead.OutreachStatus;
        changed.set(lead.line, lead);
        log.push(`${lead.Company}: status → ${lead.OutreachStatus} (${day})`);
      }
    }
  }
  if (changed.size) writeLeads([...changed.values()]);
  const blocked = updateHandCheck();
  if (blocked.length) log.push(`added to "Check by hand": ${blocked.join(", ")}`);
  mkdirSync(WORD_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  return log;
}

// ---------- building the files ----------

// Berry/magenta for titles and table headers (white header text stays readable on it).
const ACCENT = "AD1457";
const SCORE = ["", "D9D9D9", "F8CBAD", "FFE699", "C6E0B4", "70AD47"];

const run = (text: string, o: { bold?: boolean; size?: number; color?: string; italics?: boolean } = {}) =>
  new TextRun({ text, bold: o.bold, size: o.size ?? 18, color: o.color, italics: o.italics, font: "Calibri" });
const link = (text: string, url: string, size = 18) =>
  new ExternalHyperlink({ link: url, children: [new TextRun({ text, color: "0563C1", underline: {}, size, font: "Calibri" })] });
const para = (children: (TextRun | ExternalHyperlink)[], spacing = 60) => new Paragraph({ children, spacing: { after: spacing } });
const cell = (content: string | (TextRun | ExternalHyperlink)[], o: { fill?: string; width?: number; bold?: boolean; color?: string } = {}) =>
  new TableCell({
    width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
    shading: o.fill ? { type: ShadingType.CLEAR, color: "auto", fill: o.fill } : undefined,
    margins: { top: 40, bottom: 40, left: 70, right: 70 },
    children: [para(typeof content === "string" ? [run(content, { bold: o.bold, color: o.color })] : content, 0)],
  });
const headerRow = (titles: [string, number][]) =>
  new TableRow({ tableHeader: true, children: titles.map(([t, w]) => cell(t, { fill: ACCENT, width: w, bold: true, color: "FFFFFF" })) });
const table = (rows: TableRow[]) =>
  new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" }, bottom: { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" },
      left: { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" }, right: { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: "D9D9D9" }, insideVertical: { style: BorderStyle.SINGLE, size: 2, color: "D9D9D9" },
    },
  });
const heading = (text: string, level = HeadingLevel.HEADING_2) =>
  new Paragraph({ heading: level, spacing: { before: 240, after: 100 }, children: [new TextRun({ text, bold: true, color: ACCENT, size: level === HeadingLevel.HEADING_1 ? 32 : 24, font: "Calibri" })] });
const landscape = { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } };

function reportLines(day: string): string[] {
  const text = read(`${DIR}/reports/${day}.md`);
  return [...text.matchAll(/```\n?([\s\S]*?)```/g)].flatMap((m) => m[1].split(/\r?\n/)).filter((l) => l.trim());
}

const scrapeRows = (day: string): string[][] =>
  read(`jobs/${day}.md`).split(/\r?\n/)
    .filter((l) => l.startsWith("|") && !/^\|\s*(Role|---)/.test(l))
    .map(splitRow)
    .filter((c) => c.length >= 9);
const norm = (s = "") =>
  s.toLowerCase().replace(/\((m|w|d|f|gn|all genders)[^)]*\)/g, "").replace(/\b(gmbh|ag|e\.?v\.?|mbh|kg|se|ltd|inc)\b/g, "").replace(/[^a-z0-9äöüß]+/g, "");
const plainLink = (u: string) => u.replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
const candKeys = (c: string[]) => [`t:${norm(c[1])}|${norm(c[0])}`, linkOf(c[7]) ? `u:${plainLink(linkOf(c[7]))}` : ""].filter(Boolean);

// The day's scrape candidates without ads already listed on an earlier day (same company and
// title, or same link) and without repeats within the day.
export function candidates(day: string, allDays: string[]): string[][] {
  const before = new Set(allDays.filter((d) => d < day).flatMap((d) => scrapeRows(d).flatMap(candKeys)));
  const out: string[][] = [];
  for (const c of scrapeRows(day)) {
    const keys = candKeys(c);
    if (keys.some((k) => before.has(k))) continue;
    keys.forEach((k) => before.add(k));
    out.push(c);
  }
  return out;
}

// The hiring company's website or career page; a web search when neither is known.
const companyCell = (company: string, adUrl: string, notes: string, fill?: string) => {
  const c = companyLink(company, adUrl, notes);
  return cell([link(c.label, c.url)], { fill });
};

const scoreOf = (l: Lead) => Number(l.MatchReason.match(/^(\d)/)?.[1] ?? 0);

// The lead Claude saved for a candidate, if any: same link, or same title and company.
export function leadFor(c: string[], all: Lead[]): Lead | undefined {
  const url = plainLink(linkOf(c[7]));
  const role = norm(c[0]);
  const company = norm(c[1]);
  return all.find((l) => {
    const lc = norm(l.Company);
    return (url && plainLink(linkOf(l.Link)) === url) ||
      (norm(l.Role) === role && company.length > 2 && lc.length > 2 && (lc.startsWith(company) || company.startsWith(lc)));
  });
}

// Which day's Word file each lead belongs to, so every lead is listed exactly once:
//  1. the day whose (kept) file already lists it, so a row never moves;
//  2. else the first day its ad appeared in the scrape;
//  3. else the date in "new <day>", or the day it first shows up in a job_leads.md copy.
// "open" = days whose file is (re)written now; a lead whose day is already closed goes to the
// next open day, so it is never left out.
export function assignDays(all: Lead[], dayList: string[], state: State, open: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  const asc = [...dayList].sort();
  const place = (k: string, d: string) => {
    if (out.has(k)) return;
    const day = open.has(d) ? d : asc.find((x) => x > d && open.has(x)) ?? today();
    out.set(k, day);
  };
  // A lead the user wrote a Word note for stays on that day, so the note stays in its column.
  for (const l of all) {
    const d = l.Notes.match(/\[Word (\d{4}-\d{2}-\d{2}): /)?.[1];
    if (d && asc.includes(d)) out.set(leadKey(l), d);
  }
  for (const d of asc) for (const s of Object.values(state[d] ?? {})) if (!out.has(s.key)) out.set(s.key, d);
  for (const d of asc) {
    for (const c of candidates(d, asc)) {
      const l = leadFor(c, all);
      if (l) place(leadKey(l), d);
    }
  }
  const snaps = days(`${DIR}/leads`).sort();
  for (const l of all) {
    const k = leadKey(l);
    if (out.has(k)) continue;
    const d = l.OutreachStatus.match(/^new (\d{4}-\d{2}-\d{2})/)?.[1] ??
      snaps.find((s) => readLeads(`${DIR}/leads/${s}.md`).some((x) => leadKey(x) === k));
    if (d) place(k, d);
  }
  return out;
}

async function save(doc: Document, file: string): Promise<boolean> {
  try {
    writeFileSync(file, await Packer.toBuffer(doc));
    return true;
  } catch (err) {
    console.error(`Could not write ${file} (open in Word?): ${(err as Error).message}`);
    return false;
  }
}

async function buildDay(day: string, all: Lead[], state: State, allDays: string[], assigned: Map<string, string>): Promise<number> {
  const known = (state[day] ??= {});
  // Best fit first.
  const leads = all.filter((l) => assigned.get(leadKey(l)) === day).sort((a, b) => scoreOf(b) - scoreOf(a));
  const children: (Paragraph | Table)[] = [heading(`Job-Hunt – Tagesbericht ${german(day)}`, HeadingLevel.HEADING_1)];

  const lines = reportLines(day);
  if (lines.length) {
    children.push(heading("Bericht"));
    for (const l of lines) {
      const top = /^\s*\d\.\s/.test(l);
      const label = l.match(/^(Window|From scrape|Found|Top leads|Reminders|Problems|Overview):?/);
      children.push(para([run(l.trim(), { bold: top || !!label, size: 18 })], 30));
    }
  } else {
    children.push(para([run("Für diesen Tag gibt es keinen Bericht des täglichen Laufs.", { italics: true })]));
  }

  children.push(heading(`Neue Leads (${leads.length})`));
  children.push(para([run("Schreib in „Meine Notizen“ oder ändere „Status“ (z. B. applied 2026-11-12) und speichere. Beim nächsten Lauf landet beides in job_leads.md.", { italics: true, color: "595959" })]));
  if (leads.length) {
    const rows = [headerRow([["Nr.", 5], ["Score", 4], ["Stelle", 13], ["Firma", 10], ["Firmen-Link", 6], ["Ort", 8], ["Bewertung", 21], ["Hinweise", 10], ["Status", 7], [NOTES_HEADER, 11], ["Link", 5]])];
    for (const l of leads) {
      const key = leadKey(l);
      const id = rowId(key);
      // The note typed in this day's file: from before the rebuild, else from job_leads.md.
      const synced = l.Notes.match(new RegExp(`\\[Word ${day}: ([^\\]]*)\\]`))?.[1] ?? "";
      known[id] ??= { key, notes: keptNotes.get(`${day}|${id}`) ?? synced, status: "" };
      known[id].status = l.OutreachStatus; // after sync, job_leads.md is the latest status
      const score = Number(l.MatchReason.match(/^(\d)/)?.[1] ?? 0);
      const url = linkOf(l.Link);
      const notes = l.Notes.replace(new RegExp(`\\s*;?\\s*\\[Word ${day}: [^\\]]*\\]`), "").trim();
      rows.push(new TableRow({
        children: [
          cell(id, { color: "7F7F7F" }),
          cell(score ? String(score) : "–", { fill: SCORE[score], bold: true }),
          cell(l.Role, { bold: true }),
          cell(l.Company),
          companyCell(l.Company, url, l.Notes),
          cell(l.Location),
          cell(l.MatchReason.replace(/^\d\s*–\s*/, "")),
          cell(notes),
          cell(l.OutreachStatus),
          cell(known[id].notes, { fill: "FFF2CC" }),
          cell(url ? [link("Anzeige öffnen", url)] : "–"),
        ],
      }));
    }
    children.push(table(rows));
  }

  const cands = candidates(day, allDays);
  children.push(heading(`Alle Kandidaten aus dem Scrape (${cands.length}, ungeprüft)`));
  children.push(para([run("Farbig mit ★ = von Claude als Lead übernommen; Farbe und Zahl zeigen den Score. Anzeigen, die schon an einem früheren Tag hier standen, sind ausgeblendet.", { italics: true, color: "595959" })]));
  if (cands.length) {
    const rows = [headerRow([["Lead", 5], ["Stelle", 20], ["Firma", 13], ["Firmen-Link", 7], ["Ort", 11], ["Stunden", 6], ["Gehalt", 7], ["Quelle", 9], ["Hinweise", 16], ["Link", 6]])];
    for (const c of cands) {
      const url = linkOf(c[7]);
      const lead = leadFor(c, all);
      const fill = lead ? SCORE[scoreOf(lead)] || "FDEBD9" : undefined;
      const f = (text: string, bold = false) => cell(text, { fill, bold });
      rows.push(new TableRow({
        children: [
          f(lead ? `★ ${scoreOf(lead) || ""}`.trim() : "", true), f(c[0], true), f(c[1]),
          companyCell(lead?.Company ?? c[1], lead ? linkOf(lead.Link) || url : url, lead?.Notes ?? "", fill),
          f(c[2]), f(c[3]), f(c[4]), f(c[6]), f(c[8] ?? ""),
          cell(url ? [link("Anzeige", url)] : "–", { fill }),
        ],
      }));
    }
    children.push(table(rows));
  }

  const doc = new Document({ creator: "job-hunt-agent", title: `Tagesbericht ${day}`, sections: [{ properties: landscape, children }] });
  return (await save(doc, `${WORD_DIR}/${day}.docx`)) ? leads.length : -1;
}

async function buildOverviewDoc(all: string[]) {
  const fileUrl = (p: string) => pathToFileURL(resolve(p)).href;
  const rows = [headerRow([["Datum", 12], ["Tagesbericht", 14], ["Kandidaten", 10], ["Gespeichert", 10], ["Bester Lead", 30], ["Probleme", 24]])];
  for (const d of all) {
    const report = read(`${DIR}/reports/${d}.md`);
    const kept = [...read(`jobs/${d}.md`).matchAll(/Kept: (\d+)/g)].reduce((n, m) => n + Number(m[1]), 0);
    const top = report.match(/^\s*1\.\s+(\d)\s+–\s+([^,–(]+)/m);
    const problems = report.match(/Problems:\s*([^\n]*)/)?.[1] ?? "";
    rows.push(new TableRow({
      children: [
        cell(german(d), { bold: true }),
        cell(existsSync(`${WORD_DIR}/${d}.docx`) ? [link("Word öffnen", fileUrl(`${WORD_DIR}/${d}.docx`))] : "–"),
        cell(kept ? String(kept) : "–"),
        cell(report.match(/Saved: (\d+)/)?.[1] ?? "–"),
        cell(top ? `${top[1]} – ${top[2].trim()}` : "–"),
        cell(problems.length > 140 ? `${problems.slice(0, 140)}…` : problems),
      ],
    }));
  }
  const children = [
    heading("Job-Hunt – Übersicht", HeadingLevel.HEADING_1),
    para([run("Eine Zeile pro Tag, neueste oben. „Word öffnen“ öffnet den Tagesbericht mit allen Stellen und Links. Notizen schreibst du im Tagesbericht in „Meine Notizen“. Diese Datei wird jeden Tag neu erstellt: bitte hier nichts eintragen.", { italics: true, color: "595959" })]),
    para([link("Aktuelle Liste aller Leads (job_leads.md)", fileUrl("job_leads.md"))]),
    table(rows),
  ];
  return save(new Document({ creator: "job-hunt-agent", title: "Job-Hunt Übersicht", sections: [{ properties: landscape, children }] }), `${DIR}/Uebersicht.docx`);
}

const keptNotes = new Map<string, string>(); // "<day>|<row id>" -> note typed in Word

// rebuild: earlier days to write again on purpose (after the sync, so no note is lost).
export async function buildWord(rebuild: string[] = []) {
  mkdirSync(WORD_DIR, { recursive: true });
  const log = await syncNotes();
  const state = loadState();
  // Today's file and files rebuilt on purpose take their leads afresh; notes already typed
  // there are kept and shown again if the lead stays on that day.
  for (const d of [today(), ...rebuild]) {
    for (const [id, s] of Object.entries(state[d] ?? {})) if (s.notes) keptNotes.set(`${d}|${id}`, s.notes);
    delete state[d];
  }
  const all = readLeads();
  const dayList = [...new Set([...days("jobs"), ...days(`${DIR}/reports`), ...days(`${DIR}/leads`)])].sort().reverse();
  const open = new Set(dayList.filter((d) => !existsSync(`${WORD_DIR}/${d}.docx`) || d === today() || rebuild.includes(d)));
  const assigned = assignDays(all, dayList, state, open);
  const built: string[] = [];
  for (const d of dayList) {
    // Earlier days are built once and then left alone, so nothing you wrote there is replaced.
    if (existsSync(`${WORD_DIR}/${d}.docx`) && d !== today() && !rebuild.includes(d)) continue;
    const n = await buildDay(d, all, state, dayList, assigned);
    if (n >= 0) built.push(`${d} (${n} leads)`);
  }
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  const overview = await buildOverviewDoc(dayList);
  return { log, built, overview };
}

if (import.meta.main) {
  if (process.argv.includes("--sync-only")) {
    const log = await syncNotes();
    console.log(log.length ? log.join("\n") : "No new notes in the Word files.");
  } else {
    const i = process.argv.indexOf("--rebuild");
    const rebuild = i > 0 ? (process.argv[i + 1] ?? "").split(",").filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
    const { log, built, overview } = await buildWord(rebuild);
    if (log.length) console.log(log.join("\n"));
    console.log(`Word day files written: ${built.join(", ") || "none"}; overview ${overview ? "written" : "NOT written (close it in Word)"}: ${DIR}/Uebersicht.docx`);
  }
}
