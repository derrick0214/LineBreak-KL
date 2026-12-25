/**
 * Asks ILMU to fill in the form. Runs only in the server, the page never gets the key.
 * The API follows https://docs.ilmu.ai/docs/api/chat-completions.md
 */
import type { NoticeReading } from "../src/reading/notice.ts";
import type { SpeechReading } from "../src/reading/speech.ts";
import { EFFORT, instructions, type Kind, MODEL, TASKS } from "./prompts.ts";

const URL_CHAT = "https://api.ilmu.ai/v1/chat/completions";
/** ILMU itself stops at about 110 seconds, so wait slightly longer */
const PATIENCE_MS = 115_000;

export interface Read<T> {
  reading: T;
  /** The model that really answered */
  model: string;
  /** Tokens used: sent and received */
  tokens: [sent: number, received: number];
}

/** A reason to show the controller, without the key or internal details */
export class ReadError extends Error {}
/** Lost connection, too slow or too busy: no answer at all, so it may be asked again */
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
  // If the format is wrong, ask once more. If it still fails, let the person fill it in
  for (let tries = 0; tries < 2; tries++) {
    const reply = await ask({
      model,
      temperature: 0,
      max_tokens: 16_000,
      reasoning_effort: EFFORT,
      response_format: { type: "json_object" }, // GLM only supports this one. The format is in the instructions and checked below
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

const CHINESE = /[\u3400-\u9fff]/;
/** Shown if the note cannot be put into English */
export const NOT_SURE = "something in this sentence is unclear. Please check every field.";

/**
 * The frozen speech prompt asks for the note to the controller in Chinese, and changing it would void the exam.
 * So the note alone is translated afterwards. The numbers in the form are not touched.
 */
export async function noteInEnglish(note: string | null, translate = askForEnglish): Promise<string | null> {
  if (note === null || !CHINESE.test(note)) return note;
  try {
    const english = (await translate(note)).trim();
    return english && !CHINESE.test(english) ? english : NOT_SURE;
  } catch {
    return NOT_SURE;
  }
}

async function askForEnglish(note: string): Promise<string> {
  const reply = await ask({
    model: MODEL,
    temperature: 0,
    max_tokens: 1000,
    reasoning_effort: "low", // about a second, and there is nothing to think about
    messages: [
      { role: "system", content: "Translate this note into one short, plain English sentence for the controller who sends shuttle buses during a train disruption. The vehicles are buses. Translate quoted words too. Keep all numbers and station names. Reply with the sentence only." },
      { role: "user", content: note },
    ],
  });
  return reply.choices?.[0]?.message?.content ?? "";
}

/** What the page gets: the same reading, with the note in English */
export async function readForPage(kind: Kind, text: string): Promise<Read<SpeechReading | NoticeReading>> {
  const answer = await read(kind, text);
  return { ...answer, reading: { ...answer.reading, unsure: await noteInEnglish(answer.reading.unsure) } };
}

/** Some models wrap the JSON in ``` */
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
        "x-ilmu-no-capture": "true", // Ask ILMU not to store the content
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
