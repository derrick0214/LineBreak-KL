import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fingerprint, type SpeechAnswer, wrongInNotice, wrongInSpeech } from "../server/grading";
import { limiter } from "../server/limit";
import { handle } from "../server/plugin";
import { instructions, NOTICE_SYSTEM, schemaOf, SPEECH_SYSTEM } from "../server/prompts";
import { read as ask, ReadError } from "../server/read";
import { draftOf, EMPTY_SPEECH, reallySaid, applySpeech, type SpeechReading } from "../src/reading/speech";
import { type NoticeDraft, sectionOfNotice } from "../src/reading/notice";
import { KJ_STATIONS, platformOf } from "../src/reading/stations";
import { loadDay } from "../src/story/incident";
import { base, read } from "./helpers";

const day = await loadDay(base, read, "A");
const current = { ...day.defaults, buses: [{ count: 6, arrivesAt: 0 }, { count: 3, arrivesAt: 40 }] };
const apply = (d: Partial<typeof EMPTY_SPEECH>) => applySpeech({ ...EMPTY_SPEECH, ...d }, current, day.limits.busCycleMin);

const reading: SpeechReading = {
  now: 9, now_quote: "只剩 12 辆", arriving: [{ buses: 3, in_min: 20, quote: "3 辆 20 分钟后才到" }],
  duration_min: null, duration_quote: null, round_trip_min: null, round_trip_quote: null, unsure: null,
};

describe("调度员的话", () => {
  it("确认后才变成面板的数字", () => {
    const { settings } = applySpeech(draftOf(reading), current, day.limits.busCycleMin);
    expect(settings).toEqual({ ...current, buses: [{ count: 9, arrivesAt: 0 }, { count: 3, arrivesAt: 20 }] });
  });

  it("没说的沿用现在的数字，不当成 0", () => {
    expect(apply({}).settings).toEqual(current);
    expect(apply({ duration: "90" }).settings).toEqual({ ...current, durationMin: 90 });
    expect(apply({ now: "0" }).settings!.buses[0]).toEqual({ count: 0, arrivesAt: 0 }); // 真的说没有车
  });

  it("晚到的不知道几辆或几时到，就不给确认", () => {
    expect(apply({ arriving: [{ buses: "3", inMin: "" }] })).toMatchObject({ settings: null });
    expect(apply({ arriving: [{ buses: "", inMin: "20" }] }).errors.join()).toContain("how many buses? Ask");
  });

  it("乱填的数字会挡下来", () => {
    for (const bad of ["-1", "3.5", "很多", "9999"]) expect(apply({ now: bad }).settings).toBeNull();
    expect(apply({ roundTrip: "5" }).errors.join()).toContain("20 to 120");
  });

  it("AI 引的原话要真的出现过", () => {
    expect(reallySaid("现在  只剩 12 辆", "只剩 12 辆")).toBe(true);
    expect(reallySaid("We got 15 Buses", "we got 15 buses")).toBe(true);
    expect(reallySaid("现在只剩 12 辆", "还有 15 辆")).toBe(false);
    expect(reallySaid("现在只剩 12 辆", " ")).toBe(false);
  });
});

describe("公告", () => {
  it("站名对得上 stations.csv 的月台", () => {
    expect(KJ_STATIONS).toHaveLength(37);
    for (const name of KJ_STATIONS) expect(base.net.stations.get(platformOf(name))!.name.toLowerCase()).toContain(name.toLowerCase());
  });

  it("两端折返站都知道，方向也对，才点得断", () => {
    const d = (x: Partial<NoticeDraft>) => sectionOfNotice({ status: "split", fromGombak: "Lembah Subang", fromPutra: "Subang Jaya", ...x });
    expect(d({})).toEqual({ section: ["KJ25", "KJ28"], problem: null });
    expect(d({ fromPutra: "" }).section).toBeNull();
    expect(d({ fromGombak: "Putra Heights" }).problem).toContain("wrong way round");
    for (const status of ["slow", "restored", "info", ""] as const) expect(d({ status }).section).toBeNull();
  });
});

describe("考试", () => {
  const want: SpeechAnswer = { now: 5, arriving: [{ buses: 2, in_min: 10 }, { buses: 4, in_min: 30 }], duration_min: null, round_trip_min: null };

  it("全部栏位都对才算对，几批车不分先后", () => {
    expect(wrongInSpeech({ ...want, arriving: [...want.arriving].reverse() }, want)).toEqual([]);
    expect(wrongInSpeech({ ...want, duration_min: 0 }, want)).toEqual(["duration_min"]); // 不知道填成 0 就是错
    expect(wrongInSpeech({ ...want, arriving: [] }, want)).toEqual(["arriving"]);
    const notice = { status: "split", from_gombak: "Kelana Jaya", from_putra: null, bus: ["Ara Damansara", "Kelana Jaya"] as const };
    expect(wrongInNotice({ ...notice, bus: ["Kelana Jaya", "Ara Damansara"] }, notice)).toEqual([]);
    expect(wrongInNotice({ ...notice, bus: null, status: "slow" }, notice)).toEqual(["status", "bus"]);
  });

  it("提示词改一个字，指纹就不同", () => {
    expect(fingerprint("speech")).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint("speech", `${instructions("speech")} `)).not.toBe(fingerprint("speech"));
    expect(fingerprint("speech")).not.toBe(fingerprint("notice"));
  });

  it("提示词里没有练习题的原句", () => {
    const { items } = JSON.parse(readFileSync("exam/speech_practice.json", "utf8")) as { items: { text: string }[] };
    for (const { text } of items) expect(SPEECH_SYSTEM + NOTICE_SYSTEM).not.toContain(text);
  });

  it("没冻结就不给盲测，也不会留下结果", () => {
    const run = () => execFileSync("node", ["scripts/exam.ts", "blind", "speech"], { env: { ...process.env, ILMU_API_KEY: "test" }, stdio: "pipe" });
    if (!existsSync("exam/frozen.json") && !existsSync("exam/results/speech_blind.json")) {
      expect(run).toThrow(/还没冻结/);
      expect(existsSync("exam/results/speech_blind.json")).toBe(false);
    }
  });

});

describe("问 ILMU（假的回答，不花钱）", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (content: string, finish_reason = "stop") =>
    Response.json({ model: "ilmu-test", choices: [{ finish_reason, message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 7 } });
  const serve = (...replies: Response[]) => {
    const f = vi.fn<typeof fetch>(async () => replies.shift()!);
    vi.stubGlobal("fetch", f);
    return f;
  };

  it("送对的格式，也请它不要保存内容", async () => {
    const f = serve(answer(`\`\`\`json\n${JSON.stringify(reading)}\n\`\`\``));
    expect(await ask("speech", "只剩 12 辆")).toEqual({ reading, model: "ilmu-test", tokens: [5, 7] });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.ilmu.ai/v1/chat/completions");
    expect(init!.headers).toMatchObject({ "x-ilmu-no-capture": "true" });
    const body = JSON.parse(init!.body as string);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0].content).toContain(JSON.stringify(schemaOf("speech")));
    expect(body.messages[1]).toEqual({ role: "user", content: "<speech>\n只剩 12 辆\n</speech>" });
  });

  it("格式不对就再问一次，还是不对就请人填", async () => {
    const good = JSON.stringify(reading);
    expect((await (serve(answer("乱写"), answer(good)), ask("speech", "x"))).reading).toEqual(reading);
    for (const bad of ["{}", good.replace('"now":9', '"now":"九"')]) {
      serve(answer(bad), answer(bad));
      await expect(ask("speech", "x")).rejects.toThrow("could not read it");
    }
    serve(answer(good, "length"), answer(good, "length")); // 话没说完
    await expect(ask("speech", "x")).rejects.toThrow("could not read it");
  });

  it("出错时说得出原因", async () => {
    for (const [status, words] of [[401, "key is wrong"], [402, "no credit"], [403, "does not include"], [429, "busy"], [503, "503"]] as const) {
      serve(new Response("secret detail", { status }));
      await expect(ask("speech", "x")).rejects.toThrow(words);
    }
  });
});

describe("本机服务", () => {
  beforeEach(() => vi.stubEnv("ILMU_API_KEY", "test-only"));
  afterEach(() => vi.unstubAllEnvs());

  async function call(body: unknown, { origin = "http://localhost:5173", url = "/api/read", method = "POST" } = {}, reader = vi.fn(async (): Promise<{ reading: unknown }> => ({ reading }))) {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), { url, method, headers: { host: "localhost:5173", origin, "content-type": "application/json" } });
    let text = "";
    const res = { statusCode: 200, setHeader() {}, end: (s: string) => (text = s) };
    const handled = await handle(req as unknown as IncomingMessage, res as unknown as ServerResponse, reader);
    return { handled, status: res.statusCode, body: text ? (JSON.parse(text) as Record<string, unknown>) : null, text, reader };
  }

  it("读得出来", async () => {
    const r = await call({ kind: "speech", text: "只剩 12 辆" });
    expect(r).toMatchObject({ handled: true, status: 200, body: { reading } });
    expect(r.reader).toHaveBeenCalledWith("speech", "只剩 12 辆");
  });

  it("别的网站、空的、太长的、乱来的都挡下，不会花钱", async () => {
    const bad = [
      await call({ kind: "speech", text: "x" }, { origin: "https://evil.example" }),
      await call({ kind: "speech", text: "  " }),
      await call({ kind: "speech", text: "x".repeat(7000) }),
      await call({ kind: "other", text: "x" }),
      await call({}, { method: "GET" }),
    ];
    expect(bad.map((r) => r.status)).toEqual([403, 400, 413, 400, 405]);
    for (const r of bad) expect(r.reader).not.toHaveBeenCalled();
  });

  it("AI 出错时给人看得懂的原因，不漏出内部细节", async () => {
    const known = await call({ kind: "speech", text: "x" }, {}, vi.fn(async () => { throw new ReadError("AI 现在太忙，请自己填。"); }));
    expect(known).toMatchObject({ status: 502, body: { error: "AI 现在太忙，请自己填。" } });
    const unknown = await call({ kind: "speech", text: "x" }, {}, vi.fn(async () => { throw new Error("test-only secret"); }));
    expect(unknown.text).not.toContain("secret");
  });

  it("问太多次就挡下，不会花钱；没到上限不受影响", async () => {
    let now = 0;
    const allow = limiter({ perVisitor: 2, perDay: 3 }, () => now);
    expect([allow("a"), allow("a")]).toEqual([null, null]);
    expect(allow("a")).toContain("this hour");
    expect(allow("b")).toBeNull();
    expect(allow("c")).toContain("daily limit");
    now = 25 * 3_600_000;
    expect(allow("a")).toBeNull();

    const reader = vi.fn(async () => ({ reading }));
    const req = Object.assign(Readable.from([JSON.stringify({ kind: "speech", text: "x" })]), { url: "/api/read", method: "POST", headers: { host: "h", origin: "https://h", "content-type": "application/json" } });
    const res = { statusCode: 200, setHeader() {}, end() {} };
    await handle(req as unknown as IncomingMessage, res as unknown as ServerResponse, reader, () => "太多次");
    expect(res.statusCode).toBe(429);
    expect(reader).not.toHaveBeenCalled();
  });

  it("其他网址不管", async () => {
    expect((await call({}, { url: "/index.html", method: "GET" })).handled).toBe(false);
  });
});
