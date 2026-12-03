# Weekly run prompt

Open Claude Code in this project folder and paste everything inside the box.

```text
Run my weekly job hunt.

1. Profile check. Read job_search_profile.md and show me a 5-line summary: target roles, work mode, hours, countries, industries to avoid. Ask me whether anything has changed. Wait for my answer. If I give changes, update job_search_profile.md and show me what you changed before continuing.

2. Search. Follow daily_job_hunt_workflow.md steps 1–18, with the search window set to the last 7 days. Start from the daily scrape results in jobs/ and only search further where the workflow says so. Open and read every ad before keeping it. Never invent leads.

3. Save. Add the new leads to job_leads.md and set "Last run:" to today. Don't change my OutreachStatus or Notes.

4. Reminders. Do steps 19–21: follow-ups due, deadlines in the next 7 days, and leads still "new" after 7 days.

5. Outreach draft. Pick the highest-scoring lead with status "new" (on a tie, the one closest to my experience in profile/profile.md). Draft one outreach email under 200 words in the ad's language, using only facts from profile/profile.md. End it with a clear ask about the open points from job_search_profile.md (e.g. hours or work mode), plus a short call. Save it to drafts/<company>-<role>.md, then run `bun run letter drafts/<company>-<role>.md` to turn it into a formal Word letter (drafts/<company>-<role>.docx). Don't send it.

6. Report. Use the report format from step 22, then add:
   - which lead got the draft and why
   - anything in my profile that looks too narrow or too broad

Don't apply, send messages, or sign in anywhere. Ask before committing anything.
```
