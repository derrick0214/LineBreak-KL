import { useEffect, useState } from "react";
import type { Day, Settings } from "../story/incident";
import { clockText } from "../story/timeline";
import { percent } from "./words";

/** The long explanation lives here. That it is a simulation, the sources and that it is a student project are always visible */
export function About({ day, settings: s }: { day: Day; settings: Settings }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.code === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const train = !day.shuttle?.crosses ? null : s.trainEveryMin === null ? "no shuttle train" : `a shuttle train every ${s.trainEveryMin} min holding ${s.trainCapacity} people`;
  return (
    <div className="about">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.8v.2" /></svg>
        Data and assumptions
      </button>
      {open && (
        <div className="about-card" role="region" aria-label="Data and assumptions">
          <div className="about-text">
          <h3>This is a simulation, not live counts</h3>
          <p>
            Numbers come from {day.id === "X" ? "an ordinary weekday" : "ordinary days around that date"}, counted from {clockText(day.story.startMin)}.
            The hourly pattern is borrowed from KTM 2025 data, and trains turning back keep their usual timetable. Trains and buses are drawn larger than life.{day.closed.size === 0 && " Here a train is about 5 times as long as a real one, and time runs about 5 times as fast, so trains pass as they do in real life. Up close it is 3 times for both. They run as often as on a weekday at 8 am, but where each one is right now is not known. Tracks are drawn above the street everywhere, also where they run underground."}
          </p>
          <p>Assumes {[train, `${percent(s.cityShare)} of people heading downtown`, `a ${s.busCycleMin} min bus round trip with ${s.busSeats} people per bus`].filter(Boolean).join(", ")}.</p>
          <p>Putrajaya line data is incomplete, so its numbers are too low. {day.missingLines.includes("SA") ? "There is no Shah Alam line data for this day, so it is drawn in grey." : "Shah Alam line data has no trips to or from other lines, so its numbers are too low as well."}</p>
          <h3>Sources</h3>
          <p>data.gov.my (Rapid Rail station to station, GTFS, KTM Komuter, CC BY 4.0) and Rapid KL notices. Map © OpenStreetMap, OpenFreeMap. Building heights: OpenStreetMap, and where it has none, estimates by Google Open Buildings (2023, 100 m at most). Building colours and lit windows are only for show.</p>
          <p>A student project, not affiliated with Rapid KL or Prasarana.</p>
          </div>
          <button type="button" className="text" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
