/** For devices that cannot draw the 3D map: the recorded story and the numbers as a table. The panel, the timeline and the text work as usual. */
import type { ReactNode } from "react";
import type { Plan } from "../engine/plan";
import { PACKED } from "../scene/pack";
import type { Pillar } from "../story/moment";
import { wholeWaiting } from "../story/timeline";
import { Figures } from "./Figures";
import { people } from "./words";

/** The offline file finds the video next to itself in the same folder */
const VIDEO = PACKED ? "LineBreak-KL-90s.mp4" : "/story.mp4";

/** MapLibre needs WebGL 2. Some computers have it turned off or have no graphics driver. */
export function canDraw(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}

const Story = ({ autoPlay = false }: { autoPlay?: boolean }) => (
  <video className="story-video" src={VIDEO} controls muted playsInline autoPlay={autoPlay} preload="metadata" aria-label="Recorded 90-second story, no sound" />
);

const Why = ({ children }: { children: ReactNode }) => <p className="why" role="status">This device cannot draw the 3D map. {children}</p>;

export const FlatStory = ({ onLeave }: { onLeave: () => void }) => (
  <main className="flat-story" data-ready>
    <Why>This is a recording of the same story.</Why>
    <Story autoPlay />
    <p className="note">Simulation, not live counts. Data: data.gov.my (CC BY 4.0), Rapid KL notices. Map © OpenStreetMap, OpenFreeMap. Student project, not affiliated with Rapid KL or Prasarana.</p>
    <button type="button" onClick={onLeave}>Exit</button>
  </main>
);

interface Props {
  stations: readonly Pillar[];
  plan: Plan;
  /** Minutes since the buses started. null before that chapter */
  minute: number | null;
}

export function Flat({ stations, plan, minute }: Props) {
  const waiting = minute === null ? null : wholeWaiting(plan, minute);
  return (
    <div className="flat">
      <Why>Here is the recorded story. The numbers and the dispatch plan still work.</Why>
      <div className="flat-row">
        <Story />
        {stations.length > 0 && (
          <table>
            <thead><tr><th>Station</th><th>{waiting ? "Waiting now" : "Let off in an hour"}</th>{!waiting && <th>Still waiting</th>}</tr></thead>
            <tbody>
              {stations.map((p) => (
                <tr key={p.gate}>
                  <th scope="row">{p.name}{p.turnback && <span className="note"> turnback</span>}</th>
                  <td><Figures>{people(waiting ? waiting.get(p.gate)! : p.people)}</Figures></td>
                  {!waiting && <td><Figures>{people(p.waiting)}</Figures></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
