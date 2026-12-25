export type Rgb = [number, number, number];

/** 一套颜色。夜晚是原本的设计，白天是同样的意思换成浅底看得清楚的颜色。 */
export interface Tone {
  name: "night" | "day";
  ground: string;
  /** 看整个半岛时，陆地要跟海分得开 */
  groundFar: string;
  water: string;
  border: string;
  street: string;
  highway: string;
  building: string;
  sun: string;
  /** 底图地名：吉隆坡、其他城市、地区 */
  capital: string;
  town: string;
  area: string;
  /** 等巴士的人：路灯的琥珀色 */
  waiting: Rgb;
  /** 柱顶 */
  crown: Rgb;
  /** 被接驳列车载走的人 */
  carried: Rgb;
  /** 车上的人 */
  riding: Rgb;
  /** 俯冲之后，其他路线上的人退到背景里 */
  far: Rgb;
  /** 改搭其他线的人 */
  rerouted: Rgb;
  /** 人工驾驶、列车慢的路段 */
  slow: Rgb;
  /** 没有资料的线 */
  unknown: Rgb;
  /** 车站的小点 */
  station: Rgb;
  /** 巴士 */
  bus: Rgb;
  /** 指着的轨道、列车到站的涟漪 */
  mark: Rgb;
  /** 红色只留给断口 */
  break: Rgb;
  void: Rgb;
  train: { body: Rgb; frame: Rgb; glass: Rgb; window: Rgb; roof: Rgb };
  /** 载着人的巴士，车窗的颜色 */
  busWindow: Rgb;
}

export const NIGHT: Tone = {
  name: "night",
  ground: "#0e1928",
  groundFar: "#1a2f4a",
  water: "#081019",
  border: "#4d6b90",
  street: "#16253a",
  highway: "#1d3049",
  building: "#2a4266",
  sun: "#a9c1dc",
  capital: "#edf1f5",
  town: "#a9b9cb",
  area: "#d3dfec",
  waiting: [255, 190, 92],
  crown: [255, 214, 140],
  carried: [150, 178, 203],
  riding: [236, 214, 178],
  far: [112, 140, 176],
  rerouted: [92, 196, 255],
  slow: [226, 232, 240],
  unknown: [52, 68, 90],
  station: [112, 134, 160],
  bus: [116, 235, 176],
  mark: [226, 233, 242],
  break: [255, 59, 48],
  void: [0, 0, 0],
  train: { body: [222, 230, 240], frame: [58, 70, 88], glass: [30, 42, 60], window: [255, 221, 150], roof: [176, 190, 208] },
  busWindow: [255, 232, 170],
};

export const DAY: Tone = {
  name: "day",
  ground: "#eaeff4",
  groundFar: "#dfe7ee",
  water: "#b9cfe2",
  border: "#8ea3b9",
  street: "#d9e1e9",
  highway: "#c5d1dd",
  building: "#d3dde7",
  sun: "#ffffff",
  capital: "#17273b",
  town: "#4a5f77",
  area: "#40546b",
  waiting: [222, 122, 10],
  crown: [240, 150, 40],
  carried: [92, 118, 146],
  riding: [60, 78, 104],
  far: [130, 148, 170],
  rerouted: [0, 122, 204],
  slow: [40, 58, 82],
  unknown: [190, 200, 211],
  station: [120, 138, 158],
  bus: [18, 150, 94],
  mark: [23, 39, 59],
  break: [222, 38, 28],
  void: [28, 34, 44],
  train: { body: [248, 251, 254], frame: [74, 88, 106], glass: [52, 68, 90], window: [112, 140, 168], roof: [190, 202, 216] },
  busWindow: [220, 240, 236],
};

/** 列车身上那条线的颜色 */
export const vivid = (hex: string): Rgb => [0, 1, 2].map((i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) as Rgb;

const lightness = (c: Rgb): number => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/** 路线的颜色，跟底色太接近的调一点：夜里太暗的（Sri Petaling 的深红）提亮，白天太亮的（Putrajaya 的黄）压暗 */
export function lit(hex: string, tone: Tone): Rgb {
  const c = vivid(hex);
  if (tone.name === "day") return c.map((x) => Math.round(x * Math.min(1, 138 / lightness(c)))) as Rgb;
  const by = Math.max(0, (85 - lightness(c)) / (255 - lightness(c)));
  return c.map((x) => Math.round(x + (255 - x) * by)) as Rgb;
}

/** 往另一个颜色靠近几成 */
export const toward = (from: Rgb, hex: string, by: number): Rgb => vivid(hex).map((c, i) => Math.round(from[i]! + (c - from[i]!) * by)) as Rgb;

/** 官方颜色变淡：先褪一半颜色，再混进底色里 */
export function dimmed(hex: string, keep: number, tone: Tone): Rgb {
  const [c, ground] = [vivid(hex), vivid(tone.ground)];
  const grey = lightness(c);
  return c.map((x, i) => Math.round(((x + grey) / 2) * keep + ground[i]! * (1 - keep))) as Rgb;
}
