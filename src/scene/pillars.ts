/** 人柱：由光点从地面一层一层往上堆，所以高度就是人数。 */
import { LANDING, runsPerHour, secondOf, clamp01 } from "../story/timeline";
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

export class PillarDots {
  private readonly target: Float32Array;
  /** 每个光点第几秒开始落下 */
  private readonly start: Float32Array;

  constructor(centre: LngLat, people: number, headwayMin: number) {
    const count = Math.round(people / PEOPLE_PER_DOT);
    const floor = DOTS_PER_FLOOR * PEOPLE_PER_DOT * METRES_PER_PERSON;
    const runs = runsPerHour(headwayMin);
    const random = seeded(1);
    this.target = new Float32Array(count * 3);
    this.start = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const turn = i * 2.39996; // 黄金角，点不会挤在一起
      const r = RADIUS * Math.sqrt(((i % DOTS_PER_FLOOR) + 0.5) / DOTS_PER_FLOOR);
      const [lng, lat] = offset(centre, r * Math.cos(turn), r * Math.sin(turn));
      this.target.set([lng, lat, (i / DOTS_PER_FLOOR + 0.5 * random()) * floor], i * 3);
      // 同一班车的人，下面的先落
      const run = Math.floor((i * runs) / count);
      const inRun = (i * runs) / count - run;
      this.start[i] = secondOf((run + 1) * headwayMin) + inRun * (LANDING - FALL);
    }
  }

  /** 把这一秒看得到的光点加进两堆：下面是载走的，上面是还在等的 */
  add(t: number, carriedPeople: number, carried: number[], waiting: number[]): void {
    const gone = Math.round(carriedPeople / PEOPLE_PER_DOT);
    for (let i = 0; i < this.start.length; i++) {
      const fall = clamp01((t - this.start[i]!) / FALL);
      if (fall === 0) break; // 上面的都还没到
      const z = this.target[i * 3 + 2]! + FALL_METRES * (1 - fall) ** 2;
      (i < gone ? carried : waiting).push(this.target[i * 3]!, this.target[i * 3 + 1]!, z);
    }
  }
}
