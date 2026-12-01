import type { ReactNode } from "react";
import { countdown, formatGen, isSameAddress, shortHex } from "../lib/format";
import { questionHref } from "../lib/router";
import type { AnswerRecord, QuestionRecord } from "../lib/types";
import { Stamp } from "./Stamp";

export function QuestionCard({ record }: { record: QuestionRecord }) {
  const left = countdown(record.deadline);
  return (
    <a className="entry" href={questionHref(record.id)}>
      <span className="entry__id">{record.id}</span>
      <span>
        <span className="entry__question">{record.question}</span>
        <span className="entry__meta">
          <Stamp status={record.status} />
          <span>
            {record.answer_count} {record.answer_count === 1 ? "answer" : "answers"}
          </span>
          <span>{record.status === "OPEN" ? left.text : "closed"}</span>
          <span>by {shortHex(record.asker, 6, 4)}</span>
        </span>
      </span>
      <span className="entry__reward">
        {formatGen(record.reward)}
        <span className="figure__unit">GEN</span>
      </span>
    </a>
  );
}

export function AnswerRow({
  answer,
  viewer,
  actions,
}: {
  answer: AnswerRecord;
  viewer: string | null;
  actions?: ReactNode;
}) {
  const mine = viewer !== null && isSameAddress(viewer, answer.answerer);
  return (
    <div className="answer">
      <div>
        <div className="answer__claim">{answer.claim}</div>
        <div className="answer__who">
          <span>{mine ? "you" : shortHex(answer.answerer, 8, 6)}</span>
          <a
            className="answer__source"
            href={answer.source_url}
            target="_blank"
            rel="noreferrer"
          >
            {answer.source_url}
          </a>
        </div>
      </div>
      <div className="answer__verdict">
        <Stamp status={answer.status} />
      </div>
      {answer.reason === "" ? null : <div className="answer__reason">{answer.reason}</div>}
      {actions === undefined ? null : <div className="answer__actions">{actions}</div>}
    </div>
  );
}
