# CLAUDE.md

Guidance for Claude Code in this repository: a personal job-hunt agent. Claude follows the Markdown files below; the user makes every decision.

## Core files

| File | Role | How to use it |
|---|---|---|
| `job_search_profile.md` | Target roles, locations, hours, constraints | The standard every lead is judged against. Read it first, every run. Never edit it without being asked. |
| `profile/profile.md` | Background from the user's CV | Evidence for scores and drafts. |
| `daily_job_hunt_workflow.md` | The daily procedure | Follow its steps in order. If a step can't be done, say so. |
| `job_leads.md` | Saved leads and notes | Add leads, update statuses. Never delete or overwrite the user's own notes; check for duplicates (same company + role). |
| `weekly_run_prompt.md` | The weekly part | Do exactly what it says. |

If a personal file is missing, offer to create it from `templates/`.

## Rules

- Suggest and draft only. Never apply, send messages or emails, or sign in to job sites or accounts for the user.
- Every score comes with short reasons tied to `job_search_profile.md` and `profile/profile.md`.
- Only list leads with a real source. Never invent jobs, companies, salaries or contacts.
- Personal data stays local: `job_search_profile.md`, `job_leads.md`, `profile/`, `drafts/`, `overview/`, `jobs/` and `.env` are git-ignored and must never be committed.
- Read API keys from `.env` or the environment; never print them or put them in tracked files. Ask before committing or pushing.
- Respect `robots.txt` and blocks: don't work around them; list blocked sites for the user to check by hand.

## Code

- `bun run scrape` (`scripts/scrape.ts`): Google Jobs via SerpApi (`scripts/serpapi-plan.ts` plans the day's searches within the monthly allowance and catches up after an empty month), remote job boards (`scripts/boards.ts`), career pages of the companies in `watchCompanies` (`scripts/companies.ts`), a career-site and LinkedIn search via SearchAPI (`scripts/linkedin.ts`). Filters in `scripts/filter.ts`; results in `jobs/YYYY-MM-DD.md`; `jobs/seen.json` remembers ads already reported.
- `bun run word` (`scripts/word.ts`): Word day files and overview in `overview/`; notes and status typed in Word are synced back into `job_leads.md`. `bun run letter` (`scripts/letter.ts`): outreach draft to a DIN 5008 letter. `bun run handcheck`: blocked career pages go to the "Check by hand" list.
- `bun test` covers filters, boards, the search plan and the Word sync.
- `.github/workflows/daily-scrape.yml` runs the scrape in the cloud (secrets `SERPAPI_API_KEY`, `SEARCHAPI_API_KEY`); `bun run fetch-jobs` downloads the results. Adding a path to its cache changes the cache version and loses `jobs/seen.json`.
