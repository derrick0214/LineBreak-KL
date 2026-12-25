export type Rgb = [number, number, number];

/** A set of colours. Night is the original design. Day means the same things in colours that read well on a light background. */
export interface Tone {
  name: "night" | "day";
  ground: string;
  /** When showing the whole peninsula, land must stand out from the sea */
  groundFar: string;
  water: string;
  border: string;
  street: string;
  highway: string;
  building: string;
  /** The city-centre towers on the cutting page, slightly brighter than their surroundings */
  skyline: string;
  sun: string;
  /** Base map names: Kuala Lumpur, other cities, areas */
  capital: string;
  town: string;
  area: string;
  /** People waiting for a bus: the amber of street lamps */
  waiting: Rgb;
  /** Top of a column */
  crown: Rgb;
  /** People carried by shuttle trains */
  carried: Rgb;
  /** People on trains */
  riding: Rgb;
  /** People on other lines, faded into the background after the dive */
  far: Rgb;
  /** People taking another line */
  rerouted: Rgb;
  /** Sections driven manually, with slow trains */
  slow: Rgb;
  /** Lines without data */
  unknown: Rgb;
  /** The rest of a line that is cut */
  track: Rgb;
  /** The small station dots */
  station: Rgb;
  /** Buses */
  bus: Rgb;
  /** The track pointed at, and the ripple of an arriving train */
  mark: Rgb;
  /** Red is only for the break */
  break: Rgb;
  void: Rgb;
  train: { body: Rgb; frame: Rgb; glass: Rgb; window: Rgb; roof: Rgb };
  /** Window colour of buses carrying people */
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
  skyline: "#46699a",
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
  track: [74, 96, 126],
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
  skyline: "#b4c4d5",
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
  track: [142, 158, 178],
  station: [120, 138, 158],
  bus: [18, 150, 94],
  mark: [23, 39, 59],
  break: [222, 38, 28],
  void: [28, 34, 44],
  train: { body: [248, 251, 254], frame: [74, 88, 106], glass: [52, 68, 90], window: [112, 140, 168], roof: [190, 202, 216] },
  busWindow: [220, 240, 236],
};

/** The line's colour on the side of a train */
export const vivid = (hex: string): Rgb => [0, 1, 2].map((i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) as Rgb;

const lightness = (c: Rgb): number => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/** The line's colour, adjusted when too close to the background: dark ones brighter at night (Sri Petaling's deep red), light ones darker by day (Putrajaya's yellow) */
export function lit(hex: string, tone: Tone): Rgb {
  const c = vivid(hex);
  if (tone.name === "day") return c.map((x) => Math.round(x * Math.min(1, 138 / lightness(c)))) as Rgb;
  const by = Math.max(0, (85 - lightness(c)) / (255 - lightness(c)));
  return c.map((x) => Math.round(x + (255 - x) * by)) as Rgb;
}

/** Move part of the way towards another colour */
export const toward = (from: Rgb, hex: string, by: number): Rgb => vivid(hex).map((c, i) => Math.round(from[i]! + (c - from[i]!) * by)) as Rgb;

/** A paler official colour: take out half the colour, then mix it into the background */
export function dimmed(hex: string, keep: number, tone: Tone): Rgb {
  const [c, ground] = [vivid(hex), vivid(tone.ground)];
  const grey = lightness(c);
  return c.map((x, i) => Math.round(((x + grey) / 2) * keep + ground[i]! * (1 - keep))) as Rgb;
}
