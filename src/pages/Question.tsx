import { useState } from "react";
import type { CalldataEncodable } from "genlayer-js/types";
import { AnswerRow } from "../components/Entries";
import { ConfirmButton } from "../components/ConfirmButton";
import { Notice, Pair, SectionHead, Stamp } from "../components/Stamp";
import { useDeskFeed, useQuestion } from "../hooks/useDesk";
import { useNow } from "../hooks/useNow";
import { useActivity } from "../lib/activity";
import { countdown, formatGen, formatTimestamp, isSameAddress, shortHex } from "../lib/format";
import { href } from "../lib/router";
import {
  CLOSE_GRACE_SECONDS,
  MAX_CLAIM_CHARS,
  MAX_URL_CHARS,
  looksLikeSourceUrl,
} from "../lib/rules";
import { useSession } from "../lib/session";
import type { QuestionRecord } from "../lib/types";

const BLANK: QuestionRecord = {
  id: "",
  question: "",
  rule: "",
  deadline: 0,
  status: "OPEN",
  reward: "0",
  asker: "",
  answer_count: 0,
  winner_index: -1,
  note: "",
  closed_ts: 0,
};

export function QuestionPage({ questionId }: { questionId: string }) {
  const session = useSession();
  const activity = useActivity();
  const feed = useQuestion(questionId);
  const desk = useDeskFeed(1);
  const now = useNow(1_000);

  const [outcome, setOutcome] = useState<{ ok: boolean; text: string } | null>(null);
  const [claim, setClaim] = useState("");
  const [url, setUrl] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  // A plain, non-null binding: the guard below decides what renders, never what
  // the types are, so the handlers keep working after it.
  const question = feed.question ?? BLANK;
  const nowSeconds = Math.floor(now / 1000);

  async function runAction(input: {
    key: string;
    method: string;
    label: string;
    args: CalldataEncodable[];
    value?: bigint;
  }) {
    if (session.account === null) {
      setOutcome({ ok: false, text: "Connect a wallet first." });
      return;
    }
    setOutcome(null);
    const result = await activity.run({ ...input, account: session.account });
    if (result.ok) {
      setOutcome({ ok: true, text: "The desk accepted it. The entry is on Activity." });
      await feed.refresh();
      await desk.refresh();
    } else {
      setOutcome({ ok: false, text: result.error ?? "The call did not settle." });
    }
  }

  if (feed.loading) {
    return (
      <section className="section">
        <p className="loading">Reading {questionId}…</p>
      </section>
    );
  }

  if (feed.missing || feed.question === null) {
    return (
      <section className="section">
        <SectionHead number="§ 00" title="No such question" note={questionId} />
        <div className="empty">
          <strong>Nothing on the desk under this id</strong>
          {feed.error === null
            ? "The question may never have been asked, or the id was mistyped."
            : feed.error}
        </div>
        <div className="actions" style={{ paddingTop: "1.2rem" }}>
          <a className="button button--quiet" href={href("board")}>
            Back to the board
          </a>
        </div>
      </section>
    );
  }

  const isOpen = question.status === "OPEN";
  const beforeDeadline = nowSeconds <= question.deadline;
  const inReviewWindow = isOpen && nowSeconds <= question.deadline + CLOSE_GRACE_SECONDS;
  // A definite string keeps every check below readable inside callbacks.
  const wallet = session.account ?? "";
  const isAsker = isSameAddress(wallet, question.asker);
  const isJudge = isSameAddress(wallet, desk.judge);
  const alreadyAnswered = feed.answers.some((answer) =>
    isSameAddress(wallet, answer.answerer),
  );
  const canAnswer =
    isOpen && beforeDeadline && !isAsker && !alreadyAnswered && session.account !== null;
  const canCancel = isOpen && beforeDeadline && isAsker && question.answer_count === 0;
  // Closing waits for the review grace while an answer is still pending, exactly
  // as the contract does: a timely answer keeps its whole chance to be judged.
  const pendingAnswers = feed.answers.filter(
    (answer) => answer.status === "SUBMITTED" || answer.status === "UNVERIFIABLE",
  );
  const closeWaits = inReviewWindow && pendingAnswers.length > 0;
  const canClose = isOpen && !beforeDeadline && !closeWaits;
  const left = countdown(question.deadline, now);
  const winner =
    question.winner_index >= 0
      ? feed.answers.find((answer) => answer.index === question.winner_index)
      : undefined;

  return (
    <>
      <section className="section">
        <SectionHead
          number="§ 01"
          title="The question"
          note={inReviewWindow ? `Review window: ${left.text}` : "Closed"}
        />

        {feed.error === null ? null : (
          <Notice kind="error">
            <strong>This question could not be refreshed.</strong> {feed.error}
          </Notice>
        )}

        {closeWaits ? (
          <Notice>
            <strong>The reward stays locked.</strong> An answer filed before the deadline still
            has its review window — or is still waiting for the judge — so the desk will not
            refund the asker until that chance has passed.
          </Notice>
        ) : null}

        <article className="sheet">
          <div className="sheet__head">
            <div>
              <span className="sheet__id">{question.id}</span>
              <h2 className="sheet__title">{question.question}</h2>
            </div>
            <Stamp status={question.status} />
          </div>

          <div className="rule-box">
            <span className="rule-box__label">The asker's rule</span>
            {question.rule}
          </div>

          <div className="pair">
            <Pair label="Reward" value={`${formatGen(question.reward)} GEN`} />
            <Pair
              label={isOpen ? "Deadline in" : "Deadline was"}
              value={
                isOpen
                  ? `${left.text} · ${formatTimestamp(question.deadline)}`
                  : formatTimestamp(question.deadline)
              }
            />
            <Pair label="Asker" value={shortHex(question.asker, 8, 6)} />
            <Pair label="Answers" value={String(question.answer_count)} />
            {winner === undefined ? null : (
              <Pair
                label="Winner"
                value={`#${winner.index + 1} · ${shortHex(winner.answerer, 8, 6)}`}
              />
            )}
            {question.closed_ts === 0 ? null : (
              <Pair label="Closed" value={formatTimestamp(question.closed_ts)} />
            )}
          </div>

          {question.note === "" ? null : (
            <p className="answer__reason" style={{ marginTop: "1.1rem" }}>
              Desk note: {question.note}
            </p>
          )}
        </article>

        {outcome === null ? null : (
          <div style={{ paddingTop: "1rem" }}>
            <Notice kind={outcome.ok ? "quiet" : "error"}>{outcome.text}</Notice>
          </div>
        )}

        <div className="actions" style={{ paddingTop: "1.2rem" }}>
          {canCancel ? (
            <ConfirmButton
              label="Cancel this question"
              confirmLabel="Yes — take the reward back"
              busy={activity.isBusy(`cancel:${question.id}`)}
              onConfirm={() => {
                void runAction({
                  key: `cancel:${question.id}`,
                  method: "cancel_question",
                  label: `Cancel ${question.id}`,
                  args: [question.id],
                });
              }}
            />
          ) : null}

          {canClose ? (
            <button
              type="button"
              className="button button--quiet"
              disabled={activity.isBusy(`close:${question.id}`)}
              onClick={() => {
                void runAction({
                  key: `close:${question.id}`,
                  method: "close_question",
                  label: `Close ${question.id}`,
                  args: [question.id],
                });
              }}
            >
              {activity.isBusy(`close:${question.id}`)
                ? "Sending…"
                : "Close it and refund the asker"}
            </button>
          ) : null}

          <button
            type="button"
            className="button button--quiet"
            onClick={() => {
              void feed.refresh(true);
            }}
          >
            Refresh
          </button>
        </div>
      </section>

      <section className="section">
        <SectionHead number="§ 02" title="Answers" note={`${feed.answers.length} filed`} />

        {feed.answers.length === 0 ? (
          <div className="empty">
            <strong>No answer yet</strong>
            The reward is still locked. The first valid answer takes it.
          </div>
        ) : (
          <div className="answers">
            {feed.answers.map((answer) => {
              const reviewKey = `review:${question.id}:${answer.index}`;
              const canReview =
                answer.status === "SUBMITTED" && inReviewWindow && session.account !== null;
              const canJudge = answer.status === "UNVERIFIABLE" && isOpen && isJudge;
              return (
                <AnswerRow
                  key={answer.index}
                  answer={answer}
                  viewer={session.account}
                  actions={
                    canReview || canJudge ? (
                      <>
                        {canReview ? (
                          <button
                            type="button"
                            className="button button--quiet"
                            disabled={activity.isBusy(reviewKey)}
                            onClick={() => {
                              void runAction({
                                key: reviewKey,
                                method: "review_answer",
                                label: `Review ${question.id} answer #${answer.index + 1}`,
                                args: [question.id, answer.index],
                              });
                            }}
                          >
                            {activity.isBusy(reviewKey)
                              ? "Reviewing…"
                              : "Review against the page"}
                          </button>
                        ) : null}
                        {canJudge ? (
                          <>
                            <ConfirmButton
                              label="Judge: pay it"
                              confirmLabel="Pay this answer for good"
                              danger
                              busy={activity.isBusy(`judge:${question.id}:${answer.index}`)}
                              onConfirm={() => {
                                void runAction({
                                  key: `judge:${question.id}:${answer.index}`,
                                  method: "judge_answer",
                                  label: `Judge ${question.id} answer #${answer.index + 1}`,
                                  args: [
                                    question.id,
                                    answer.index,
                                    true,
                                    "settled by the desk judge",
                                  ],
                                });
                              }}
                            />
                            <button
                              type="button"
                              className="button button--quiet"
                              disabled={activity.isBusy(
                                `judge-no:${question.id}:${answer.index}`,
                              )}
                              onClick={() => {
                                void runAction({
                                  key: `judge-no:${question.id}:${answer.index}`,
                                  method: "judge_answer",
                                  label: `Reject ${question.id} answer #${answer.index + 1}`,
                                  args: [
                                    question.id,
                                    answer.index,
                                    false,
                                    "rejected by the desk judge",
                                  ],
                                });
                              }}
                            >
                              Judge: reject it
                            </button>
                          </>
                        ) : null}
                      </>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead number="§ 03" title="Answer this question" note="One URL, one claim" />

        {session.account === null ? (
          <Notice>
            Connect a wallet to answer. Answers are judged one at a time, so the first valid
            one wins the reward.
          </Notice>
        ) : null}

        {session.account !== null && isAsker ? (
          <Notice>The asker cannot answer their own question.</Notice>
        ) : null}

        {session.account !== null && !isAsker && alreadyAnswered ? (
          <Notice>This wallet has already answered. One answer per wallet per question.</Notice>
        ) : null}

        {session.account !== null && !isAsker && !alreadyAnswered && !beforeDeadline ? (
          <Notice>The deadline has passed. Nothing can be filed here now.</Notice>
        ) : null}

        {canAnswer ? (
          <form
            className="form"
            style={{ paddingTop: "1rem" }}
            onSubmit={(event) => {
              event.preventDefault();
              const trimmedClaim = claim.trim();
              const trimmedUrl = url.trim();
              if (trimmedClaim === "") {
                setFormError("Write the fact you are asserting.");
                return;
              }
              if (trimmedClaim.length > MAX_CLAIM_CHARS) {
                setFormError(`Keep the claim under ${MAX_CLAIM_CHARS} characters.`);
                return;
              }
              if (!looksLikeSourceUrl(trimmedUrl)) {
                setFormError("Cite one public http(s) page that states the claim.");
                return;
              }
              if (trimmedUrl.length > MAX_URL_CHARS) {
                setFormError(`Keep the URL under ${MAX_URL_CHARS} characters.`);
                return;
              }
              setFormError(null);
              void runAction({
                key: `answer:${question.id}`,
                method: "answer_question",
                label: `Answer ${question.id}`,
                args: [question.id, trimmedClaim, trimmedUrl],
              }).then(() => {
                setClaim("");
                setUrl("");
              });
            }}
          >
            <div className="field">
              <label className="field__label" htmlFor="claim">
                The claim
              </label>
              <textarea
                id="claim"
                value={claim}
                onChange={(event) => setClaim(event.target.value)}
                placeholder="One sentence the cited page states."
                maxLength={MAX_CLAIM_CHARS + 40}
              />
              <div
                className={claim.length > MAX_CLAIM_CHARS ? "counter counter--over" : "counter"}
              >
                {claim.length} / {MAX_CLAIM_CHARS}
              </div>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="source">
                The page that proves it
              </label>
              <input
                id="source"
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://"
                spellCheck={false}
              />
              <span className="field__hint">
                One public URL. The contract fetches it itself, so a page behind a login will
                not prove anything.
              </span>
            </div>

            {formError === null ? null : <p className="field__error">{formError}</p>}

            <div className="actions">
              <button
                type="submit"
                className="button"
                disabled={activity.isBusy(`answer:${question.id}`)}
              >
                {activity.isBusy(`answer:${question.id}`) ? "Filing…" : "File the answer"}
              </button>
              <span className="byline">
                Review is a separate, permissionless step — anyone can run it.
              </span>
            </div>
          </form>
        ) : null}
      </section>
    </>
  );
}
