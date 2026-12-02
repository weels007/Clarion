/** The live desk feed. No mock data anywhere: a failed read is an error. */

import { useCallback, useEffect, useRef, useState } from "react";
import { explainError } from "../lib/errors";
import { IS_DEPLOYED, REFRESH_MS, readDesk } from "../lib/genlayer";
import {
  parseAnswer,
  parseCredit,
  parseLookup,
  parseQuestion,
  parseStats,
  asNumber,
} from "../lib/types";
import type { AnswerRecord, AnswerRef, DeskStats, QuestionRecord } from "../lib/types";

const NO_ADDRESS =
  "This build has no deployed desk address yet. Run the Studionet workflow, then rebuild.";

function emptyStats(): DeskStats {
  return { questions: 0, awarded: 0, expired: 0, total_paid: "0" };
}

function questionIds(total: number, limit: number): string[] {
  const first = Math.max(1, total - limit + 1);
  const ids: string[] = [];
  for (let number = first; number <= total; number += 1) {
    ids.push(`q-${number}`);
  }
  return ids;
}

/**
 * One refresh pass at a time, and only while the tab is visible. Two hooks on
 * one page (the desk, a question) each read a board, so a pass that overlaps
 * the previous one would double the burst the node rate-limits.
 */
function useRefreshLoop(refresh: () => Promise<void>): void {
  useEffect(() => {
    let busy = false;
    let stopped = false;
    const tick = async () => {
      if (stopped || busy || document.visibilityState === "hidden") {
        return;
      }
      busy = true;
      try {
        await refresh();
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), REFRESH_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);
}

export interface DeskFeed {
  stats: DeskStats;
  /** Newest first, at most the requested limit. */
  questions: QuestionRecord[];
  judge: string;
  loading: boolean;
  error: string | null;
  loadedAt: number;
  refresh: (fresh?: boolean) => Promise<void>;
}

export function useDeskFeed(limit = 24): DeskFeed {
  const [stats, setStats] = useState<DeskStats>(emptyStats);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [judge, setJudge] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const alive = useRef(true);

  const refresh = useCallback(async (fresh = false) => {
    if (!IS_DEPLOYED) {
      if (alive.current) {
        setError(NO_ADDRESS);
        setLoading(false);
      }
      return;
    }
    try {
      // `get_stats` already carries the question count, so counting again would
      // be one more request for nothing on every pass of every page.
      const [statsRaw, judgeRaw] = await Promise.all([
        readDesk("get_stats", [], fresh),
        readDesk("get_judge", [], fresh),
      ]);
      const stats = parseStats(statsRaw);
      const ids = questionIds(stats.questions, limit);
      const raw = await Promise.all(
        ids.map((id) => readDesk("get_question_json", [id], fresh)),
      );
      const records = raw
        .map((item) => parseQuestion(item))
        .filter((item): item is QuestionRecord => item !== null);
      records.reverse();
      if (!alive.current) {
        return;
      }
      setStats(stats);
      setQuestions(records);
      setJudge(typeof judgeRaw === "string" ? judgeRaw : "");
      setError(null);
      setLoadedAt(Date.now());
    } catch (caught) {
      if (alive.current) {
        setError(explainError(caught));
      }
    } finally {
      if (alive.current) {
        setLoading(false);
      }
    }
  }, [limit]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useRefreshLoop(refresh);

  return { stats, questions, judge, loading, error, loadedAt, refresh };
}

export interface QuestionFeed {
  question: QuestionRecord | null;
  answers: AnswerRecord[];
  missing: boolean;
  loading: boolean;
  error: string | null;
  refresh: (fresh?: boolean) => Promise<void>;
}

export function useQuestion(questionId: string | null): QuestionFeed {
  const [question, setQuestion] = useState<QuestionRecord | null>(null);
  const [answers, setAnswers] = useState<AnswerRecord[]>([]);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async (fresh = false) => {
    if (questionId === null || questionId === "") {
      if (alive.current) {
        setMissing(true);
        setLoading(false);
      }
      return;
    }
    if (!IS_DEPLOYED) {
      if (alive.current) {
        setError(NO_ADDRESS);
        setLoading(false);
      }
      return;
    }
    try {
      const raw = await readDesk("get_question_json", [questionId], fresh);
      const record = parseQuestion(raw);
      if (record === null) {
        if (alive.current) {
          setQuestion(null);
          setAnswers([]);
          setMissing(true);
          setError(null);
          setLoading(false);
        }
        return;
      }
      const indexes: number[] = [];
      for (let index = 0; index < record.answer_count; index += 1) {
        indexes.push(index);
      }
      const answerRaw = await Promise.all(
        indexes.map((index) => readDesk("get_answer_json", [questionId, index], fresh)),
      );
      const answerRecords = answerRaw
        .map((item) => parseAnswer(item))
        .filter((item): item is AnswerRecord => item !== null);
      if (!alive.current) {
        return;
      }
      setQuestion(record);
      setAnswers(answerRecords);
      setMissing(false);
      setError(null);
    } catch (caught) {
      if (alive.current) {
        setError(explainError(caught));
      }
    } finally {
      if (alive.current) {
        setLoading(false);
      }
    }
  }, [questionId]);

  useEffect(() => {
    alive.current = true;
    setLoading(true);
    return () => {
      alive.current = false;
    };
  }, [questionId]);

  useRefreshLoop(refresh);

  return { question, answers, missing, loading, error, refresh };
}

export interface FiledAnswer {
  ref: AnswerRef;
  answer: AnswerRecord | null;
  question: QuestionRecord | null;
}

export interface WalletDesk {
  refs: AnswerRef[];
  filed: FiledAnswer[];
  credit: string;
  answered: number;
  loading: boolean;
  error: string | null;
  /** The last read that succeeded, so a first paint cannot show a false zero. */
  loadedAt: number;
  refresh: (fresh?: boolean) => Promise<void>;
}

const MAX_FILED = 30;

export function useWalletDesk(account: string | null): WalletDesk {
  const [refs, setRefs] = useState<AnswerRef[]>([]);
  const [filed, setFiled] = useState<FiledAnswer[]>([]);
  const [credit, setCredit] = useState("0");
  const [answered, setAnswered] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const alive = useRef(true);

  const refresh = useCallback(async (fresh = false) => {
    if (account === null) {
      if (alive.current) {
        setRefs([]);
        setFiled([]);
        setCredit("0");
        setAnswered(0);
        setError(null);
        setLoading(false);
      }
      return;
    }
    if (!IS_DEPLOYED) {
      if (alive.current) {
        setError(NO_ADDRESS);
        setLoading(false);
      }
      return;
    }
    try {
      const [lookupRaw, creditRaw, answeredRaw] = await Promise.all([
        readDesk("get_answer_lookup", [account], fresh),
        readDesk("get_credit_of", [account], fresh),
        readDesk("get_answered_count", [account], fresh),
      ]);
      const found = parseLookup(lookupRaw);
      const newest = found.slice(-MAX_FILED).reverse();
      const resolved = await Promise.all(
        newest.map(async (ref) => {
          try {
            const [answerRaw, questionRaw] = await Promise.all([
              readDesk("get_answer_json", [ref.question_id, ref.index], fresh),
              readDesk("get_question_json", [ref.question_id], fresh),
            ]);
            return {
              ref,
              answer: parseAnswer(answerRaw),
              question: parseQuestion(questionRaw),
            };
          } catch {
            return { ref, answer: null, question: null };
          }
        }),
      );
      if (!alive.current) {
        return;
      }
      setRefs(found);
      setFiled(resolved);
      setCredit(parseCredit(creditRaw));
      setAnswered(asNumber(answeredRaw));
      setError(null);
      setLoadedAt(Date.now());
    } catch (caught) {
      if (alive.current) {
        setError(explainError(caught));
      }
    } finally {
      if (alive.current) {
        setLoading(false);
      }
    }
  }, [account]);

  useEffect(() => {
    alive.current = true;
    setLoading(true);
    setLoadedAt(0);
    return () => {
      alive.current = false;
    };
  }, [account]);

  useRefreshLoop(refresh);

  return { refs, filed, credit, answered, loading, error, loadedAt, refresh };
}
