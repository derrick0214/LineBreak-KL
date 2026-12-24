/** 人柱：由光点从地面一层一层往上堆，所以高度就是人数。 */
import { clamp01, LANDING, runsPerHour, secondOf } from "../story/timeline";
import { type LngLat, offset, seeded } from "./geometry";

/** 一个光点代表几人。路线上和人柱里都一样。 */
export const PEOPLE_PER_DOT = 2;
/** 人柱里一个人占几米高 */
export const METRES_PER_PERSON = 0.8;
const RADIUS = 135;
const DOTS_PER_FLOOR = 24;
/** 每个光点落下要几秒、从多高落下 */
const FALL = 0.55;
const FALL_METRES = 200;

/** 一个站的光点位置，由下往上编号。同一个号码永远在同一个位置。 */
export class Stack {
  private readonly spots: [number, number, number][] = [];
  private readonly random = seeded(1);

  constructor(private readonly centre: LngLat) {}

  spot(i: number): [number, number, number] {
    const floor = DOTS_PER_FLOOR * PEOPLE_PER_DOT * METRES_PER_PERSON;
    for (let n = this.spots.length; n <= i; n++) {
      const turn = n * 2.39996; // 黄金角，点不会挤在一起
      const r = RADIUS * Math.sqrt(((n % DOTS_PER_FLOOR) + 0.5) / DOTS_PER_FLOOR);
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
   * 重播的第 t 秒：一班一班的人从上面落下。total 是整小时的人数。
   * 下面是接驳列车载走的，上面是还在等的。
   */
  addFalling(t: number, total: number, carriedPeople: number, headwayMin: number, carried: number[], waiting: number[]): void {
    const count = Math.round(total / PEOPLE_PER_DOT);
    const gone = Math.round(carriedPeople / PEOPLE_PER_DOT);
    const runs = runsPerHour(headwayMin);
    for (let i = 0; i < count; i++) {
      const run = Math.floor((i * runs) / count);
      const inRun = (i * runs) / count - run; // 同一班车的人，下面的先落
      const fall = clamp01((t - secondOf((run + 1) * headwayMin) - inRun * (LANDING - FALL)) / FALL);
      if (fall === 0) break; // 上面的都还没到
      const [lng, lat, z] = this.spot(i);
      (i < gone ? carried : waiting).push(lng, lat, z + FALL_METRES * (1 - fall) ** 2);
    }
  }
}
