# Daily job hunt workflow

Run every step in order. If a step fails, write down which and why for the report, then continue.
Never apply, send messages, sign in, create accounts, or invent leads, salaries or contacts.

## Setup

1. Run `bun run word --sync-only` first: it copies notes and status changes the user typed into the Word day files (`overview/word/*.docx`) into `job_leads.md`, and adds career pages the scrape keeps failing to read (blocked on 2+ days, other errors on 3+ days) to the "Check by hand" list. Mention new rows in the report's Problems line. Then read `job_search_profile.md`, `profile/profile.md` and `job_leads.md` in full.
2. Read the date after `Last run:` in `job_leads.md`. Search window = that date to today. If empty: last 3 days.
3. List every company + role already in `job_leads.md`.

## Search

4. **Start from the daily scrape.** First run `bun run fetch-jobs` to download new cloud scrape results into `jobs/` (if it fails, note it under Problems and continue). Then read every `jobs/YYYY-MM-DD.md` dated inside the search window, including any "Later run" sections. Each table row is a candidate: keep its link, hours, salary, posting date and flags. These are unverified; step 9 still applies.
5. Read `jobs/scrape.log` for the window. Note any day with no run, "error" or "failed" for the report's Problems line.
6. **Top up with your own search only if** a day in the window has no scrape results, fewer than 5 candidates are left after step 8, or the user asks for a wider search. Then:
   - Queries: for each primary search term in `job_search_profile.md`, `<term> remote` in the profile's languages (without hours words, so ads with other hours are found too).
   - Sites: the job boards listed in `job_search_profile.md` (public pages only).
   - Skip any page behind a login. Do not work around it.
7. Keep ads posted inside the search window, or with no date that are still open.
8. Drop candidates whose company + role is already in `job_leads.md`, and merge duplicates (the same job listed on several sites): keep the employer's own page or the most complete ad.

## Check each ad

9. Open the ad and read the full text. Never decide from a title or snippet.
10. Drop the ad if **any** of these are true, and note the reason:
    - a. Not fully remote (hybrid, on-site, "x days in office"), unless the profile allows hybrid for that place.
    - b. Breaks the profile's country rules (e.g. remote only possible from a country the profile excludes, or a work permit there is required). For other foreign ads, check that remote work from the profile's home country is possible.
    - c. Junior, trainee or Ausbildung.
    - d. Includes leading a team or managing people.
    - e. Employer is in tobacco, alcohol, military, armed forces or defense.
11. For each ad you keep, write down:
    - link
    - company
    - role
    - location
    - hours (or "full-time only")
    - salary (if listed)
    - deadline (if listed)
    - company website, when the ad or the company's profile on the job board shows it (never guessed; for a recruiter ad, the recruiter's site)
    - systems (SAP, NetSuite, DATEV, …)
    - language of the ad

## Score

12. Give each kept ad the highest score that fits:

    | Score | Rule |
    |---|---|
    | 5 | Primary role + the profile's hours + the profile's preferred systems or extras |
    | 4 | Primary role + the profile's hours, one extra missing |
    | 3 | Primary role, other hours than the profile asks for; or "also interested" role with the profile's hours |
    | 2 | "Also interested" role, other hours |
    | 1 | Passes all checks but weak match |

13. Write 2–3 reasons per score. Each reason names a fact from the ad or `profile/profile.md` (e.g. "invoice processing in the ERP system you used at a previous employer").
14. If the profile asks for different hours than the ad offers, add the note "ask about hours" to Notes. Other hours are never a reason to drop an ad.

## Save

15. In `job_leads.md`, add one table row per new lead at the top of the leads table (the one below `Last run:`, not the "Check by hand" list, which only the user changes):
    - **Source:** site name (e.g. StepStone); for scrape results `Google Jobs via <Via column>`
    - **Role, Company, Location, Link:** from the ad
    - **MatchReason:** `<score> – <reasons>`
    - **Notes:** hours (or "ask about hours"), `web: <company website>` if found in step 11, salary, `deadline YYYY-MM-DD`, systems
    - **OutreachStatus:** `new <today>`
16. Keep each cell on one line; replace any `|` in ad text with `/`.
17. Do not delete rows. Do not change Notes or OutreachStatus the user wrote.
18. Set `Last run:` to today's date (YYYY-MM-DD).

## Reminders

Skip a lead in steps 19–21a when the user closed it: its Notes contain "Kein Interesse" or "Geschlossen" (any case, also inside a `[Word …: …]` note), or OutreachStatus is `not interested` or `rejected`. No deadline, follow-up, decide or part-time reminder is listed for it. Leave the lead and its notes as they are.

19. OutreachStatus `applied <date>` with the date 10+ days ago → "follow up".
20. Notes has `deadline <date>` in the next 7 days and status is not `applied` or later → "deadline".
21. OutreachStatus `new <date>` with the date 7+ days ago → "decide".
21a. Notes has "ask about hours" and OutreachStatus is `new` (not yet applied or contacted) → "ask about hours: before applying, ask whether the profile's hours are possible".

## Report

22. Reply in chat with exactly this:

    ```
    Window: <from> – <to>
    From scrape: <n> | From own search: <n>
    Found: <n> | Dropped: <n> (<reason>: <n>, …) | Saved: <n>

    Top leads:
    1. <score> – <company>, <role> – <link>
       <reasons>
    (up to 3)

    Reminders:
    - follow up: <company, role>
    - deadline <date>: <company, role>
    - decide: <company, role>
    - ask about hours: <company, role>

    Problems: <steps or sites that failed, or "none">

    Overview: overview/index.md
    ```

    Then save it for the overview: write the report (heading `# Daily run <today>`, the block above, plus any short notes) to `overview/reports/<today>.md`, copy `job_leads.md` to `overview/leads/<today>.md`, and run `bun run overview` to rebuild `overview/index.md`, then `bun run word` to write today's Word file (`overview/word/<today>.docx`) and the Word overview (`overview/Uebersicht.docx`). On a second run the same day, append to the report file instead of overwriting it.

## Weekly part (same run)

23. On Sundays, or when no file in `overview/reports/` from the last 7 days has a "## Weekly run" heading, continue in the same run with `weekly_run_prompt.md`: step 1 without waiting (profile summary and questions at the top of the weekly part), step 4 (reminders), step 5 (outreach draft and `bun run letter`), step 6 (report additions), with a 7-day window for the summary. Its search (step 2) and saving (step 3) are already done by steps 4–18 above. Append the weekly part under `## Weekly run <today>` to `overview/reports/<today>.md`, then run `bun run word` again. There is no separate weekly task, so two runs never edit `job_leads.md` at once.

## Only when asked

24. Draft materials for a lead the user picks: save to `drafts/<company>-<role>.md` a cover letter in the ad's language and a list of suggested CV changes. Use only facts from `profile/profile.md`. Do not send anything.
