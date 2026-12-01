import { useState } from "react";
import { Notice, SectionHead, Stamp } from "../components/Stamp";
import { useActivity } from "../lib/activity";
import { formatClock, shortHex } from "../lib/format";
import { href } from "../lib/router";
import { explorerTx } from "../lib/wallet";
import type { ActivityEntry } from "../lib/activity";

const STATUS_LABEL: Record<ActivityEntry["status"], string> = {
  pending: "PENDING",
  accepted: "ACCEPTED",
  failed: "FAILED",
  error: "ERROR",
};

export function ActivityPage() {
  const activity = useActivity();
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(hash: string) {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(hash);
      window.setTimeout(() => setCopied(null), 2_000);
    } catch {
      setCopied(null);
    }
  }

  return (
    <section className="section">
      <SectionHead
        number="§ 01"
        title="Session activity"
        note={`${activity.entries.length} in this browser`}
      />

      <Notice>
        These are the transactions this browser sent during this session, kept in the tab
        only. The desk's own ledger is the contract: this list proves nothing on its own.
      </Notice>

      {activity.entries.length === 0 ? (
        <div className="empty" style={{ marginTop: "1rem" }}>
          <strong>Nothing sent yet</strong>
          Ask, answer, review, judge, close or withdraw, and every transaction lands here
          with its hash and its outcome.
        </div>
      ) : (
        <div className="activity" style={{ marginTop: "1rem" }}>
          {activity.entries.map((entry) => (
            <div className="activity__row" key={entry.id}>
              <div>
                <div className="activity__method">{entry.method}</div>
                <div className="activity__label">
                  {entry.label} · {formatClock(entry.createdAt)}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <Stamp status={STATUS_LABEL[entry.status]} />
              </div>

              {entry.hash === null ? null : (
                <div className="activity__hash">{entry.hash}</div>
              )}

              {entry.error === null ? null : (
                <div className="activity__hash" style={{ color: "var(--accent)" }}>
                  {entry.error}
                </div>
              )}

              <div className="activity__tools">
                {entry.hash === null ? (
                  <span className="byline">no hash yet</span>
                ) : (
                  <>
                    <a
                      className="link-button"
                      href={explorerTx(entry.hash)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open in explorer
                    </a>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => {
                        void copy(entry.hash ?? "");
                      }}
                    >
                      {copied === entry.hash ? "Copied" : `Copy ${shortHex(entry.hash, 8, 6)}`}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="actions" style={{ paddingTop: "1.4rem" }}>
        <button type="button" className="button button--quiet" onClick={activity.clear}>
          Clear this list
        </button>
        <a className="button button--quiet" href={href("board")}>
          Back to the board
        </a>
      </div>
    </section>
  );
}
