/** 请 Claude 填表。只在本机的服务程序里跑，网页拿不到 key。 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { NoticeReading } from "../src/reading/notice.ts";
import type { SpeechReading } from "../src/reading/speech.ts";
import { EFFORT, type Kind, MODEL, TASKS } from "./prompts.ts";

export interface Read<T> {
  reading: T;
  /** 真的回答的是哪个模型 */
  model: string;
}

/** 给调度员看的原因，不含 key 或内部细节 */
export class ReadError extends Error {}

export async function read(kind: "speech", text: string): Promise<Read<SpeechReading>>;
export async function read(kind: "notice", text: string): Promise<Read<NoticeReading>>;
export async function read(kind: Kind, text: string): Promise<Read<SpeechReading | NoticeReading>>;
export async function read(kind: Kind, text: string): Promise<Read<SpeechReading | NoticeReading>> {
  const { system, schema, tag } = TASKS[kind];
  try {
    const client = new Anthropic({ timeout: 60_000, maxRetries: 1 });
    // 格式对不上时官方建议再送一次；还是不行就请人自己填
    for (let tries = 0; tries < 2; tries++) {
      const response = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16_000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: EFFORT, format: betaZodOutputFormat(schema) },
        system,
        messages: [{ role: "user", content: `<${tag}>\n${text}\n</${tag}>` }],
      });
      if (response.stop_reason === "end_turn" && response.parsed_output) {
        return { reading: response.parsed_output as SpeechReading | NoticeReading, model: response.model };
      }
      if (response.stop_reason !== "schema_enforcement_failed") break;
    }
    throw new ReadError("AI 这次读不出来，请自己填。");
  } catch (e) {
    throw explain(e);
  }
}

function explain(e: unknown): Error {
  if (e instanceof ReadError) return e;
  if (e instanceof Anthropic.AuthenticationError) return new ReadError("API key 不对或过期了，请自己填。");
  if (e instanceof Anthropic.RateLimitError) return new ReadError("AI 现在太忙，请自己填。");
  if (e instanceof Anthropic.APIConnectionError) return new ReadError("连不上 AI，请自己填。");
  if (e instanceof Anthropic.APIError) return new ReadError(`AI 不能用（${e.status ?? "未知"}），请自己填。`);
  return new ReadError("AI 读不出来，请自己填。");
}
