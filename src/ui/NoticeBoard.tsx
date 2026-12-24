import type { Notice, Status } from "../story/notices";
import { clockText } from "../story/timeline";

interface Props {
  status: Status;
  sources: readonly string[];
  onClose: () => void;
}

const SOURCE = { official: "官方", news: "新闻", post: "乘客帖子", unknown: "来源不明" };

/** 到这一刻为止的公告，照原样排出来。互相矛盾时两份都放最上面。 */
export function NoticeBoard({ status: { shown, claims }, sources, onClose }: Props) {
  return (
    <aside className="panel board" aria-label="公告">
      <div className="answer">
        <h2>{claims ? "两份官方说法对不上" : "官方公告"}</h2>
        <button type="button" className="close" onClick={onClose}>收起</button>
      </div>
      {claims && (
        <div className="claims" role="alert">
          <Claim says="已经恢复" notice={claims[0]} />
          <Claim says="还在两端掉头" notice={claims[1]} />
          <p className="note">我们不知道哪一份对，所以不替调度员选。官方宣布恢复之前，两份都留着。</p>
        </div>
      )}
      <ol className="notices">
        {[...shown].reverse().map((n, i) => (
          <li key={n.time} aria-current={i === 0 ? "true" : undefined}>
            <time>{clockText(n.minute)}</time>
            <div>
              {n.what}
              <span className="note"> {SOURCE[n.confidence]}{n.note && `，${n.note}`}</span>
            </div>
          </li>
        ))}
      </ol>
      <p className="note sources">
        原文：
        {sources.map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer">{linkName(url)}</a>
        ))}
      </p>
    </aside>
  );
}

function Claim({ says, notice }: { says: string; notice: Notice }) {
  return (
    <div className="claim">
      <strong>{says}</strong>
      <p><time>{clockText(notice.minute)}</time> {notice.what}</p>
    </div>
  );
}

function linkName(url: string): string {
  const { hostname, pathname } = new URL(url);
  const number = /-(\d+)\/?$/.exec(pathname)?.[1];
  return hostname === "myrapid.com.my" && number ? `Rapid KL 公告 ${number}` : hostname.replace(/^www\./, "");
}
