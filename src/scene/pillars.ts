/** 人柱：由光点从地面一层一层往上堆，所以高度就是人数。 */
import type { Wave } from "../story/moment";
import { clamp01, LANDING, secondOf } from "../story/timeline";
import { type LngLat, offset, seeded } from "./geometry";

/** 一个光点代表几人。路线上和人柱里都一样。 */
export const PEOPLE_PER_DOT = 2;
const DOTS_PER_FLOOR = 24;
/** 每个光点落下要几秒 */
const FALL = 0.55;

export interface StackSize {
  metresPerPerson: number;
  /** 半径几米 */
  radius: number;
  /** 从多高落下，几米 */
  fall: number;
}

/** 一个站的光点位置，由下往上编号。同一个号码永远在同一个位置。 */
export class Stack {
  private readonly spots: [number, number, number][] = [];
  private readonly random = seeded(1);

  constructor(
    private readonly centre: LngLat,
    private readonly size: StackSize,
  ) {}

  spot(i: number): [number, number, number] {
    const floor = DOTS_PER_FLOOR * PEOPLE_PER_DOT * this.size.metresPerPerson;
    for (let n = this.spots.length; n <= i; n++) {
      const turn = n * 2.39996; // 黄金角，点不会挤在一起
      const r = this.size.radius * Math.sqrt(((n % DOTS_PER_FLOOR) + 0.5) / DOTS_PER_FLOOR);
      const [lng, lat] = offset(this.centre, r * Math.cos(turn), r * Math.sin(turn));
      this.spots.push([lng, lat, (n / DOTS_PER_FLOOR + 0.5 * this.random()) * floor]);
    }
    return this.spots[i]!;
  }

  /** 还在等的人，直接堆好 */
  addWaiting(people: number, out: number[]): void {
    const count = Math.round(people / PEOPLE_PER_DOT);
    for (let i = 0; i < count; i++) out.push(...this.spot(i));
  }

  /**
   * 重播的第 t 秒：一班一班的人从上面落下。
   * 下面是接驳列车载走的，上面是还在等的。
   */
  addFalling(t: number, hourStart: number, landings: readonly Wave[], carriedPeople: number, carried: number[], waiting: number[]): void {
    const gone = Math.round(carriedPeople / PEOPLE_PER_DOT);
    let i = 0;
    let people = 0;
    for (const wave of landings) {
      const first = i;
      people += wave.people;
      const end = Math.round(people / PEOPLE_PER_DOT);
      for (; i < end; i++) {
        const inRun = (i - first) / (end - first); // 同一班车的人，下面的先落
        const fall = clamp01((t - secondOf(wave.minute, hourStart) - inRun * (LANDING - FALL)) / FALL);
        if (fall === 0) return; // 上面的都还没到
        const [lng, lat, z] = this.spot(i);
        (i < gone ? carried : waiting).push(lng, lat, z + this.size.fall * (1 - fall) ** 2);
      }
    }
  }
}
