/** 车上的人：光点沿着自己那段轨道一直走，走到底就从头再来，所以每段的人数不变。 */
import { offset, seeded, type Stretch } from "./geometry";

/** 每段轨道先切成很多小格，播放时只要查表 */
const CELLS = 32;

export class Flow {
  readonly count: number;
  private readonly cells: Float32Array;
  /** 每个光点在哪一段、从哪里开始、那段车程几分钟 */
  private readonly stretch: Uint16Array;
  private readonly phase: Float32Array;
  private readonly minutes: Float32Array;
  private readonly aside: Float32Array;
  /** 人少的时候，先不画号码大的 */
  private readonly rank: Float32Array;
  private readonly out: Float32Array;

  /** aboard 的 key 是「月台>月台」 */
  constructor(
    aboard: ReadonlyMap<string, number>,
    peoplePerDot: number,
    stretchOf: (from: string, to: string) => Stretch & { minutes: number },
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
      // 不够一个光点时按机会画，总数才不会偏
      const dots = Math.floor(people / peoplePerDot + random());
      for (let i = 0; i < dots; i++) {
        stretch.push(index);
        phase.push(random());
        minutes.push(s.minutes);
        const [x, y] = offset([0, 0], (random() - 0.5) * 60, (random() - 0.5) * 60);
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

  /** 走了几分钟之后，每个光点的位置：[经度, 纬度, 高度, ...]。busy：人数是原本的几成。 */
  at(ride: number, busy: number): Float32Array {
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
      out[n++] = 0;
    }
    return out.subarray(0, n);
  }
}
