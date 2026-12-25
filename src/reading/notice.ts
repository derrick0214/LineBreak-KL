/** Official notices: read out the closed section and both turn-back stations. Nothing is cut until a person confirms. Kelana Jaya line only. */
import { KJ_STATIONS, type KjStation, platformOf } from "./stations.ts";

/** split = trains turn back at both ends, slow = trains running slowly, restored = back to normal, info = anything else */
export const STATUSES = ["split", "slow", "restored", "info"] as const;
export type NoticeStatus = (typeof STATUSES)[number];

export interface NoticeReading {
  status: NoticeStatus;
  status_quote: string | null;
  /** Where trains from Gombak turn back */
  from_gombak: KjStation | null;
  from_gombak_quote: string | null;
  /** Where trains from Putra Heights turn back */
  from_putra: KjStation | null;
  from_putra_quote: string | null;
  /** Both ends of the shuttle bus */
  bus: { from: KjStation; to: KjStation } | null;
  bus_quote: string | null;
  unsure: string | null;
}

export interface NoticeDraft {
  status: NoticeStatus | "";
  fromGombak: KjStation | "";
  fromPutra: KjStation | "";
}

export const EMPTY_NOTICE: NoticeDraft = { status: "", fromGombak: "", fromPutra: "" };

export const draftOfNotice = (r: NoticeReading): NoticeDraft => ({
  status: r.status,
  fromGombak: r.from_gombak ?? "",
  fromPutra: r.from_putra ?? "",
});

/** Which section to cut (the platforms at each end), or why that is not possible yet */
export function sectionOfNotice(d: NoticeDraft): { section: [string, string] | null; problem: string | null } {
  if (d.status === "") return { section: null, problem: "First choose what the notice says is happening." };
  if (d.status !== "split") return { section: null, problem: "Trains are not turning back at both ends, so there is no break and no shuttle buses are needed." };
  if (d.fromGombak === "" || d.fromPutra === "") return { section: null, problem: "Both turn-back stations are needed for the calculation. If the notice does not say, call and ask." };
  if (KJ_STATIONS.indexOf(d.fromGombak) >= KJ_STATIONS.indexOf(d.fromPutra)) {
    return { section: null, problem: "The two stations are the wrong way round. Trains from Gombak should turn back at the station closer to Gombak." };
  }
  return { section: [platformOf(d.fromGombak), platformOf(d.fromPutra)], problem: null };
}
