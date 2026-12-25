/**
 * AI 和规则同场考试。
 *
 *   npm run exam practice        练习题，可以考很多次，用来调提示词。后面可以加模型名字
 *   npm run exam freeze speech   冻结提示词。之后改了一个字，盲测就不给考
 *   npm run exam blind speech    盲测，只能考一次，照实记录
 *   npm run exam blind notice    公告盲测；要先有标准答案和原文
 *
 * 规则用 reference/notice_rules.py，所以也要有 Python。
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

/** 规则的答案，直接跑 Python 版 */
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

/** 断线时重问同一题几次。有答案的题不会再问，所以不能挑答案。 */
const MOST_TRIES = 4;

/** 一次问几题；有任何一题读不到就全部不算 */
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
            console.log(`${questions[i]!.id} 没有得到答案，重问第 ${tries} 次`);
          }
        }
      }
    }),
  );
  return out;
}

function report<A>(questions: Question<A>[], ai: string[][], byRules: string[][]) {
  questions.forEach((q, i) => {
    const mark = (w: string[]) => (w.length ? `错在 ${w.join("、")}` : "对");
    console.log(`${q.id.padEnd(12)} AI ${mark(ai[i]!).padEnd(34)} 规则 ${mark(byRules[i]!)}`);
  });
  const right = (all: string[][]) => all.filter((w) => w.length === 0).length;
  console.log(`\nAI ${right(ai)} / ${questions.length}，规则 ${right(byRules)} / ${questions.length}`);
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
  console.log(`${model}，送出 ${used[0]}、收回 ${used[1]} token\n`);
  report(questions, readings.map((r, i) => wrongInSpeech(r.reading, questions[i]!.answer)), byRules.map((r, i) => wrongInSpeech(r, questions[i]!.answer)));
  questions.forEach((q, i) => {
    const wrong = wrongInSpeech(readings[i]!.reading, q.answer);
    if (wrong.length) console.log(`\n${q.id} ${q.text}\n  要 ${JSON.stringify(q.answer)}\n  得 ${JSON.stringify(readings[i]!.reading)}`);
    const { now_quote, duration_quote, round_trip_quote, arriving } = readings[i]!.reading;
    for (const quote of [now_quote, duration_quote, round_trip_quote, ...arriving.map((b) => b.quote)]) {
      if (quote !== null && !reallySaid(q.text, quote)) console.log(`\n${q.id} 原话里找不到：${quote}`);
    }
  });
}

function freeze(kind: Kind) {
  const frozen = existsSync(FROZEN) ? load<Record<string, unknown>>(FROZEN) : {};
  if (existsSync(`exam/results/${kind}_blind.json`)) stop("盲测已经考过了，不能再冻结一次重考。");
  frozen[kind] = { fingerprint: fingerprint(kind), model: MODEL, effort: EFFORT, at: new Date().toISOString() };
  save(FROZEN, frozen);
  console.log(`冻结好了：${fingerprint(kind).slice(0, 12)}。现在不要再改 server/prompts.ts。`);
}

async function blind(kind: Kind) {
  const file = `exam/results/${kind}_blind.json`;
  if (existsSync(file)) stop(`盲测只能考一次，已经考过了。结果在 ${file}。`);
  const frozen = existsSync(FROZEN) ? load<Record<string, { fingerprint: string }>>(FROZEN)[kind] : undefined;
  if (!frozen) return stop(`还没冻结。先跑 npm run exam freeze ${kind}`);
  if (frozen.fingerprint !== fingerprint(kind)) stop("冻结之后提示词被改过，不能考。");

  const questions = kind === "speech" ? load<{ items: Question<SpeechAnswer>[] }>("exam/speech_blind.json").items : noticeQuestions();
  const readings = await askAll(questions, (t) => read(kind, t));
  // 先存 AI 的原始答案，再对答案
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
  console.log(`已存进 ${file}`);
}

/** 标准答案要两个人先写好、核对过，原文存成 exam/texts/<no>.txt */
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
    if (!status || !(STATUSES as readonly string[]).includes(status)) missing.push(`第 ${no} 题：status 没填或不对`);
    if (!get("written_by") || !get("checked_by") || get("written_by") === get("checked_by")) missing.push(`第 ${no} 题：要两个不同的人写和核对`);
    if (!existsSync(text)) missing.push(`第 ${no} 题：缺原文 ${text}`);
    const [from, to] = [get("bus_from"), get("bus_to")];
    return {
      id: no,
      text: existsSync(text) ? readFileSync(text, "utf8") : "",
      answer: { status: status ?? "", from_gombak: get("from_gombak"), from_putra: get("from_putra"), bus: from && to ? ([from, to] as const) : null },
    };
  });
  if (missing.length) stop(`公告盲测还不能考：\n${missing.join("\n")}`);
  return questions;
}

const [command, kind] = process.argv.slice(2);
const isKind = (k: string | undefined): k is Kind => k === "speech" || k === "notice";
if (command === "freeze" && isKind(kind)) freeze(kind);
else if (command === "practice" || (command === "blind" && isKind(kind))) {
  if (!hasKey()) stop("没有 API key。把 .env.example 复制成 .env，填上 key。");
  try {
    await (command === "practice" ? practice(kind) : blind(kind as Kind));
  } catch (e) {
    stop(`没有考完，所以没有算分：${e instanceof Error ? e.message : String(e)}`);
  }
} else stop("用法：npm run exam practice | freeze speech | blind speech | freeze notice | blind notice");
