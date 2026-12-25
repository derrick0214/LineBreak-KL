/**
 * npm run dev 和 npm run preview 时，本机多两个网址：
 *   GET  /api/ai    AI 能不能用、考过试没有
 *   POST /api/read  { kind, text } -> 填好的表
 * 只给同一个网页用。没有 key 时网页照样能手动填。
 */
import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { Kind } from "./prompts.ts";
import { read, ReadError } from "./read.ts";

const MOST_LETTERS = 6000;

/** key 只从 .env 或环境变量来 */
export function hasKey(): boolean {
  if (!process.env.ILMU_API_KEY && existsSync(".env")) process.loadEnvFile(".env");
  return Boolean(process.env.ILMU_API_KEY);
}

/** 盲测结果：true 赢过规则，false 没赢，null 还没考 */
export function examResult(kind: Kind): boolean | null {
  const file = `exam/results/${kind}_blind.json`;
  if (!existsSync(file)) return null;
  const { ai, rules } = JSON.parse(readFileSync(file, "utf8")) as { ai?: number; rules?: number };
  return ai === undefined || rules === undefined ? null : ai > rules;
}

type Reader = (kind: Kind, text: string) => Promise<{ reading: unknown }>;

/** refuse：正式网站用来挡掉问太多次的人，回 null 就是可以问 */
export async function handle(req: IncomingMessage, res: ServerResponse, reader: Reader = read, refuse: () => string | null = () => null): Promise<boolean> {
  const send = (status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
    return true;
  };
  const path = req.url?.split("?")[0];
  if (path === "/api/ai" && req.method === "GET") {
    const ready = hasKey();
    // 考输给规则的就不用 AI
    return send(200, Object.fromEntries((["speech", "notice"] as const).map((k) => [k, { ready: ready && examResult(k) !== false, examined: examResult(k) !== null }])));
  }
  if (path !== "/api/read") return false;
  if (req.method !== "POST") return send(405, { error: "POST only." });
  // 别的网站不能借这台电脑的 key
  const origin = req.headers.origin;
  if (!origin || new URL(origin).host !== req.headers.host || !req.headers["content-type"]?.startsWith("application/json")) {
    return send(403, { error: "Only this site can use it." });
  }
  let body = "";
  for await (const part of req) {
    body += part;
    if (body.length > MOST_LETTERS * 4) return send(413, { error: `Too long. The limit is ${MOST_LETTERS} characters.` });
  }
  let input: { kind?: unknown; text?: unknown };
  try {
    input = JSON.parse(body) as typeof input;
  } catch {
    return send(400, { error: "Bad request." });
  }
  const { kind, text } = input;
  if ((kind !== "speech" && kind !== "notice") || typeof text !== "string" || !text.trim()) return send(400, { error: "There is no text to read." });
  if (text.length > MOST_LETTERS) return send(413, { error: `Too long. The limit is ${MOST_LETTERS} characters.` });
  if (!hasKey()) return send(503, { error: "No API key. Please fill in the form yourself." });
  const reason = refuse();
  if (reason) return send(429, { error: reason });
  try {
    return send(200, { reading: (await reader(kind, text)).reading });
  } catch (e) {
    return send(502, { error: e instanceof ReadError ? e.message : "The AI could not read it. Please fill in the form yourself." });
  }
}

export function readingApi(): Plugin {
  type Use = { use: (f: (req: IncomingMessage, res: ServerResponse, next: (e?: unknown) => void) => void) => void };
  const attach = (middlewares: Use) => {
    middlewares.use((req, res, next) => {
      handle(req, res).then((done) => done || next(), next);
    });
  };
  return {
    name: "reading-api",
    configureServer: ({ middlewares }) => attach(middlewares),
    configurePreviewServer: ({ middlewares }) => attach(middlewares),
  };
}
