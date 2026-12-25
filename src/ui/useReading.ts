import { PACKED } from "../scene/pack";
import { useEffect, useState } from "react";

type Kind = "speech" | "notice";

export interface Ai {
  /** 能不能用；还没问到时是 null */
  ready: boolean | null;
  /** 盲测考过了没有 */
  examined: boolean;
}

/** AI 能不能用。断网、没有 key、没有本机服务，都当作不能用。 */
export function useAi(kind: Kind): Ai {
  const [ai, setAi] = useState<Ai>({ ready: null, examined: false });
  useEffect(() => {
    if (PACKED) return setAi({ ready: false, examined: false }); // 离线版没有服务器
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
