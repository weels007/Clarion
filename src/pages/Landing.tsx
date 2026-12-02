import { QuestionCard } from "../components/Entries";
import { Figure, Notice, SectionHead } from "../components/Stamp";
import { useDeskFeed } from "../hooks/useDesk";
import { formatGen } from "../lib/format";
import { href } from "../lib/router";

const PROCEDURE = [
  {
    number: "01",
    title: "Lock a reward behind a rule",
    text: "The asker writes one question, and the exact rule a cited page must meet for an answer to count.",
  },
  {
    number: "02",
    title: "Answer with one public URL",
    text: "Anyone but the asker files a short assertion and the one page that proves it. One answer per wallet.",
  },
  {
    number: "03",
    title: "The contract reads the page",
    text: "A review fetches that page, strips it to text, and asks a model to apply the rule. Validators rerun it.",
  },
  {
    number: "04",
    title: "The first valid answer is paid",
    text: "The verdict, not the model, moves the money: one award per question, or a refund after the deadline.",
  },
];

export function LandingPage() {
  const feed = useDeskFeed(24);
  const newestAwarded = feed.questions.find((record) => record.status === "AWARDED");
  const open = feed.questions.filter((record) => record.status === "OPEN");
  // Before the first successful read, the desk has no figure to print: zeros and
  // "nothing has been paid yet" would be a claim, not a reading.
  const pending = feed.loading && feed.loadedAt === 0;

  return (
    <>
      <section className="section">
        <SectionHead number="§ 01" title="The desk today" note="Live from the contract" />

        {feed.error === null ? null : (
          <Notice kind="error">
            <strong>The desk could not be read.</strong> {feed.error}
          </Notice>
        )}

        {pending ? (
          <p className="loading">Reading the desk…</p>
        ) : (
          <>
            <div className="figures">
              <Figure label="Questions" value={String(feed.stats.questions)} />
              <Figure label="Awarded" value={String(feed.stats.awarded)} />
              <Figure label="Expired" value={String(feed.stats.expired)} />
              <Figure label="Rewards paid" value={formatGen(feed.stats.total_paid)} unit="GEN" />
            </div>

            {newestAwarded === undefined ? (
              <div className="pull">
                No question has been paid yet. <em>The first verifiable answer is still out
                there.</em>
              </div>
            ) : (
              <div className="pull">
                “{newestAwarded.question}” — one answer of{" "}
                <em>{formatGen(newestAwarded.reward)} GEN</em>, paid because the cited page said
                so, not because anyone vouched for it.
              </div>
            )}
          </>
        )}

        <div className="actions" style={{ paddingTop: "1.2rem" }}>
          <a className="button" href={href("ask")}>
            Ask a question
          </a>
          <a className="button button--quiet" href={href("board")}>
            Read the board
          </a>
        </div>
      </section>

      <section className="section">
        <SectionHead number="§ 02" title="How a fact gets paid" note="Four steps, no trust" />
        <div className="procedure">
          {PROCEDURE.map((step) => (
            <div className="procedure__item" key={step.number}>
              <span className="procedure__number">{step.number}</span>
              <h3 className="procedure__title">{step.title}</h3>
              <p className="procedure__text">{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <SectionHead
          number="§ 03"
          title="Open questions"
          note={pending ? "Reading the desk" : `${open.length} on the desk`}
        />
        {pending ? (
          <p className="loading">Reading the desk…</p>
        ) : open.length === 0 ? (
          <div className="empty">
            <strong>Nothing open</strong>
            Every question on the desk is settled. Ask one of your own.
          </div>
        ) : (
          <div className="ledger">
            {open.slice(0, 6).map((record) => (
              <QuestionCard key={record.id} record={record} />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead number="§ 04" title="What this desk is not" note="By design" />
        <div className="split">
          <div className="stack">
            <p className="prose">
              Clarion is not a dispute court. There are no two contracting parties, no
              acceptance rubric and no partial awards: one reward, one winner, one public
              source.
            </p>
            <p className="prose">
              It is not a conditional vault either. Nothing unlocks for the asker alone; a
              reward either goes to the wallet that proved the fact, or it comes back when
              the deadline passes with nothing proven.
            </p>
            <p className="prose">
              And it is not a betting market. No pools, no sides, no odds — a reward is a
              fee for one fact, and it is paid once.
            </p>
          </div>
          <aside className="sheet sheet--flat">
            <div className="sheet__head">
              <h3 className="sheet__title">The rule of the desk</h3>
            </div>
            <p className="prose" style={{ fontSize: "1rem" }}>
              The asker's rule is the whole contract of a question. If the rule is vague,
              every honest verdict will be vague with it. Write the rule so that a stranger
              holding the same page reaches the same verdict.
            </p>
          </aside>
        </div>
      </section>
    </>
  );
}
