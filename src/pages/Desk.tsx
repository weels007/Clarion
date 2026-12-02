import { QuestionCard } from "../components/Entries";
import { ConfirmButton } from "../components/ConfirmButton";
import { Figure, Notice, SectionHead, Stamp } from "../components/Stamp";
import { useDeskFeed, useWalletDesk } from "../hooks/useDesk";
import { useActivity } from "../lib/activity";
import { formatGen, formatTimestamp, isSameAddress, shortHex } from "../lib/format";
import { href, questionHref } from "../lib/router";
import { useSession } from "../lib/session";

export function DeskPage() {
  const session = useSession();
  const activity = useActivity();
  const feed = useDeskFeed(40);
  const desk = useWalletDesk(session.account);
  // Before the first successful read, a zero or an empty state would be a claim:
  // the page says it is reading instead.
  const feedPending = feed.loading && feed.loadedAt === 0;
  const deskPending = desk.loading && desk.loadedAt === 0;

  const mine = feed.questions.filter(
    (record) => session.account !== null && isSameAddress(record.asker, session.account),
  );

  return (
    <>
      <section className="section">
        <SectionHead number="§ 01" title="My desk" note={session.account ?? "No wallet"} />

        {session.account === null ? (
          <Notice>
            Connect a wallet to see the questions you asked, the answers you filed, and what
            this wallet can still claim.
          </Notice>
        ) : null}

        {feed.error === null ? null : (
          <Notice kind="error">
            <strong>The desk could not be read.</strong> {feed.error}
          </Notice>
        )}

        {desk.error === null ? null : (
          <Notice kind="error">
            <strong>This wallet's desk could not be read.</strong> {desk.error}
          </Notice>
        )}

        {feedPending || deskPending ? (
          <p className="loading" style={{ marginTop: "1rem" }}>
            Reading the desk…
          </p>
        ) : (
          <div className="figures" style={{ marginTop: "1rem" }}>
            <Figure label="To claim" value={formatGen(desk.credit)} unit="GEN" />
            <Figure label="Answers filed" value={String(desk.answered)} />
            <Figure label="Questions asked" value={String(mine.length)} />
            <Figure label="Rewards paid, desk" value={formatGen(feed.stats.total_paid)} unit="GEN" />
          </div>
        )}

        <div className="actions" style={{ paddingTop: "1.2rem" }}>
          <ConfirmButton
            label="Withdraw my credit"
            confirmLabel="Yes — send it to this wallet"
            disabled={session.account === null || desk.credit === "0"}
            busy={activity.isBusy("withdraw")}
            onConfirm={() => {
              if (session.account === null) {
                return;
              }
              void activity
                .run({
                  key: "withdraw",
                  account: session.account,
                  method: "withdraw",
                  label: "Withdraw credit",
                })
                .then(() => desk.refresh());
            }}
          />
          <button
            type="button"
            className="button button--quiet"
            onClick={() => {
              void desk.refresh(true);
              void feed.refresh(true);
            }}
          >
            Refresh now
          </button>
        </div>

        <p className="byline" style={{ paddingTop: "0.9rem" }}>
          Credit is paid by the contract itself, never from another wallet. Withdraw zeroes
          the credit before it sends, so the same credit cannot be pulled twice.
        </p>
      </section>

      <section className="section">
        <SectionHead
          number="§ 02"
          title="Questions I asked"
          note={
            feedPending
              ? "Reading the desk"
              : `${mine.length} of the newest ${feed.questions.length}`
          }
        />
        {feedPending ? (
          <p className="loading">Reading the desk…</p>
        ) : mine.length === 0 ? (
          <div className="empty">
            <strong>Nothing asked from this wallet</strong>
            Ask a question and the reward will be locked behind it.
          </div>
        ) : (
          <div className="ledger">
            {mine.map((record) => (
              <QuestionCard key={record.id} record={record} />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead
          number="§ 03"
          title="Answers I filed"
          note={deskPending ? "Reading the desk" : `${desk.answered} filed in total`}
        />
        {deskPending ? (
          <p className="loading">Reading the desk…</p>
        ) : desk.filed.length === 0 ? (
          <div className="empty">
            <strong>No answers yet</strong>
            Find a question you can prove with one public page, and answer it.
          </div>
        ) : (
          <div className="answers">
            {desk.filed.map((entry) => (
              <div className="answer" key={`${entry.ref.question_id}-${entry.ref.index}`}>
                <div>
                  <div className="answer__claim">
                    {entry.answer === null ? "—" : entry.answer.claim}
                  </div>
                  <div className="answer__who">
                    <a href={questionHref(entry.ref.question_id)}>
                      {entry.ref.question_id} · answer #{entry.ref.index + 1}
                    </a>
                    <span>
                      {entry.question === null ? "—" : entry.question.question}
                    </span>
                  </div>
                  {entry.answer === null || entry.answer.reason === "" ? null : (
                    <div className="answer__reason">{entry.answer.reason}</div>
                  )}
                  {entry.question === null ? null : (
                    <div className="answer__who">
                      <span>reward {formatGen(entry.question.reward)} GEN</span>
                      <span>closed {formatTimestamp(entry.question.closed_ts)}</span>
                    </div>
                  )}
                </div>
                <div className="answer__verdict">
                  <Stamp status={entry.answer === null ? "UNKNOWN" : entry.answer.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead number="§ 04" title="What this wallet can claim" note="Pull payments" />
        <div className="split">
          <div className="stack">
            <p className="prose">
              A reward is never pushed to a wallet. It becomes a credit inside the desk, and
              the wallet withdraws it when it chooses.
            </p>
            <p className="prose">
              {deskPending ? (
                <>Reading what this wallet can claim…</>
              ) : (
                <>
                  This wallet can claim{" "}
                  <strong className="mono">{formatGen(desk.credit)} GEN</strong> right now.
                </>
              )}
            </p>
          </div>
          <aside className="sheet sheet--flat">
            <div className="sheet__head">
              <h3 className="sheet__title">Wallet</h3>
            </div>
            <p className="mono">{session.account === null ? "not connected" : session.account}</p>
            <div className="pair">
              <div>
                <div className="pair__label">Short</div>
                <div className="pair__value">
                  {session.account === null ? "—" : shortHex(session.account, 10, 8)}
                </div>
              </div>
            </div>
            <div className="actions" style={{ paddingTop: "1rem" }}>
              <a className="button button--quiet" href={href("activity")}>
                Session activity
              </a>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
