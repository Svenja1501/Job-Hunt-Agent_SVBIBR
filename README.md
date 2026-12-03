# Job-Hunt-Agent

Ein persönlicher KI-Agent für die Jobsuche: Er sucht jeden Tag in vielen Quellen nach Stellen, sortiert unpassende aus, lässt jede übrig gebliebene Anzeige von Claude lesen und bewerten und legt das Ergebnis als übersichtlichen Word-Bericht ab. Bewerben, Nachrichten schreiben oder sich irgendwo anmelden tut er nie – jede Entscheidung bleibt bei mir.

Gebaut für eine konkrete Suche: **remote Stellen in der Buchhaltung** (Debitoren, Kreditoren, Finanzbuchhaltung). Suchbegriffe und Regeln stehen in `scrape.config.json` und lassen sich für andere Berufe anpassen.

> Dieses Repository ist eine bereinigte Kopie meines privaten Projekts: ohne Lebenslauf, Suchprofil, gespeicherte Stellen, Firmenliste und Zugangsdaten.

## Was der Agent macht

```
GitHub Actions (jeden Morgen)               Claude Code (geplanter Lauf, 10 Uhr)
─────────────────────────────               ────────────────────────────────────
Google Jobs (SerpApi)            ┐          1. Ergebnisse herunterladen
8 Remote-Jobbörsen (offene APIs) │ Filter   2. jede Anzeige vollständig lesen
Karriereseiten (9 Bewerbungs-    ├────────▶ 3. aussortieren (nicht remote, falsches Land …)
  systeme + eigene Seiten)       │ → Liste  4. bewerten 1–5, mit Begründung aus dem Profil
öffentliche LinkedIn-Anzeigen    ┘          5. Leads speichern, Erinnerungen, Bericht
  (über Google)                             6. Word-Tagesbericht + Übersicht
                                            7. sonntags: Wochenrückblick + Anschreiben-Entwurf
```

- **Suchen** (`scripts/scrape.ts`): Google Jobs über SerpApi (die Suchen wechseln sich ab, damit das Gratis-Kontingent reicht), die Jobbörsen We Work Remotely, Remote OK, Remotive, Himalayas, Working Nomads, Jobicy, Arbeitnow und goodjobs, Karriereseiten auf Personio, Ashby, Greenhouse, Lever, Recruitee, BambooHR, Rippling, JOIN und Workday, eingebettete Bewerbungs-Widgets auf Firmenseiten sowie öffentliche LinkedIn-Anzeigen über eine Google-Suche.
- **Filtern** (`scripts/filter.ts`): nur Buchhaltungsrollen, keine Junior- oder Führungsrollen, Arbeitsort, Länder, Stunden und Branchen nach eigenen Regeln (`scrape.config.json`), keine Doppelten über mehrere Seiten und Tage.
- **Prüfen und bewerten**: Claude folgt Schritt für Schritt `daily_job_hunt_workflow.md`, liest jede Anzeige und begründet jede Bewertung mit Fakten aus Anzeige und Profil. Nichts wird erfunden; jeder Lead hat einen echten Link.
- **Ergebnisse**: ein Word-Tagesbericht pro Tag (`scripts/word.ts`) mit allen Stellen, Links, Firmen-Link, Score-Farben und einer Spalte für eigene Notizen. Notizen und Status, die ich in Word eintrage, werden beim nächsten Lauf automatisch in die Lead-Liste übernommen. Dazu eine Word-Übersicht mit einem Link pro Tag und sonntags ein Anschreiben-Entwurf als Brief nach DIN 5008 (`scripts/letter.ts`), der nie verschickt wird.
- **Wartung**: Karriereseiten, die dauerhaft blockieren, kommen automatisch auf eine Liste zum Selbst-Prüfen. Ist das SerpApi-Kontingent aufgebraucht, werden die verpassten Suchen nachgeholt, sobald es wieder da ist.

## Warum ich ihn gebaut habe

Passende Stellen – remote und in meinem Fachgebiet – sind über Dutzende Jobbörsen und Firmen-Karriereseiten verstreut, und viele erscheinen gar nicht auf den großen Portalen. Jeden Tag alles von Hand durchzusehen hat viel Zeit gekostet, und gute Anzeigen sind trotzdem durchgerutscht. Ich wollte ein System, das die Fleißarbeit übernimmt, aber jede Entscheidung bei mir lässt – und dabei lernen, wie man mit einem KI-Agenten ein echtes, täglich laufendes Werkzeug baut.

## Was ich dabei gelernt habe

- **Zugangsdaten gehören nie ins Repository**, auch nicht in alte Commits. API-Keys liegen lokal in `.env` (git-ignoriert) und in der Cloud als GitHub-Secrets. Für die Anthropic-API habe ich Workload Identity Federation ausprobiert: kurzlebige Tokens statt gespeicherter Schlüssel.
- **Persönliche Daten trennen**: Lebenslauf, Suchprofil, Leads, Berichte und Entwürfe sind git-ignoriert. Für dieses öffentliche Repository habe ich eine eigene, bereinigte Kopie angelegt, statt die Historie des privaten Projekts umzuschreiben.
- **Kontingente einplanen**: Das SerpApi-Gratis-Kontingent (250 Suchen im Monat) war schneller weg als berechnet. Daraus wurden ein Suchplan mit Puffer und ein automatisches Nachholen verpasster Suchen.
- **Fair abrufen**: offene Schnittstellen nutzen, wo es sie gibt, `robots.txt` respektieren, Sperren nicht umgehen und sich nie für mich anmelden. Was blockiert ist, prüfe ich selbst.
- **GitHub Actions im Detail**: Der Cache hängt an den gespeicherten Pfaden; wer einen Pfad ergänzt, verliert die alten Daten. Geplante Läufe starten oft mit Verspätung.
- **Ein Agent braucht klare Regeln und Tests**: Der Ablauf steht als nummerierte Schritte in Markdown, die Filter sind mit `bun test` abgesichert, und jede Bewertung muss begründet werden. So ließen sich neue Regeln schnell und nachvollziehbar einbauen.
- **Automatisierung braucht einen laufenden Rechner**: Geplante Claude-Läufe starten nur, wenn die App offen und der PC wach ist. Autostart und Energieeinstellungen waren genauso wichtig wie der Code.

## Einrichten

Voraussetzungen: [Bun](https://bun.sh), [Claude Code](https://claude.com/claude-code), optional die GitHub CLI (`gh`).

```bash
bun install
cp templates/job_search_profile.example.md job_search_profile.md
cp templates/job_leads.example.md job_leads.md
cp .env.example .env
```

1. `job_search_profile.md` ausfüllen (Zielrollen, Arbeitsort, Stunden, Länder, Ausschlüsse) und `profile/profile.md` aus dem eigenen Lebenslauf anlegen; Claude kann das übernehmen.
2. In `.env` die Schlüssel für [SerpApi](https://serpapi.com) und [SearchAPI](https://www.searchapi.io) eintragen.
3. Firmen, deren Karriereseiten täglich gelesen werden sollen, in `scrape.config.json` unter `watchCompanies` eintragen, zum Beispiel:
   ```json
   { "name": "Beispiel GmbH", "ats": "personio", "id": "beispiel-gmbh" },
   { "name": "Example Inc", "ats": "greenhouse", "id": "exampleinc" },
   { "name": "Muster AG", "ats": "page", "id": "muster.de", "url": "https://www.muster.de/karriere" }
   ```
4. Testen und einmal lokal suchen:
   ```bash
   bun test
   bun run scrape
   ```
5. Für den täglichen Lauf in der Cloud die Secrets `SERPAPI_API_KEY` und `SEARCHAPI_API_KEY` im Repository anlegen und in `.github/workflows/daily-scrape.yml` den Zeitplan einschalten. `bun run fetch-jobs` lädt die Ergebnisse herunter.
6. In Claude Code einen täglichen geplanten Lauf anlegen, der `daily_job_hunt_workflow.md` folgt. `weekly_run_prompt.md` enthält den Wochenteil.

## Dateien

| Datei | Zweck |
|---|---|
| `daily_job_hunt_workflow.md` | Der tägliche Ablauf, dem Claude Schritt für Schritt folgt |
| `weekly_run_prompt.md` | Wochenrückblick mit Profil-Check und Anschreiben-Entwurf |
| `scrape.config.json` | Suchbegriffe, Länder, Filterwörter, Jobbörsen, Firmenliste |
| `scripts/` | Suche, Filter, Jobbörsen, Word-Berichte, Briefe und Tests |
| `templates/` | Leere Vorlagen für Suchprofil, Lead-Liste und Kontaktdaten |
| `CLAUDE.md` | Regeln für Claude in diesem Projekt |

Persönliche Dateien (`job_search_profile.md`, `job_leads.md`, `profile/`, `drafts/`, `overview/`, `jobs/`, `.env`) stehen in `.gitignore` und gehören nie ins Repository.
