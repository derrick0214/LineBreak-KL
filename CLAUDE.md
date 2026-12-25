# LineBreak KL

When an LRT line breaks, tell the operations controller three things: **where people will be let off, where to send the buses, and how many are missing.**
Entry for PIPress AI for Research & Engineering (Kuala Lumpur, 23 to 24 January 2027).

Talk to the user in Simplified Chinese, in short sentences without jargon. The user studies computer science and knows Java, Python and JavaScript.

Everything in this repository is written in English: code comments, test names, documents and commit messages. The only Chinese allowed is in the AI exam (`exam/speech_*.json`, its results and the frozen prompt in `server/prompts.ts`) and in the example sentence in `src/story/talk.ts`. Chinese copies of the documents are in `docs/zh/`, which is not committed.

## Read first

1. `docs/PLAN.md`: scope, features, look, stages
2. `docs/FINDINGS.md`: verified numbers, and what must not be claimed
3. `data/incidents.json` and `data/assumptions.json`

## Iron rules

- **AI does no arithmetic.** Passenger flow, switching lines and dispatch are all worked out by fixed algorithms. The AI only turns text into a structured state, and a person confirms it before it is used.
- **Never make up data.** If something was not found, show "unknown". Assumptions are read from `data/assumptions.json`, visible on the page and adjustable.
- **Call a simulation a simulation.** There are no live LRT positions and no hourly counts, so never write "live" or "real time".
- **Never say "the first".** Similar projects exist, see `docs/PLAN.md`.
- **Always count the shuttle trains.** One train carries 472 to 976 people, one single-decker bus about 58. Leaving out the trains exaggerates the shortage.
- **Not an official product.** No Rapid KL or Prasarana logos, and the footer says it is a student project.
- The API key lives only in `.env`. Never commit it, never put it in front-end code.
- Draw only buses that are running. Do not invent buses standing by at stations.

## Traps in the data

- In `stations.csv`, `id` is a platform and `gate_id` is a gate. Ampang and Sri Petaling share the gates and tracks AG01 to AG11, so cutting one cuts both.
- The station-to-station files use `gate_id`.
- `normal` is already adjusted by that day's traffic on other lines. So "other lines did not change" proves nothing. The fair numbers are in `reference/fair_check.json`.
- `estimated = 1` means the number was filled in from the opposite direction. Most trips within the Putrajaya line (PYL) are missing, so cutting it must show a warning.
- The Shah Alam line (SA) has no trips to or from other lines.
- The hourly shares come from KTM, not from the LRT.
- Every disruption has its own bus round trip, see `by_incident` in `assumptions.json`. A and C were never checked and must be marked as assumptions.
- `exam/speech_blind.json` is the blind test. Do not open it before the exam in stage 6.
- On 28 May trains from Putra Heights stopped at SP15 and people took a shuttle train to SP12. The reference calculation counts them at SP12 directly.

## Technology

- Vite, React, TypeScript, MapLibre GL, deck.gl, Vitest, Playwright
- The calculation is in `src/engine/`: pure functions, no drawing, no network
- Replays must work without a network: if the base map cannot load, show the lines on a dark background, never a white screen
- Random dots use a fixed seed, so every replay is the same

## When something is done

For every stage: tests pass, open the page and look at a screenshot yourself, then tell the user how to see it and what is still lacking.
The calculation must match `reference/expected.json` and `reference/expected_plan_fair.json`. Three old methods are kept only for tests: `shareWait: false` matches `reference/expected_plan_train.json`, with `trainTakesWaiting: false` as well it matches `reference/expected_plan_backlog.json`, and with `countWaiting: false` on top `reference/expected_plan.json`. The error may be at most 1 person or 0.1 percentage points. If they differ, fix the program, not the answers.

```
cd reference && python -m pytest     # reference answers, needs pip install pytest
npm test                             # the real version
npm run dev
```
