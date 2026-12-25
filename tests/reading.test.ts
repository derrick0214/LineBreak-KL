import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fingerprint, type SpeechAnswer, wrongInNotice, wrongInSpeech } from "../server/grading";
import { limiter, LIVE, visitorKey } from "../server/limit";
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
  now: 9, now_quote: "Tinggal 12 bas", arriving: [{ buses: 3, in_min: 20, quote: "3 bas sampai dalam 20 minit" }],
  duration_min: null, duration_quote: null, round_trip_min: null, round_trip_quote: null, unsure: null,
};

describe("what the controller says", () => {
  it("changes the panel only after it is confirmed", () => {
    const { settings } = applySpeech(draftOf(reading), current, day.limits.busCycleMin);
    expect(settings).toEqual({ ...current, buses: [{ count: 9, arrivesAt: 0 }, { count: 3, arrivesAt: 20 }] });
  });

  it("anything not said keeps its current number and is not treated as 0", () => {
    expect(apply({}).settings).toEqual(current);
    expect(apply({ duration: "90" }).settings).toEqual({ ...current, durationMin: 90 });
    expect(apply({ now: "0" }).settings!.buses[0]).toEqual({ count: 0, arrivesAt: 0 }); // really said there are no buses
  });

  it("a later batch without a number or an arrival time cannot be confirmed", () => {
    expect(apply({ arriving: [{ buses: "3", inMin: "" }] })).toMatchObject({ settings: null });
    expect(apply({ arriving: [{ buses: "", inMin: "20" }] }).errors.join()).toContain("how many buses? Ask");
  });

  it("nonsense numbers are stopped", () => {
    for (const bad of ["-1", "3.5", "many", "9999"]) expect(apply({ now: bad }).settings).toBeNull();
    expect(apply({ roundTrip: "5" }).errors.join()).toContain("20 to 120");
  });

  it("the words the AI quotes must really have been said", () => {
    expect(reallySaid("Sekarang  tinggal 12 bas", "Tinggal 12 bas")).toBe(true);
    expect(reallySaid("We got 15 Buses", "we got 15 buses")).toBe(true);
    expect(reallySaid("Sekarang tinggal 12 bas", "Ada 15 bas lagi")).toBe(false);
    expect(reallySaid("Sekarang tinggal 12 bas", " ")).toBe(false);
  });
});

describe("notices", () => {
  it("station names match platforms in stations.csv", () => {
    expect(KJ_STATIONS).toHaveLength(37);
    for (const name of KJ_STATIONS) expect(base.net.stations.get(platformOf(name))!.name.toLowerCase()).toContain(name.toLowerCase());
  });

  it("a cut needs both turn-back stations, in the right order", () => {
    const d = (x: Partial<NoticeDraft>) => sectionOfNotice({ status: "split", fromGombak: "Lembah Subang", fromPutra: "Subang Jaya", ...x });
    expect(d({})).toEqual({ section: ["KJ25", "KJ28"], problem: null });
    expect(d({ fromPutra: "" }).section).toBeNull();
    expect(d({ fromGombak: "Putra Heights" }).problem).toContain("wrong way round");
    for (const status of ["slow", "restored", "info", ""] as const) expect(d({ status }).section).toBeNull();
  });
});

describe("exam", () => {
  const want: SpeechAnswer = { now: 5, arriving: [{ buses: 2, in_min: 10 }, { buses: 4, in_min: 30 }], duration_min: null, round_trip_min: null };

  it("only counts as right if every field is right, and batches can be in any order", () => {
    expect(wrongInSpeech({ ...want, arriving: [...want.arriving].reverse() }, want)).toEqual([]);
    expect(wrongInSpeech({ ...want, duration_min: 0 }, want)).toEqual(["duration_min"]); // unknown filled in as 0 is wrong
    expect(wrongInSpeech({ ...want, arriving: [] }, want)).toEqual(["arriving"]);
    const notice = { status: "split", from_gombak: "Kelana Jaya", from_putra: null, bus: ["Ara Damansara", "Kelana Jaya"] as const };
    expect(wrongInNotice({ ...notice, bus: ["Kelana Jaya", "Ara Damansara"] }, notice)).toEqual([]);
    expect(wrongInNotice({ ...notice, bus: null, status: "slow" }, notice)).toEqual(["status", "bus"]);
  });

  it("changing one character of the prompt changes the fingerprint", () => {
    expect(fingerprint("speech")).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint("speech", `${instructions("speech")} `)).not.toBe(fingerprint("speech"));
    expect(fingerprint("speech")).not.toBe(fingerprint("notice"));
  });

  it("the prompts contain no practice sentence", () => {
    const { items } = JSON.parse(readFileSync("exam/speech_practice.json", "utf8")) as { items: { text: string }[] };
    for (const { text } of items) expect(SPEECH_SYSTEM + NOTICE_SYSTEM).not.toContain(text);
  });

  it("without freezing there is no blind test and no result", () => {
    const run = () => execFileSync("node", ["scripts/exam.ts", "blind", "speech"], { env: { ...process.env, ILMU_API_KEY: "test" }, stdio: "pipe" });
    if (!existsSync("exam/frozen.json") && !existsSync("exam/results/speech_blind.json")) {
      expect(run).toThrow(/Not frozen yet/);
      expect(existsSync("exam/results/speech_blind.json")).toBe(false);
    }
  });

});

describe("asking ILMU (fake answers, no cost)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (content: string, finish_reason = "stop") =>
    Response.json({ model: "ilmu-test", choices: [{ finish_reason, message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 7 } });
  const serve = (...replies: Response[]) => {
    const f = vi.fn<typeof fetch>(async () => replies.shift()!);
    vi.stubGlobal("fetch", f);
    return f;
  };

  it("sends the right format and asks it not to store the content", async () => {
    const f = serve(answer(`\`\`\`json\n${JSON.stringify(reading)}\n\`\`\``));
    expect(await ask("speech", "Tinggal 12 bas")).toEqual({ reading, model: "ilmu-test", tokens: [5, 7] });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.ilmu.ai/v1/chat/completions");
    expect(init!.headers).toMatchObject({ "x-ilmu-no-capture": "true" });
    const body = JSON.parse(init!.body as string);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0].content).toContain(JSON.stringify(schemaOf("speech")));
    expect(body.messages[1]).toEqual({ role: "user", content: "<speech>\nTinggal 12 bas\n</speech>" });
  });

  it("asks once more if the format is wrong, then leaves it to a person", async () => {
    const good = JSON.stringify(reading);
    expect((await (serve(answer("nonsense"), answer(good)), ask("speech", "x"))).reading).toEqual(reading);
    for (const bad of ["{}", good.replace('"now":9', '"now":"nine"')]) {
      serve(answer(bad), answer(bad));
      await expect(ask("speech", "x")).rejects.toThrow("could not read it");
    }
    serve(answer(good, "length"), answer(good, "length")); // did not finish its answer
    await expect(ask("speech", "x")).rejects.toThrow("could not read it");
  });

  it("gives a reason when something goes wrong", async () => {
    for (const [status, words] of [[401, "key is wrong"], [402, "no credit"], [403, "does not include"], [429, "busy"], [503, "503"]] as const) {
      serve(new Response("secret detail", { status }));
      await expect(ask("speech", "x")).rejects.toThrow(words);
    }
  });
});

describe("local server", () => {
  beforeEach(() => vi.stubEnv("ILMU_API_KEY", "test-only"));
  afterEach(() => vi.unstubAllEnvs());

  async function call(body: unknown, { origin = "http://localhost:5173", url = "/api/read", method = "POST" } = {}, reader = vi.fn(async (): Promise<{ reading: unknown }> => ({ reading }))) {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), { url, method, headers: { host: "localhost:5173", origin, "content-type": "application/json" } });
    let text = "";
    const res = { statusCode: 200, setHeader() {}, end: (s: string) => (text = s) };
    const handled = await handle(req as unknown as IncomingMessage, res as unknown as ServerResponse, reader);
    return { handled, status: res.statusCode, body: text ? (JSON.parse(text) as Record<string, unknown>) : null, text, reader };
  }

  it("reads it", async () => {
    const r = await call({ kind: "speech", text: "Tinggal 12 bas" });
    expect(r).toMatchObject({ handled: true, status: 200, body: { reading } });
    expect(r.reader).toHaveBeenCalledWith("speech", "Tinggal 12 bas");
  });

  it("other sites, empty text, very long text and nonsense are all stopped at no cost", async () => {
    const bad = [
      await call({ kind: "speech", text: "x" }, { origin: "https://evil.example" }),
      await call({ kind: "speech", text: "  " }),
      await call({ kind: "speech", text: "x".repeat(601) }),
      await call({ kind: "notice", text: "x".repeat(7000) }),
      await call({ kind: "other", text: "x" }),
      await call({}, { method: "GET" }),
    ];
    expect(bad.map((r) => r.status)).toEqual([403, 400, 413, 413, 400, 405]);
    for (const r of bad) expect(r.reader).not.toHaveBeenCalled();
  });

  it("when the AI fails, gives a reason people understand and leaks no internal details", async () => {
    const known = await call({ kind: "speech", text: "x" }, {}, vi.fn(async () => { throw new ReadError("The AI is too busy, please fill it in yourself."); }));
    expect(known).toMatchObject({ status: 502, body: { error: "The AI is too busy, please fill it in yourself." } });
    const unknown = await call({ kind: "speech", text: "x" }, {}, vi.fn(async () => { throw new Error("test-only secret"); }));
    expect(unknown.text).not.toContain("secret");
  });

  it("limits calls per minute and per hour for one visitor", () => {
    let now = 0;
    const allow = limiter({ visitor: { minute: 2, hour: 3 }, everyone: { minute: 99, hour: 99, day: 99 } }, () => now);
    expect([allow("a"), allow("a")]).toEqual([null, null]);
    expect(allow("a")).toContain("Wait a minute");
    expect(allow("b")).toBeNull(); // others are not affected
    now = 61_000;
    expect(allow("a")).toBeNull();
    now = 180_000;
    expect(allow("a")).toContain("this hour");
    now = 3_700_000;
    expect(allow("a")).toBeNull();
  });

  it("limits calls per minute, hour and day for everyone, and refused ones do not count", () => {
    let now = 0;
    const allow = limiter({ visitor: { minute: 9, hour: 9 }, everyone: { minute: 2, hour: 3, day: 4 } }, () => now);
    expect([allow("a"), allow("b")]).toEqual([null, null]);
    expect(allow("c")).toContain("busy");
    now = 61_000;
    expect(allow("c")).toBeNull();
    expect(allow("d")).toContain("busy");
    now = 3_700_000;
    expect(allow("d")).toBeNull();
    now = 9_000_000;
    expect(allow("e")).toContain("daily limit");
    now = 25 * 3_600_000;
    expect(allow("e")).toBeNull();
  });

  it("changing IPv6 addresses within one connection does not help", () => {
    expect(visitorKey("2001:db8:1:2:aaaa::1")).toBe(visitorKey("2001:0db8:1:2:bbbb:cccc:dddd:2"));
    expect(visitorKey("2001:db8::1")).toBe("2001:db8:0:0");
    expect(visitorKey("2001:db8:1:3::1")).not.toBe(visitorKey("2001:db8:1:2::1"));
    expect(visitorKey("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(visitorKey("203.0.113.9")).not.toBe(visitorKey("203.0.113.10"));
  });

  it("the live limits are set and add up", () => {
    expect(LIVE).toEqual({ visitor: { minute: 5, hour: 30 }, everyone: { minute: 20, hour: 60, day: 200 } });
  });

  it("a refused call never reaches the AI", async () => {
    const reader = vi.fn(async () => ({ reading }));
    const req = Object.assign(Readable.from([JSON.stringify({ kind: "speech", text: "x" })]), { url: "/api/read", method: "POST", headers: { host: "h", origin: "https://h", "content-type": "application/json" } });
    const res = { statusCode: 200, setHeader() {}, end() {} };
    await handle(req as unknown as IncomingMessage, res as unknown as ServerResponse, reader, () => "too often");
    expect(res.statusCode).toBe(429);
    expect(reader).not.toHaveBeenCalled();
  });

  it("leaves other URLs alone", async () => {
    expect((await call({}, { url: "/index.html", method: "GET" })).handled).toBe(false);
  });
});
