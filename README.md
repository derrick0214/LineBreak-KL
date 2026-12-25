# LineBreak KL

**Website**: https://linebreak-kl-579619937477.asia-southeast1.run.app. See `docs/DEPLOY.md` for how to update it.

When an LRT line breaks in Kuala Lumpur, LineBreak KL tells the operations controller where whole trains will be emptied, where to send buses, and how many buses are missing. It is a simulation built on public data. It is a student project, not affiliated with Rapid KL or Prasarana.

## Run it

You need Node.js. Python is only needed for the reference calculation and the exam.

```
npm install
npm run dev
```

Open http://localhost:5173. It also works without a network, only without streets and buildings.

"Watch demo" in the top bar plays the 3:20 demo video, with chapters and subtitles in English, Chinese and Malay.

It opens on "Cut a line": click any track on the map. For the real disruptions, point at "Past disruptions" in the top bar and pick a date. A page can also be opened directly, for example http://localhost:5173/#2026-12-08 or http://localhost:5173/#pick/KJ14-KJ15.

The sun/moon button in the top bar switches between day and night. It opens at night and remembers the choice in that browser. The video of the talk uses night.

## The talk

- The old 90-second story has no button any more, only the address http://localhost:5173/#talk. Space plays and pauses, the arrow keys jump a part, Esc leaves.
- What to say and likely questions: `docs/TALK.md`. Trying it on someone new: `docs/TRY.md`.

```
npm run offline    # makes offline/LineBreak-KL.html, opens with a double click, no network needed
npm run record     # records the old 90-second story as offline/LineBreak-KL-90s.mp4, about 1 minute
```

`offline/` is large and is not uploaded. Make the offline version again after changing the look. It also puts a copy of the demo video beside the page: keep both files in the same folder.

The demo video is `public/demo-sharp.mp4` (VP9), with `public/demo.mp4` (H.264, less sharp) for devices that cannot play it. Its chapters and subtitles are in `src/ui/demo-text.json`. The voice in it is AI-generated (ILMU, ilmu-tts-v2.1). On devices that cannot draw the 3D map it is shown instead of the map.

## Let AI read sentences and notices (optional)

Copy `.env.example` to `.env`, fill in your own ILMU API key (console.ilmu.ai) and restart `npm run dev`. It also works without a key: the same form is filled in by hand.

```
npm run exam practice        # practice questions, AI and rules side by side
npm run exam freeze speech   # freeze the prompt
npm run exam blind speech    # the blind test, taken once only
```

Before the blind test on notices, two people have to fill in `exam/unseen_answers.csv` and save the originals as `exam/texts/<number>.txt`.

Controllers in Malaysia mix Malay, English and Chinese. That is why the exam questions, the prompt that sat the exam, and the example sentence in the story contain Chinese. Everything else is in English.

## Tests

```
npm install
npm test
npm run e2e    # opens the pages in Edge
```

If PowerShell on Windows says it cannot run scripts, use `npm.cmd` instead of `npm`.

## What is inside

| Path | Content |
|---|---|
| `PROMPT.md` | The prompts used to start each stage |
| `CLAUDE.md` | Rules that Claude Code reads every time |
| `docs/PLAN.md` | The plan |
| `docs/FINDINGS.md` | Verified numbers, and what must not be claimed |
| `data/` | Stations, lines, passengers, the 4 disruptions, assumptions |
| `src/engine/` | The calculation: switching lines, dispatch, backlog, range of missing buses |
| `src/story/` | How the disruptions are told: chapters, notices, the numbers at every moment |
| `src/ui/` | The dispatch panel, the top bar and the timeline |
| `src/scene/` | The 3D map, the break, the columns of people |
| `src/data/` | Reading the data |
| `src/reading/` | Forms for sentences and notices, which become numbers only after confirming |
| `server/` | The server: asks the AI to fill in the form. The key is used only here |
| `scripts/` | Tools for the exam, the offline version, the video and the city-centre buildings |
| `tests/` | Tests of the calculation against the reference answers |
| `e2e/` | Tests in a real browser |
| `reference/` | The reference calculation and its 26 tests |
| `exam/` | Questions and answers for testing the AI |

## Data sources

- Passengers: data.gov.my, Rapid Rail daily station to station, 1 January to 23 December 2026
- Network and timetable: data.gov.my GTFS, downloaded 4 December 2026, CC BY 4.0
- Hourly shares: data.gov.my, KTM Komuter 2025, CC BY 4.0
- Disruptions: Rapid KL notices and news, links in `data/incidents.json`
- Base map and building heights: © OpenStreetMap contributors (ODbL), through OpenFreeMap

Name these sources when showing the project. This is a student project, not affiliated with Rapid KL or Prasarana.
