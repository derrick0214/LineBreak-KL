/** People on trains: dots move along their own track and start over at the end, so the number on each track stays the same. */
import { offset, seeded, type Stretch } from "./geometry";

/** Cut every track into small steps first, so playback only has to look things up */
const CELLS = 32;

export class Flow {
  readonly count: number;
  private readonly cells: Float32Array;
  /** For each dot: its track, where it starts, and how many minutes that track takes */
  private readonly stretch: Uint16Array;
  private readonly phase: Float32Array;
  private readonly minutes: Float32Array;
  private readonly aside: Float32Array;
  /** When there are fewer people, leave out the dots with high numbers first */
  private readonly rank: Float32Array;
  private readonly out: Float32Array;

  /** The key of aboard is "platform>platform" */
  constructor(
    aboard: ReadonlyMap<string, number>,
    peoplePerDot: number,
    stretchOf: (from: string, to: string) => Stretch & { minutes: number },
    /** Metres across the track that the dots spread over */
    spread = 60,
  ) {
    const random = seeded(26);
    const cells: number[] = [];
    const stretch: number[] = [];
    const phase: number[] = [];
    const minutes: number[] = [];
    const aside: number[] = [];
    const rank: number[] = [];
    const lot = seeded(8);
    let index = 0;
    for (const [way, people] of aboard) {
      const [from, to] = way.split(">") as [string, string];
      const s = stretchOf(from, to);
      for (let i = 0; i <= CELLS; i++) cells.push(...s.route.path.at(s.from + ((s.to - s.from) * i) / CELLS));
      // Less than one dot is drawn by chance, so the total stays right
      const dots = Math.floor(people / peoplePerDot + random());
      for (let i = 0; i < dots; i++) {
        stretch.push(index);
        phase.push(random());
        minutes.push(s.minutes);
        const [x, y] = offset([0, 0], (random() - 0.5) * spread, (random() - 0.5) * spread);
        aside.push(x, y);
        rank.push(lot());
      }
      index++;
    }
    this.count = stretch.length;
    this.cells = Float32Array.from(cells);
    this.stretch = Uint16Array.from(stretch);
    this.phase = Float32Array.from(phase);
    this.minutes = Float32Array.from(minutes);
    this.aside = Float32Array.from(aside);
    this.rank = Float32Array.from(rank);
    this.out = new Float32Array(this.count * 3);
  }

  /** Position of every dot after some minutes: [longitude, latitude, height, ...]. busy: share of the original number of people. up: metres above the street */
  at(ride: number, busy: number, up = 0): Float32Array {
    const { cells, stretch, phase, minutes, aside, rank, out } = this;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      if (rank[i]! >= busy) continue;
      const along = (phase[i]! + ride / minutes[i]!) % 1;
      const cell = Math.min(CELLS - 1, Math.floor(along * CELLS));
      const f = along * CELLS - cell;
      const at = (stretch[i]! * (CELLS + 1) + cell) * 2;
      out[n++] = cells[at]! + (cells[at + 2]! - cells[at]!) * f + aside[i * 2]!;
      out[n++] = cells[at + 1]! + (cells[at + 3]! - cells[at + 1]!) * f + aside[i * 2 + 1]!;
      out[n++] = up;
    }
    return out.subarray(0, n);
  }
}
