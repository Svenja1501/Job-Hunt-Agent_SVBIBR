// Turns an outreach draft (drafts/<company>-<role>.md) into a formal letter as Word file
// (drafts/<company>-<role>.docx), laid out after DIN 5008: sender, recipient, place and date,
// subject in bold, text, closing and name. Nothing is sent.
// Sender details come from profile/contact.md (git-ignored; lines like "Name: …", "Straße: …",
// "PLZ Ort: …", "Telefon: …", "E-Mail: …"). Missing details stay as [placeholders] to fill in.
// Run: bun run letter drafts/<file>.md   (or without a file: every draft that has no .docx yet)

import { AlignmentType, Document, Packer, Paragraph, TextRun } from "docx";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const FONT = "Calibri";
const t = (text: string, o: { bold?: boolean; size?: number } = {}) => new TextRun({ text, bold: o.bold, size: o.size ?? 22, font: FONT });
const p = (children: TextRun[], o: { after?: number; right?: boolean } = {}) =>
  new Paragraph({ children, spacing: { after: o.after ?? 0, line: 276 }, alignment: o.right ? AlignmentType.RIGHT : AlignmentType.LEFT });
const lines = (rows: string[], o: { right?: boolean; size?: number } = {}) => rows.map((r) => p([t(r, { size: o.size })], { right: o.right }));

function contact(): Record<string, string> {
  const file = "profile/contact.md";
  const out: Record<string, string> = {};
  if (!existsSync(file)) return out;
  for (const m of readFileSync(file, "utf8").matchAll(/^[-*\s]*([A-Za-zÄÖÜäöüß. -]+):\s*(.+)$/gm)) out[m[1].trim().toLowerCase()] = m[2].trim();
  return out;
}

export type Draft = { company: string; role: string; subject: string; salutation: string; body: string[]; closing: string; name: string; address: string[]; english: boolean };

export function parseDraft(md: string): Draft {
  const text = md.replace(/\r/g, "");
  const head = text.match(/^#\s*(?:Outreach draft|Entwurf)[^:]*:\s*(.+)$/m)?.[1] ?? "";
  const [company, ...roleParts] = head.split(/\s+[–-]\s+/);
  const letterPart = text.split(/^---\s*$/m).pop() ?? text;
  const subject = letterPart.match(/\*\*(?:Betreff|Subject):\*\*\s*(.+)/)?.[1].trim() ?? "";
  const address = (text.match(/^(?:Anschrift|Address):\s*(.+)$/m)?.[1] ?? "").split(/\s*[,;]\s*/).filter(Boolean);
  const body: string[] = [];
  let salutation = "";
  let closing = "";
  let name = "";
  const paras = letterPart.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  for (const para of paras) {
    if (/^\*\*(Betreff|Subject):/.test(para)) continue;
    if (!salutation && /^(Sehr geehrte|Liebe|Hallo|Guten Tag|Dear|Hello|Hi)\b/.test(para)) { salutation = para; continue; }
    const close = para.match(/^(Mit freundlichen Grüßen|Viele Grüße|Beste Grüße|Freundliche Grüße|Kind regards|Best regards|Sincerely|Yours sincerely)\s*\n?([^\n]*)/);
    if (close) { closing = close[1]; name = close[2].trim(); break; }
    if (salutation) body.push(para.replace(/\n/g, " "));
  }
  return {
    company: company?.trim() ?? "", role: roleParts.join(" – ").trim(), subject, salutation, body, closing, name, address,
    english: /^(Dear|Hello|Hi)\b/.test(salutation),
  };
}

export function letterDoc(d: Draft, c = contact(), date = new Date()): Document {
  const de = !d.english;
  const name = c.name ?? (d.name || "[Vor- und Nachname]");
  const sender = [name, c["straße"] ?? c.strasse ?? c.street ?? "[Straße Hausnummer]", c["plz ort"] ?? c.ort ?? c.city ?? "[PLZ Ort]",
    c.telefon ?? c.phone ?? "[Telefon]", c["e-mail"] ?? c.email ?? "[E-Mail]"];
  const place = (c["plz ort"] ?? c.ort ?? "").replace(/^\d{4,5}\s*/, "") || "[Ort]";
  const day = date.toLocaleDateString(de ? "de-DE" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
  const recipient = [d.company || "[Firma]", ...(d.address.length ? d.address : [de ? "[Ansprechperson, falls in der Anzeige genannt]" : "[Contact person, if named in the ad]", de ? "[Straße Hausnummer]" : "[Street]", de ? "[PLZ Ort]" : "[Postcode City]"])];
  const children = [
    ...lines(sender, { right: true, size: 20 }),
    p([t("")], { after: 480 }),
    p([t(`${sender[0]} · ${sender[1]} · ${sender[2]}`, { size: 14 })], { after: 60 }),
    ...lines(recipient),
    p([t("")], { after: 480 }),
    p([t(`${place}, ${day}`)], { right: true, after: 480 }),
    p([t(d.subject || (de ? `Ihre Stelle als ${d.role}` : `Your vacancy: ${d.role}`), { bold: true })], { after: 360 }),
    p([t(d.salutation || (de ? "Sehr geehrte Damen und Herren," : "Dear Sir or Madam,"))], { after: 240 }),
    ...d.body.map((b) => p([t(b)], { after: 200 })),
    p([t(d.closing || (de ? "Mit freundlichen Grüßen" : "Kind regards"))], { after: 720 }),
    p([t(name)]),
  ];
  return new Document({
    creator: name,
    title: d.subject,
    sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1418, right: 1134 } } }, children }],
  });
}

async function convert(file: string) {
  const out = file.replace(/\.md$/, ".docx");
  writeFileSync(out, await Packer.toBuffer(letterDoc(parseDraft(readFileSync(file, "utf8")))));
  console.log(`Wrote ${out}`);
}

if (import.meta.main) {
  const files = process.argv.slice(2).filter((a) => a.endsWith(".md"));
  const todo = files.length ? files : existsSync("drafts") ? readdirSync("drafts").filter((f) => f.endsWith(".md") && !existsSync(`drafts/${f.replace(/\.md$/, ".docx")}`)).map((f) => `drafts/${f}`) : [];
  for (const f of todo) await convert(f);
  if (!todo.length) console.log("No new drafts to convert.");
}
