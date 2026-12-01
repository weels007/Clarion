import { useState } from "react";
import { Notice, SectionHead } from "../components/Stamp";
import { useNow } from "../hooks/useNow";
import { useActivity } from "../lib/activity";
import {
  formatGen,
  fromLocalInputValue,
  genToWei,
  toLocalInputValue,
} from "../lib/format";
import { IS_DEPLOYED, readDesk } from "../lib/genlayer";
import { href, navigate } from "../lib/router";
import {
  MAX_DEADLINE_SECONDS,
  MAX_QUESTION_CHARS,
  MAX_RULE_CHARS,
  MIN_DEADLINE_SECONDS,
} from "../lib/rules";
import { useSession } from "../lib/session";
import { asNumber } from "../lib/types";

const DEFAULT_DAYS = 3;

export function AskPage() {
  const session = useSession();
  const activity = useActivity();
  const now = useNow(1_000);

  const [question, setQuestion] = useState("");
  const [rule, setRule] = useState("");
  const [reward, setReward] = useState("1");
  const [deadline, setDeadline] = useState(() =>
    toLocalInputValue(Math.floor(Date.now() / 1000) + DEFAULT_DAYS * 86_400),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const busy = activity.isBusy("ask");
  const wei = genToWei(reward);
  const deadlineSeconds = fromLocalInputValue(deadline);
  const nowSeconds = Math.floor(now / 1000);

  async function submit() {
    if (session.account === null) {
      setProblem("Connect a wallet first: the reward is locked from this wallet.");
      return;
    }
    const questionText = question.trim();
    const ruleText = rule.trim();

    if (questionText === "") {
      setProblem("Write the question you want pinned down.");
      return;
    }
    if (questionText.length > MAX_QUESTION_CHARS) {
      setProblem(`Questions are limited to ${MAX_QUESTION_CHARS} characters.`);
      return;
    }
    if (ruleText === "") {
      setProblem("Write the rule: what the cited page must contain for an answer to count.");
      return;
    }
    if (ruleText.length > MAX_RULE_CHARS) {
      setProblem(`Rules are limited to ${MAX_RULE_CHARS} characters.`);
      return;
    }
    if (wei === null) {
      setProblem("The reward must be a GEN amount above zero.");
      return;
    }
    if (deadlineSeconds === null) {
      setProblem("Choose a deadline.");
      return;
    }
    if (deadlineSeconds < nowSeconds + MIN_DEADLINE_SECONDS) {
      setProblem("A deadline is at least one hour ahead.");
      return;
    }
    if (deadlineSeconds > nowSeconds + MAX_DEADLINE_SECONDS) {
      setProblem("A deadline is at most thirty days ahead.");
      return;
    }

    setProblem(null);
    setDone(null);
    const result = await activity.run({
      key: "ask",
      account: session.account,
      method: "ask_question",
      label: "Ask a new question",
      args: [questionText, ruleText, deadlineSeconds],
      value: wei,
    });

    if (!result.ok) {
      setProblem(result.error ?? "The question was not accepted.");
      return;
    }

    setQuestion("");
    setRule("");
    setDone("The question is on the desk, and the reward is locked behind it.");

    try {
      const count = asNumber(await readDesk("get_question_count"));
      if (count > 0) {
        navigate(`/q/q-${count}`);
      }
    } catch {
      navigate("/board");
    }
  }

  return (
    <section className="section">
      <SectionHead number="§ 01" title="Ask a question" note="Lock a reward behind a rule" />

      {!IS_DEPLOYED ? (
        <Notice kind="error">
          This build has no deployed desk address yet. Run the Studionet workflow first.
        </Notice>
      ) : null}

      {session.account === null ? (
        <Notice>
          No wallet is connected. The reward leaves this wallet when the question is asked,
          and returns to it if nobody proves the fact.
        </Notice>
      ) : (
        <Notice>
          You are asking as <span className="mono">{session.account}</span>. The reward is
          locked in the desk, not sent to a person.
        </Notice>
      )}

      {done === null ? null : <Notice>{done}</Notice>}

      <form
        className="form"
        style={{ marginTop: "1.2rem" }}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="field">
          <label className="field__label" htmlFor="question">
            The question
          </label>
          <textarea
            id="question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="What does Cloudline's pricing page say today about the Team plan?"
          />
          <div className={question.length > MAX_QUESTION_CHARS ? "counter counter--over" : "counter"}>
            {question.length} / {MAX_QUESTION_CHARS}
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="rule">
            The rule — what makes an answer valid
          </label>
          <textarea
            id="rule"
            value={rule}
            onChange={(event) => setRule(event.target.value)}
            placeholder="The page must state the monthly price of the Team plan in US dollars, on the page itself."
          />
          <span className="field__hint">
            The rule is read by a model, so write it as an instruction a careful stranger
            would follow: what must appear, and what would fail it.
          </span>
          <div className={rule.length > MAX_RULE_CHARS ? "counter counter--over" : "counter"}>
            {rule.length} / {MAX_RULE_CHARS}
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="reward">
            The reward, in GEN
          </label>
          <input
            id="reward"
            type="text"
            inputMode="decimal"
            value={reward}
            onChange={(event) => setReward(event.target.value)}
            spellCheck={false}
          />
          <span className="field__hint">
            {wei === null
              ? "A positive amount, up to 18 decimal places."
              : `${formatGen(wei)} GEN will be locked for the first answer the page proves.`}
          </span>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="deadline">
            The deadline
          </label>
          <input
            id="deadline"
            type="datetime-local"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
          <span className="field__hint">
            At least one hour, at most thirty days ahead. Reviews stay open for seven days
            after it, then the asker can take the reward back.
          </span>
        </div>

        {problem === null ? null : <p className="field__error">{problem}</p>}

        <div className="actions">
          <button type="submit" className="button" disabled={busy || session.account === null}>
            {busy ? "Locking the reward…" : "Ask, and lock the reward"}
          </button>
          <a className="button button--quiet" href={href("board")}>
            Back to the board
          </a>
        </div>
      </form>
    </section>
  );
}
