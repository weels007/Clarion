/** Shapes the contract returns, plus the parsers that trust nothing. */

export type QuestionStatus = "OPEN" | "AWARDED" | "CANCELLED" | "EXPIRED";

export type AnswerStatus =
  | "SUBMITTED"
  | "VERIFIED"
  | "REJECTED"
  | "UNVERIFIABLE"
  | "JUDGED";

export interface QuestionRecord {
  id: string;
  question: string;
  rule: string;
  deadline: number;
  status: string;
  /** Decimal wei, as text, so nothing is lost to a float. */
  reward: string;
  asker: string;
  answer_count: number;
  winner_index: number;
  note: string;
  closed_ts: number;
}

export interface AnswerRecord {
  index: number;
  question_id: string;
  answerer: string;
  claim: string;
  source_url: string;
  submitted_ts: number;
  status: string;
  reason: string;
}

export interface DeskStats {
  questions: number;
  awarded: number;
  expired: number;
  total_paid: string;
}

export interface AnswerRef {
  question_id: string;
  index: number;
}

const EMPTY_STATS: DeskStats = {
  questions: 0,
  awarded: 0,
  expired: 0,
  total_paid: "0",
};

export function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "bigint") {
    const converted = Number(value);
    return Number.isFinite(converted) ? converted : fallback;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const converted = Number(value);
    if (Number.isFinite(converted)) {
      return converted;
    }
  }
  return fallback;
}

export function asText(value: unknown, fallback = ""): string {
  if (typeof value === "string") {
    return value;
  }
  if (value === null || value === undefined) {
    return fallback;
  }
  return String(value);
}

/** The contract answers with JSON text, or with the literal `null`. */
function asJson(value: unknown): unknown {
  if (typeof value !== "string") {
    return value ?? null;
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "null") {
    return null;
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

export function parseQuestion(value: unknown): QuestionRecord | null {
  const raw = asJson(value);
  if (raw === null || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const id = asText(record.id);
  if (id === "") {
    return null;
  }
  return {
    id,
    question: asText(record.question),
    rule: asText(record.rule),
    deadline: asNumber(record.deadline),
    status: asText(record.status, "OPEN"),
    reward: asText(record.reward, "0"),
    asker: asText(record.asker),
    answer_count: asNumber(record.answer_count),
    winner_index: asNumber(record.winner_index, -1),
    note: asText(record.note),
    closed_ts: asNumber(record.closed_ts),
  };
}

export function parseAnswer(value: unknown): AnswerRecord | null {
  const raw = asJson(value);
  if (raw === null || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  return {
    index: asNumber(record.index, -1),
    question_id: asText(record.question_id),
    answerer: asText(record.answerer),
    claim: asText(record.claim),
    source_url: asText(record.source_url),
    submitted_ts: asNumber(record.submitted_ts),
    status: asText(record.status),
    reason: asText(record.reason),
  };
}

export function parseStats(value: unknown): DeskStats {
  const raw = asJson(value);
  if (raw === null || typeof raw !== "object") {
    return EMPTY_STATS;
  }
  const record = raw as Record<string, unknown>;
  return {
    questions: asNumber(record.questions),
    awarded: asNumber(record.awarded),
    expired: asNumber(record.expired),
    total_paid: asText(record.total_paid, "0"),
  };
}

export function parseLookup(value: unknown): AnswerRef[] {
  const raw = asJson(value);
  if (!Array.isArray(raw)) {
    return [];
  }
  const refs: AnswerRef[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== "object") {
      continue;
    }
    const record = item as Record<string, unknown>;
    const questionId = asText(record.question_id);
    if (questionId === "") {
      continue;
    }
    refs.push({ question_id: questionId, index: asNumber(record.index) });
  }
  return refs;
}

export function parseCredit(value: unknown): string {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "number") {
    return Math.trunc(value).toString();
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return value.trim();
  }
  return "0";
}
