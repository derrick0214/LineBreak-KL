/**
 * 请 ILMU 填表。只在本机的服务程序里跑，网页拿不到 key。
 * 接口照 https://docs.ilmu.ai/docs/api/chat-completions.md
 */
import type { NoticeReading } from "../src/reading/notice.ts";
import type { SpeechReading } from "../src/reading/speech.ts";
import { EFFORT, instructions, type Kind, MODEL, TASKS } from "./prompts.ts";

const URL_CHAT = "https://api.ilmu.ai/v1/chat/completions";
/** ILMU 自己在大约 110 秒时会停掉，所以等久一点点 */
const PATIENCE_MS = 115_000;

export interface Read<T> {
  reading: T;
  /** 真的回答的是哪个模型 */
  model: string;
  /** 用了多少 token：送出去的、回来的 */
  tokens: [sent: number, received: number];
}

/** 给调度员看的原因，不含 key 或内部细节 */
export class ReadError extends Error {}
/** 断线、太慢、对方太忙：没有得到任何答案，可以再问一次 */
export class NoAnswer extends ReadError {}

interface Reply {
  model?: string;
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export async function read(kind: "speech", text: string, model?: string): Promise<Read<SpeechReading>>;
export async function read(kind: "notice", text: string, model?: string): Promise<Read<NoticeReading>>;
export async function read(kind: Kind, text: string, model?: string): Promise<Read<SpeechReading | NoticeReading>>;
export async function read(kind: Kind, text: string, model = MODEL): Promise<Read<SpeechReading | NoticeReading>> {
  const { schema, tag } = TASKS[kind];
  // 格式对不上时再问一次；还是不行就请人自己填
  for (let tries = 0; tries < 2; tries++) {
    const reply = await ask({
      model,
      temperature: 0,
      max_tokens: 16_000,
      reasoning_effort: EFFORT,
      response_format: { type: "json_object" }, // GLM 只支持这一种；格式写在指示里，下面再检查
      messages: [
        { role: "system", content: instructions(kind) },
        { role: "user", content: `<${tag}>\n${text}\n</${tag}>` },
      ],
    });
    const choice = reply.choices?.[0];
    const parsed = choice?.finish_reason === "stop" ? schema.safeParse(json(choice.message?.content ?? "")) : null;
    if (parsed?.success) {
      return {
        reading: parsed.data as SpeechReading | NoticeReading,
        model: reply.model ?? model,
        tokens: [reply.usage?.prompt_tokens ?? 0, reply.usage?.completion_tokens ?? 0],
      };
    }
  }
  throw new ReadError("The AI could not read it this time. Please fill in the form yourself.");
}

/** 有些模型会用 ``` 包住 JSON */
function json(content: string): unknown {
  try {
    return JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
}

async function ask(body: unknown): Promise<Reply> {
  let response: Response;
  try {
    response = await fetch(URL_CHAT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.ILMU_API_KEY}`,
        "content-type": "application/json",
        "x-ilmu-no-capture": "true", // 请 ILMU 不要保存内容
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    if (response.ok) return (await response.json()) as Reply;
  } catch {
    throw new NoAnswer("Cannot reach the AI. Please fill in the form yourself.");
  }
  switch (response.status) {
    case 401:
      throw new ReadError("The API key is wrong or expired. Please fill in the form yourself.");
    case 402:
      throw new ReadError("The ILMU account has no credit left. Please fill in the form yourself.");
    case 403:
      throw new ReadError("This ILMU plan does not include the model. Please fill in the form yourself.");
    case 429:
      throw new NoAnswer("The AI is busy. Please fill in the form yourself.");
    default:
      throw new (response.status >= 500 ? NoAnswer : ReadError)(`The AI is not available (${`${response.status} ${response.headers.get("x-ilmu-error-code") ?? ""}`.trim()}). Please fill in the form yourself.`);
  }
}
