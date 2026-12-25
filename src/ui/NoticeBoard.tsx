import type { Notice, Status } from "../story/notices";
import { inEnglish } from "../story/english";
import { clockText } from "../story/timeline";

interface Props {
  status: Status;
  sources: readonly string[];
  onClose: () => void;
}

const SOURCE = { official: "Official", news: "News", post: "Passenger post", unknown: "Source unclear" };

/** 到这一刻为止的公告，照原样排出来。互相矛盾时两份都放最上面。 */
export function NoticeBoard({ status: { shown, claims }, sources, onClose }: Props) {
  return (
    <aside className="panel board" aria-label="Notices">
      <div className="answer">
        <h2>{claims ? "Two official accounts disagree" : "Official notices"}</h2>
        <button type="button" className="close" onClick={onClose}>Close</button>
      </div>
      {claims && (
        <div className="claims" role="alert">
          <Claim says="Restored" notice={claims[0]} />
          <Claim says="Still turning back" notice={claims[1]} />
          <p className="note">We do not know which is right, so we do not choose for the controller. Both stay up until an official restoration.</p>
        </div>
      )}
      <ol className="notices">
        {[...shown].reverse().map((n, i) => (
          <li key={n.time} aria-current={i === 0 ? "true" : undefined}>
            <time>{clockText(n.minute)}</time>
            <div>
              {inEnglish(n.what)}
              <span className="note source">{SOURCE[n.confidence]}{n.note && `. ${inEnglish(n.note)}`}</span>
            </div>
          </li>
        ))}
      </ol>
      <p className="note sources">
        Originals:{" "}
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
      <p><time>{clockText(notice.minute)}</time> {inEnglish(notice.what)}</p>
    </div>
  );
}

function linkName(url: string): string {
  const { hostname, pathname } = new URL(url);
  const number = /-(\d+)\/?$/.exec(pathname)?.[1];
  return hostname === "myrapid.com.my" && number ? `Rapid KL notice ${number}` : hostname.replace(/^www\./, "");
}
