/** Columns of people: dots pile up from the ground layer by layer, so the height is the number of people. */
import type { Wave } from "../story/moment";
import { clamp01, LANDING, secondOf } from "../story/timeline";
import { type LngLat, offset, seeded } from "./geometry";

/** How many people one dot stands for, the same on lines and in columns. */
export const PEOPLE_PER_DOT = 2;
const DOTS_PER_FLOOR = 24;
/** Seconds for one dot to fall */
const FALL = 0.55;

export interface StackSize {
  metresPerPerson: number;
  /** Radius in metres */
  radius: number;
  /** Height they fall from, in metres */
  fall: number;
}

/** Dot positions at one station, numbered from the bottom up. The same number is always in the same place. */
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
      const turn = n * 2.39996; // The golden angle keeps the dots from crowding
      const r = this.size.radius * Math.sqrt(((n % DOTS_PER_FLOOR) + 0.5) / DOTS_PER_FLOOR);
      const [lng, lat] = offset(this.centre, r * Math.cos(turn), r * Math.sin(turn));
      this.spots.push([lng, lat, (n / DOTS_PER_FLOOR + 0.5 * this.random()) * floor]);
    }
    return this.spots[i]!;
  }

  /** People still waiting, stacked straight away */
  addWaiting(people: number, out: number[]): void {
    const count = Math.round(people / PEOPLE_PER_DOT);
    for (let i = 0; i < count; i++) out.push(...this.spot(i));
  }

  /**
   * Second t of the replay: people fall from above, one trainload after another.
   * Carried by shuttle trains at the bottom, still waiting on top.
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
        const inRun = (i - first) / (end - first); // Within one trainload, the lower ones fall first
        const fall = clamp01((t - secondOf(wave.minute, hourStart) - inRun * (LANDING - FALL)) / FALL);
        if (fall === 0) return; // Nobody above this has arrived yet
        const [lng, lat, z] = this.spot(i);
        (i < gone ? carried : waiting).push(lng, lat, z + this.size.fall * (1 - fall) ** 2);
      }
    }
  }
}
