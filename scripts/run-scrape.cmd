@echo off
rem Daily scrape, started by Windows Task Scheduler (task "JobHuntAgent\DailyScrape").
rem Runs from the project folder so Bun finds .env; output is appended to jobs\scrape.log.
cd /d "%~dp0.."
rem Clear keys inherited from Windows settings so the keys in .env are used.
set SERPAPI_API_KEY=
set SEARCHAPI_API_KEY=
if not exist jobs mkdir jobs
"%USERPROFILE%\.bun\bin\bun.exe" run scrape >> jobs\scrape.log 2>&1
