import { useMemo, useState } from "react";
import type { Network } from "../engine/network";
import type { Route } from "../scene/geometry";
import { nameOf } from "../story/moment";

interface Props {
  net: Network;
  routes: ReadonlyMap<string, Route>;
  warnings: ReadonlyMap<string, string[]>;
  /** Pointed at on the map, or already cut */
  track: string | null;
  /** track is already cut and its warnings are at the top of the panel, so do not repeat them here */
  done: boolean;
  onPreview: (track: string | null) => void;
  onCut: (track: string) => void;
}

export const segmentName = (net: Network, track: string): string =>
  net.tracks.get(track)!.map((p) => nameOf(net, net.gateOf(p))).join(" to ");

/** Works without the map: choose a line, then a segment */
export function SegmentPicker({ net, routes, warnings, track, done, onPreview, onCut }: Props) {
  const lineOf = (key: string) => net.stations.get(net.tracks.get(key)![0])!.line;
  const byLine = useMemo(() => {
    const out = new Map<string, string[]>([...routes.keys()].map((l) => [l, []]));
    for (const key of net.tracks.keys()) out.get(net.stations.get(net.tracks.get(key)![0])!.line)!.push(key);
    return out;
  }, [net, routes]);
  const [chosen, setChosen] = useState(track);
  // Follows when another segment is pointed at on the map
  const [seen, setSeen] = useState(track);
  if (track !== seen) {
    setSeen(track);
    if (track) setChosen(track);
  }
  const current = chosen ?? byLine.values().next().value![0]!;
  const line = lineOf(current);
  const choose = (key: string) => {
    setChosen(key);
    onPreview(key);
  };
  return (
    <form
      className="picker"
      onSubmit={(e) => {
        e.preventDefault();
        onCut(current);
      }}
    >
      <label>
        Line
        <select value={line} onChange={(e) => choose(byLine.get(e.currentTarget.value)![0]!)}>
          {[...byLine.keys()].map((l) => <option key={l} value={l}>{routes.get(l)!.name}</option>)}
        </select>
      </label>
      <label>
        Segment
        <select value={current} onChange={(e) => choose(e.currentTarget.value)}>
          {byLine.get(line)!.map((key) => <option key={key} value={key}>{segmentName(net, key)}</option>)}
        </select>
      </label>
      {!(done && track && lineOf(track) === line) && warnings.get(line)!.map((w) => <p key={w} className="warning">{w}</p>)}
      {!(done && current === track) && <button type="submit" className="cut">Cut this segment</button>}
    </form>
  );
}
