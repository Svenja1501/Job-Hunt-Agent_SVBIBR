// Public LinkedIn job ads found through Google (via SearchAPI), without signing in to LinkedIn.
// Google's result title is "<role> bei <company> — <city> | LinkedIn" (or "at" in English);
// only direct linkedin.com/jobs/view links are kept, never Google redirect links.

import type { Job } from "./filter";

export function fromLinkedinResult(r: { title?: string; link?: string; snippet?: string }): Job | undefined {
  const link = r.link ?? "";
  if (!/^https:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\/jobs\/view\//.test(link)) return undefined;
  let title = (r.title ?? "").replace(/\s*\|\s*LinkedIn.*$/i, "").trim();
  let location = "";
  const city = title.match(/\s+[—–]\s+([^—–]+)$/);
  if (city) { location = city[1].trim(); title = title.slice(0, city.index).trim(); }
  let company = "";
  const at = title.match(/^(.*)\s+(?:bei|at)\s+(.+?)(?:\s*\.\.\.)?$/);
  if (at) { title = at[1].trim(); company = at[2].trim(); }
  // The URL slug ends in "...-at-<company>-<id>"; use it when the title was cut off.
  const slug = decodeURIComponent(link.split("/jobs/view/")[1] ?? "").replace(/[/?].*$/, "");
  if (!company) company = slug.match(/-at-(.+)-\d+$/)?.[1].replace(/-/g, " ") ?? "";
  const id = slug.match(/(\d{6,})$/)?.[1] ?? slug;
  if (!title) return undefined;
  return {
    job_id: `linkedin:${id}`,
    title,
    company_name: company || "(see ad)",
    location: location || "LinkedIn (see ad)",
    via: "LinkedIn (public ad via Google)",
    description: r.snippet,
    remoteUnknown: true,
    apply_options: [{ title: "LinkedIn", link: link.replace(/\?.*$/, "") }],
  };
}
