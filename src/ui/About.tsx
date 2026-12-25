import { useEffect, useState } from "react";
import type { Day, Settings } from "../story/incident";
import { clockText } from "../story/timeline";
import { percent } from "./words";

/** 长的说明收在这里；模拟、来源、学生项目这三件事一直看得到 */
export function About({ day, settings: s }: { day: Day; settings: Settings }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.code === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const train = !day.shuttle?.crosses ? null : s.trainEveryMin === null ? "没有接驳列车" : `接驳列车 ${s.trainEveryMin} 分钟一班，一列 ${s.trainCapacity} 人`;
  return (
    <div className="about">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.8v.2" /></svg>
        资料与假设
      </button>
      {open && (
        <div className="about-card" role="region" aria-label="资料与假设">
          <h3>这是模拟，不是实时人数</h3>
          <p>
            {day.id === "X" ? "人数用平常工作日的资料，" : "人数用当时平常日子的资料，"}从 {clockText(day.story.startMin)} 算起。
            每小时的比例借用 KTM 2025 的资料，掉头的列车照平常的班次。
          </p>
          <p>假设：{[train, `往市中心的人占 ${percent(s.cityShare)}`, `巴士来回 ${s.busCycleMin} 分钟，一辆 ${s.busSeats} 人`].filter(Boolean).join("；")}。</p>
          <p>Putrajaya 线资料不齐，那里的人数偏少。{day.missingLines.includes("SA") && "这一天没有 Shah Alam 线的资料，画成灰色。"}</p>
          <h3>资料来源</h3>
          <p>data.gov.my（Rapid Rail 站到站、GTFS、KTM Komuter，CC BY 4.0），Rapid KL 公告。地图 © OpenStreetMap、OpenFreeMap。</p>
          <p>学生项目，跟 Rapid KL 和 Prasarana 没有关系。</p>
          <button type="button" className="text" onClick={() => setOpen(false)}>关掉</button>
        </div>
      )}
    </div>
  );
}
