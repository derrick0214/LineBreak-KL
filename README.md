# LineBreak KL

**Website: https://linebreak-kl-579619937477.asia-southeast1.run.app**

For subtitles in English, Chinese or Malay, open the website and press "Watch demo".

## What is LineBreak KL?

You run the trains in Kuala Lumpur. A line has just broken. Thousands of people are waiting, and you have six buses. Where do you send them?

LineBreak KL helps the operations controller answer three questions when an LRT line breaks:

1. **Where will people be let off?** Trains cannot pass the break, so they turn back and everyone has to get off.
2. **Where should the buses go?** A plan for every station, every ten minutes.
3. **How many buses are missing?** Always a range, so the controller knows how much help to ask for.

## Why it is needed

On 26 November 2026 the Kelana Jaya line lost power between Lembah Subang and Subang Jaya. Of the four stations hit, the two where trains turned back had only about 36% of the entries. By our model they had over 60% of the people who needed a shuttle. Count only who walks in, and you miss them.

On 8 December the same line failed again, and the notices listed six buses. In our simulation the peak needed 22 to 52. We tried an even split, a split by station entries, and our own method. If the line stays cut for three hours, all three leave 5,338 people waiting. No way of sending six buses would have been enough. The first move is to call for help:

| Buses, 8 December (simulated) | People still waiting after 3 hours |
|---|---|
| 6 | 5,338 |
| 10 more | 3,847 |
| 20 more | 2,355 |
| 30 more | 864 |

## What it can do

- **Replay four real disruptions of 2026** on a 3D map: a power loss, a signal fault, a train that stopped in the evening rush, and a derailment that cut two lines at once.
- **Cut any track yourself.** Click it, and see who can switch to another line and who needs a shuttle.
- **Read a Malay notice.** AI fills in where trains turn back and quotes the words it used. A person checks it before the line is cut.
- **Understand how people here talk.** The controller can type one sentence in mixed Malay, Chinese and English. What is not clear stays blank, and the AI says what to ask.
- **Show both sides when official statements disagree.** It never picks one for you.
- **Change every assumption**: round trip, bus size, direction, shuttle trains, repair time, buses that arrive later.
- **Say when not to trust it.** Where the data is too thin, it tells you not to plan buses from it.

## What it is not

- **It is a simulation**, built on public data. There are no live train positions and no hourly counts for the LRT.
- **AI does no arithmetic.** It only turns text into a form, and a person confirms it. The plan comes from fixed calculations that are tested against a separate version in Python.
- **No control room has tested it yet.** Nobody has ever sent buses by it.
- **It is a student project**, not affiliated with Rapid KL or Prasarana.

The numbers, how they were checked, and what must not be claimed are in [docs/FINDINGS.md](docs/FINDINGS.md).

## Run it

You need Node.js. Python is only needed for the reference calculation.

```
npm install
npm run dev
```

Open http://localhost:5173. It also works without a network, only without streets and place names.

It opens on "Cut a line": click any track on the map. For the real disruptions, point at "Past disruptions" in the top bar and pick a date. A page can also be opened directly, for example http://localhost:5173/#2026-12-08 or http://localhost:5173/#pick/KJ14-KJ15. The sun/moon button switches between day and night.

How to update the website: [docs/DEPLOY.md](docs/DEPLOY.md).

## The offline version and the video

```
npm run offline    # makes offline/LineBreak-KL.html, opens with a double click, no network needed
```

It also puts a copy of the demo video beside the page: keep both files in the same folder. `offline/` is large and is not uploaded.

The demo video is `public/demo-sharp.mp4` (VP9), with `public/demo.mp4` (H.264, less sharp) for devices that cannot play it. Its subtitles are in `src/ui/demo-text.json`. The voice in it is AI-generated (ILMU, ilmu-tts-v2.1).

What to say on stage and likely questions: [docs/TALK.md](docs/TALK.md). Trying it on someone new: [docs/TRY.md](docs/TRY.md). The old 90-second story has no button any more, only the address http://localhost:5173/#talk.

## Let AI read sentences and notices (optional)

Copy `.env.example` to `.env`, fill in your own ILMU API key (console.ilmu.ai) and restart `npm run dev`. It also works without a key: the same form is filled in by hand.

```
npm run exam practice        # practice questions, AI and rules side by side
npm run exam freeze speech   # freeze the prompt
npm run exam blind speech    # the blind test, taken once only
```

Before the blind test on notices, two people have to fill in `exam/unseen_answers.csv` and save the originals as `exam/texts/<number>.txt`.

Controllers in Malaysia mix Malay, English and Chinese. That is why the exam questions, the prompt that sat the exam, and the example sentence in the story contain Chinese, written as `\u` codes. Everything else is in English.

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
| `scripts/` | Tools for the exam, the offline version, the video and the buildings |
| `tests/` | Tests of the calculation against the reference answers |
| `e2e/` | Tests in a real browser |
| `reference/` | The reference calculation in Python and its tests |
| `exam/` | Questions and answers for testing the AI |

## Data sources

- Passengers: data.gov.my, Rapid Rail daily station to station, 1 January to 23 December 2026
- Network and timetable: data.gov.my GTFS, downloaded 4 December 2026, CC BY 4.0
- Hourly shares: data.gov.my, KTM Komuter 2025, CC BY 4.0
- Disruptions: Rapid KL notices and news, links in `data/incidents.json`
- Base map and building outlines: © OpenStreetMap contributors (ODbL), through OpenFreeMap
- Building heights: OpenStreetMap where it has them, otherwise estimates from [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) (2023, 100 m at most). The packed result in `public/city/` is under the ODbL too. Colours and lit windows are only for show

Name these sources when showing the project.
