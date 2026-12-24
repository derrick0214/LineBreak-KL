/** 每场断线怎么讲：章节、文字、镜头。数字都从资料算，不写在这里。 */
import type { IncidentId } from "../engine/scenarios";
import type { ChapterKind } from "./timeline";

export interface Story {
  /** 网址用 */
  slug: string;
  date: string;
  usual: { title: string; when: string };
  chapters: readonly { kind: ChapterKind; title: string }[];
  /** 放人和派车都从这一分钟开始算（从午夜算起） */
  startMin: number;
  /** 预计要修多久，面板一开始的选择 */
  durationMin: number;
  /** 断了的那一章 */
  broken: { title: string; lines: readonly [string, string] };
  /** 派巴士那一章，说明这是假设什么 */
  ifSent: string;
  /** 一定要让人看到的提醒 */
  warnings: readonly string[];
  /** 断口本身有争议，派车是假设它一直断着 */
  disputed?: true;
  camera: { center: [number, number]; zoom: number; pitch: number; bearing: number };
  /** 手机上镜头往后退几度，人柱才不会被文字盖住 */
  phoneShift: [number, number];
  /** 面板打开时，镜头往右几度 */
  panelShift: [number, number];
  /** 人柱里一个人占几米高 */
  metresPerPerson: number;
}

const FULL = [
  { kind: "break", title: "轨道断电" },
  { kind: "setdown", title: "整车人被放下来" },
] as const;

export const STORIES: Record<IncidentId, Story> = {
  A: {
    slug: "2026-11-26",
    date: "11 月 26 日",
    usual: { title: "平常的星期四", when: "早上 8 点多" },
    chapters: [{ kind: "usual", title: "平常的星期四" }, ...FULL, { kind: "dispatch", title: "派巴士" }],
    startMin: 8 * 60,
    durationMin: 120,
    broken: {
      title: "11 月 26 日，轨道断电",
      lines: ["Lembah Subang 至 Subang Jaya，正常列车过不去。", "几时开始没有官方说法，早上 6:33 已经有乘客发帖。"],
    },
    ifSent: "如果 8 点就派出",
    warnings: [],
    // 从西边望过去：Lembah Subang 在左，Subang Jaya 在右，市中心在远处
    camera: { center: [101.6045, 3.1025], zoom: 13.55, pitch: 54, bearing: 90 },
    phoneShift: [-0.0245, -0.0035],
    panelShift: [0, -0.0068],
    metresPerPerson: 0.8,
  },
  B: {
    slug: "2026-12-08",
    date: "12 月 8 日",
    usual: { title: "平常的星期二", when: "早上 9 点多" },
    chapters: [
      { kind: "usual", title: "平常的星期二" },
      { kind: "notices", title: "公告一直在改" },
      { kind: "dispatch", title: "派巴士" },
    ],
    startMin: 10 * 60 + 20,
    durationMin: 180,
    broken: { title: "12 月 8 日，信号故障", lines: ["", ""] },
    ifSent: "假设从 10:20 起一直断着，马上派出",
    disputed: true,
    warnings: ["11:06 的声明说 10:00 已经恢复。如果那是真的，就不用派这些车。这里照折返公告算。"],
    // 从南边望过去：Lembah Subang 在左，Taman Jaya 在右
    camera: { center: [101.6195, 3.1105], zoom: 13, pitch: 54, bearing: 8 },
    phoneShift: [0, -0.03],
    panelShift: [0.0105, 0],
    metresPerPerson: 0.8,
  },
  C: {
    slug: "2026-05-12",
    date: "5 月 12 日",
    usual: { title: "平常的星期二", when: "傍晚 6 点多" },
    chapters: [
      { kind: "usual", title: "平常的星期二" },
      { kind: "break", title: "列车停住" },
      { kind: "setdown", title: "下班的人被放下来" },
      { kind: "dispatch", title: "派巴士" },
    ],
    startMin: 18 * 60 + 34,
    durationMin: 180,
    broken: {
      title: "5 月 12 日，列车停在 Pasar Seni",
      lines: ["傍晚 6:34，Bangsar 至 KL Sentral，正常列车过不去。", "接驳安排维持到当天收车。"],
    },
    ifSent: "如果 6:34 就派出",
    warnings: [],
    // 从东南边望过去：Bangsar 在左，KL Sentral 在右
    camera: { center: [101.681, 3.1335], zoom: 14.35, pitch: 54, bearing: 318 },
    phoneShift: [0.008, -0.009],
    panelShift: [0.0022, 0.0022],
    metresPerPerson: 0.22,
  },
  D: {
    slug: "2026-05-28",
    date: "5 月 28 日",
    usual: { title: "平常的星期四", when: "早上 8 点多" },
    chapters: [
      { kind: "usual", title: "平常的星期四" },
      { kind: "break", title: "列车出轨" },
      { kind: "setdown", title: "整车人被放下来" },
      { kind: "reroute", title: "谁有路可转" },
      { kind: "dispatch", title: "派巴士" },
    ],
    startMin: 8 * 60,
    durationMin: 180,
    broken: {
      title: "5 月 28 日，列车出轨",
      lines: ["Pudu 至 Cheras 和 Pandan Jaya，两条线一起断。", "早上 6:15 有乘客说在 Chan Sow Lin 附近遇到事故，没有官方时间。"],
    },
    ifSent: "如果 8 点就派出",
    warnings: ["前一天是假期，平常的人数估得不准。", "这是早上的断口，下午 Maluri 至 Chan Sow Lin 已经有接驳列车。"],
    // 从东南边望过去，市中心在后面
    camera: { center: [101.7215, 3.1262], zoom: 13.45, pitch: 54, bearing: 300 },
    phoneShift: [0.02, -0.01],
    panelShift: [0.0035, 0.006],
    metresPerPerson: 0.6,
  },
};
