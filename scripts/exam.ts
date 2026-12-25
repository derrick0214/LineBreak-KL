/**
 * The AI and the rules sit the same exam.
 *
 *   npm run exam practice        practice questions, as often as you like, for tuning the prompt. A model name can follow
 *   npm run exam freeze speech   freezes the prompt. Change one word after that and the blind test will not run
 *   npm run exam blind speech    the blind test, taken once only and recorded as it happened
 *   npm run exam blind notice    the blind test on notices, which first needs answers and original texts
 *
 * The rules are in reference/notice_rules.py, so Python is needed too.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fingerprint, noticeAnswerOf, type NoticeAnswer, type SpeechAnswer, wrongInNotice, wrongInSpeech } from "../server/grading.ts";
import { hasKey } from "../server/plugin.ts";
import { EFFORT, type Kind, MODEL } from "../server/prompts.ts";
import { NoAnswer, read } from "../server/read.ts";
import { STATUSES } from "../src/reading/notice.ts";
import { reallySaid } from "../src/reading/speech.ts";

const FROZEN = "exam/frozen.json";
const load = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
const save = (file: string, data: unknown) => writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
const stop = (why: string): never => {
  console.error(why);
  process.exit(1);
};

interface Question<A> {
  id: string;
  text: string;
  answer: A;
}

/** The rules' answers come straight from the Python version */
function rules(kind: Kind, texts: string[]): unknown[][] {
  const code = `import sys, json; sys.path.insert(0, "reference"); from notice_rules import ${kind}; print(json.dumps([${kind}(t) for t in json.load(sys.stdin)]))`;
  const out = execFileSync("python", ["-X", "utf8", "-c", code], { input: JSON.stringify(texts), encoding: "utf8" });
  return JSON.parse(out) as unknown[][];
}

function speechByRules(texts: string[]): SpeechAnswer[] {
  return (rules("speech", texts) as [number | null, number, number | null][]).map(([now, later, wait]) => ({
    now, arriving: later ? [{ buses: later, in_min: wait }] : [], duration_min: null, round_trip_min: null,
  }));
}

function noticesByRules(texts: string[]): NoticeAnswer[] {
  return (rules("notice", texts) as [string, string | null, string | null, [string, string] | null][]).map(([status, from_gombak, from_putra, bus]) => ({
    status, from_gombak, from_putra, bus,
  }));
}

/** How often to ask again after a lost connection. A question with an answer is never asked again, so answers cannot be cherry-picked. */
const MOST_TRIES = 4;

/** Questions asked at once. If any of them cannot be read, none count */
async function askAll<T>(questions: Question<unknown>[], ask: (text: string) => Promise<T>): Promise<T[]> {
  const out = new Array<T>(questions.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let i = next++; i < questions.length; i = next++) {
        for (let tries = 1; ; tries++) {
          try {
            out[i] = await ask(questions[i]!.text);
            break;
          } catch (e) {
            if (!(e instanceof NoAnswer) || tries === MOST_TRIES) throw e;
            console.log(`No answer for ${questions[i]!.id}, asking again, try ${tries}`);
          }
        }
      }
    }),
  );
  return out;
}

function report<A>(questions: Question<A>[], ai: string[][], byRules: string[][]) {
  questions.forEach((q, i) => {
    const mark = (w: string[]) => (w.length ? `wrong: ${w.join(", ")}` : "right");
    console.log(`${q.id.padEnd(12)} AI ${mark(ai[i]!).padEnd(34)} rules ${mark(byRules[i]!)}`);
  });
  const right = (all: string[][]) => all.filter((w) => w.length === 0).length;
  console.log(`\nAI ${right(ai)} / ${questions.length}, rules ${right(byRules)} / ${questions.length}`);
  return { ai: right(ai), rules: right(byRules), total: questions.length };
}

async function practice(model = MODEL) {
  type Old = { now: number; later: number; in_min: number | null };
  const items = load<{ items: Question<Old>[] }>("exam/speech_practice.json").items.map((q) => ({
    ...q,
    answer: { now: q.answer.now, arriving: q.answer.later ? [{ buses: q.answer.later, in_min: q.answer.in_min }] : [], duration_min: null, round_trip_min: null },
  }));
  const extra = load<{ items: Question<SpeechAnswer>[] }>("exam/speech_practice_extra.json").items;
  const questions = [...items, ...extra];
  const readings = await askAll(questions, (t) => read("speech", t, model));
  const byRules = speechByRules(questions.map((q) => q.text));
  const used = [0, 1].map((i) => readings.reduce((n, r) => n + r.tokens[i]!, 0));
  console.log(`${model}, ${used[0]} tokens sent, ${used[1]} received\n`);
  report(questions, readings.map((r, i) => wrongInSpeech(r.reading, questions[i]!.answer)), byRules.map((r, i) => wrongInSpeech(r, questions[i]!.answer)));
  questions.forEach((q, i) => {
    const wrong = wrongInSpeech(readings[i]!.reading, q.answer);
    if (wrong.length) console.log(`\n${q.id} ${q.text}\n  want ${JSON.stringify(q.answer)}\n  got  ${JSON.stringify(readings[i]!.reading)}`);
    const { now_quote, duration_quote, round_trip_quote, arriving } = readings[i]!.reading;
    for (const quote of [now_quote, duration_quote, round_trip_quote, ...arriving.map((b) => b.quote)]) {
      if (quote !== null && !reallySaid(q.text, quote)) console.log(`\n${q.id} quote not in the original: ${quote}`);
    }
  });
}

function freeze(kind: Kind) {
  const frozen = existsSync(FROZEN) ? load<Record<string, unknown>>(FROZEN) : {};
  if (existsSync(`exam/results/${kind}_blind.json`)) stop("The blind test has been taken. It cannot be frozen again for another try.");
  frozen[kind] = { fingerprint: fingerprint(kind), model: MODEL, effort: EFFORT, at: new Date().toISOString() };
  save(FROZEN, frozen);
  console.log(`Frozen: ${fingerprint(kind).slice(0, 12)}. Do not change server/prompts.ts now.`);
}

async function blind(kind: Kind) {
  const file = `exam/results/${kind}_blind.json`;
  if (existsSync(file)) stop(`The blind test can only be taken once, and it has been. The results are in ${file}.`);
  const frozen = existsSync(FROZEN) ? load<Record<string, { fingerprint: string }>>(FROZEN)[kind] : undefined;
  if (!frozen) return stop(`Not frozen yet. First run npm run exam freeze ${kind}`);
  if (frozen.fingerprint !== fingerprint(kind)) stop("The prompt was changed after it was frozen, so the test cannot run.");

  const questions = kind === "speech" ? load<{ items: Question<SpeechAnswer>[] }>("exam/speech_blind.json").items : noticeQuestions();
  const readings = await askAll(questions, (t) => read(kind, t));
  // Save the AI's raw answers before marking them
  mkdirSync("exam/results", { recursive: true });
  const base = { kind, at: new Date().toISOString(), fingerprint: frozen.fingerprint, asked: MODEL, answered: [...new Set(readings.map((r) => r.model))], effort: EFFORT };
  const raw = questions.map((q, i) => ({ id: q.id, reading: readings[i]!.reading }));
  save(file, { ...base, items: raw });

  const texts = questions.map((q) => q.text);
  const [ai, byRules] =
    kind === "speech"
      ? [
          raw.map((r, i) => wrongInSpeech(r.reading as SpeechAnswer, questions[i]!.answer as SpeechAnswer)),
          speechByRules(texts).map((r, i) => wrongInSpeech(r, questions[i]!.answer as SpeechAnswer)),
        ]
      : [
          raw.map((r, i) => wrongInNotice(noticeAnswerOf(r.reading as Parameters<typeof noticeAnswerOf>[0]), questions[i]!.answer as NoticeAnswer)),
          noticesByRules(texts).map((r, i) => wrongInNotice(r, questions[i]!.answer as NoticeAnswer)),
        ];
  const score = report(questions as Question<unknown>[], ai, byRules);
  save(file, { ...base, ...score, items: raw.map((r, i) => ({ ...r, ai_wrong: ai[i], rules_wrong: byRules[i] })) });
  console.log(`Saved to ${file}`);
}

/** Two people have to write and check the answers first, with the originals saved as exam/texts/<no>.txt */
function noticeQuestions(): Question<NoticeAnswer>[] {
  const [head, ...lines] = readFileSync("exam/unseen_answers.csv", "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const names = head!.split(",");
  const missing: string[] = [];
  const questions = lines.map((line) => {
    const cells = line.split(",");
    const get = (name: string) => (cells[names.indexOf(name)] ?? "").trim() || null;
    const no = get("no")!;
    const status = get("status");
    const text = `exam/texts/${no}.txt`;
    if (!status || !(STATUSES as readonly string[]).includes(status)) missing.push(`Question ${no}: status is missing or wrong`);
    if (!get("written_by") || !get("checked_by") || get("written_by") === get("checked_by")) missing.push(`Question ${no}: must be written and checked by two different people`);
    if (!existsSync(text)) missing.push(`Question ${no}: original text ${text} is missing`);
    const [from, to] = [get("bus_from"), get("bus_to")];
    return {
      id: no,
      text: existsSync(text) ? readFileSync(text, "utf8") : "",
      answer: { status: status ?? "", from_gombak: get("from_gombak"), from_putra: get("from_putra"), bus: from && to ? ([from, to] as const) : null },
    };
  });
  if (missing.length) stop(`The blind test on notices cannot run yet:\n${missing.join("\n")}`);
  return questions;
}

const [command, kind] = process.argv.slice(2);
const isKind = (k: string | undefined): k is Kind => k === "speech" || k === "notice";
if (command === "freeze" && isKind(kind)) freeze(kind);
else if (command === "practice" || (command === "blind" && isKind(kind))) {
  if (!hasKey()) stop("No API key. Copy .env.example to .env and fill in the key.");
  try {
    await (command === "practice" ? practice(kind) : blind(kind as Kind));
  } catch (e) {
    stop(`The test did not finish, so there is no score: ${e instanceof Error ? e.message : String(e)}`);
  }
} else stop("Usage: npm run exam practice | freeze speech | blind speech | freeze notice | blind notice");
