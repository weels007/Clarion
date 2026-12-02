import { useMemo, useState } from "react";
import { QuestionCard } from "../components/Entries";
import { Notice, SectionHead } from "../components/Stamp";
import { useDeskFeed } from "../hooks/useDesk";
import { href } from "../lib/router";

const FILTERS = ["ALL", "OPEN", "AWARDED", "EXPIRED", "CANCELLED"] as const;

type Filter = (typeof FILTERS)[number];

export function BoardPage() {
  const feed = useDeskFeed(24);
  const [filter, setFilter] = useState<Filter>("ALL");
  // A first paint has no count to print: "newest 0 on the desk" would be a claim.
  const pending = feed.loading && feed.loadedAt === 0;

  const shown = useMemo(() => {
    if (filter === "ALL") {
      return feed.questions;
    }
    return feed.questions.filter((record) => record.status === filter);
  }, [feed.questions, filter]);

  return (
    <section className="section">
      <SectionHead
        number="§ 01"
        title="The question board"
        note={pending ? "Reading the board" : `Newest ${feed.questions.length} on the desk`}
      />

      {feed.error === null ? null : (
        <Notice kind="error">
          <strong>The board could not be read.</strong> {feed.error}
        </Notice>
      )}

      <div className="filters" role="group" aria-label="Filter by status">
        {FILTERS.map((option) => (
          <button
            key={option}
            type="button"
            className="filter"
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
          >
            {option}
          </button>
        ))}
      </div>

      {pending ? <p className="loading">Reading the board…</p> : null}

      {!pending && shown.length === 0 && feed.error === null ? (
        <div className="empty">
          <strong>Nothing to show</strong>
          {filter === "ALL"
            ? "No question has been asked on this desk yet."
            : `No question is ${filter.toLowerCase()} right now.`}
        </div>
      ) : null}

      {shown.length === 0 ? null : (
        <div className="ledger">
          {shown.map((record) => (
            <QuestionCard key={record.id} record={record} />
          ))}
        </div>
      )}

      <div className="actions" style={{ paddingTop: "1.4rem" }}>
        <a className="button" href={href("ask")}>
          Ask a question
        </a>
        <button
          type="button"
          className="button button--quiet"
          onClick={() => {
            void feed.refresh(true);
          }}
        >
          Refresh now
        </button>
      </div>
    </section>
  );
}
