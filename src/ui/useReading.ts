import { PACKED } from "../scene/pack";
import { useEffect, useState } from "react";

type Kind = "speech" | "notice";

export interface Ai {
  /** Whether it can be used. null until we know */
  ready: boolean | null;
  /** Whether it passed the blind test */
  examined: boolean;
}

/** Whether the AI can be used. No network, no key and no local server all count as no. */
export function useAi(kind: Kind): Ai {
  const [ai, setAi] = useState<Ai>({ ready: null, examined: false });
  useEffect(() => {
    if (PACKED) return setAi({ ready: false, examined: false }); // The offline version has no server
    let gone = false;
    fetch("/api/ai")
      .then((r) => r.json() as Promise<Record<Kind, Ai>>)
      .then((all) => !gone && setAi(all[kind]))
      .catch(() => !gone && setAi({ ready: false, examined: false }));
    return () => {
      gone = true;
    };
  }, [kind]);
  return ai;
}

export async function askAi<T>(kind: Kind, text: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, text }) });
  } catch {
    throw new Error("Cannot reach the AI. Please fill in the form yourself.");
  }
  const body = (await response.json().catch(() => ({}))) as { reading?: T; error?: string };
  if (!response.ok || !body.reading) throw new Error(body.error ?? "The AI could not read it. Please fill in the form yourself.");
  return body.reading;
}
