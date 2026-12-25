/** 官方公告：读出停驶路段和两个折返站，人确认后才点断。只支持 Kelana Jaya 线。 */
import { KJ_STATIONS, type KjStation, platformOf } from "./stations.ts";

/** split 两端折返，slow 列车慢，restored 恢复，info 其他 */
export const STATUSES = ["split", "slow", "restored", "info"] as const;
export type NoticeStatus = (typeof STATUSES)[number];

export interface NoticeReading {
  status: NoticeStatus;
  status_quote: string | null;
  /** 从 Gombak 来的列车在哪里折返 */
  from_gombak: KjStation | null;
  from_gombak_quote: string | null;
  /** 从 Putra Heights 来的列车在哪里折返 */
  from_putra: KjStation | null;
  from_putra_quote: string | null;
  /** 接驳巴士的两端 */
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

/** 要点断哪一段（两端的月台），或为什么还不能 */
export function sectionOfNotice(d: NoticeDraft): { section: [string, string] | null; problem: string | null } {
  if (d.status === "") return { section: null, problem: "First choose what the notice says is happening." };
  if (d.status !== "split") return { section: null, problem: "Trains are not turning back at both ends, so there is no break and no shuttle buses are needed." };
  if (d.fromGombak === "" || d.fromPutra === "") return { section: null, problem: "Both turn-back stations are needed for the calculation. If the notice does not say, call and ask." };
  if (KJ_STATIONS.indexOf(d.fromGombak) >= KJ_STATIONS.indexOf(d.fromPutra)) {
    return { section: null, problem: "The two stations are the wrong way round. Trains from Gombak should turn back at the station closer to Gombak." };
  }
  return { section: [platformOf(d.fromGombak), platformOf(d.fromPutra)], problem: null };
}
