/** Formatting for a printed desk: sums, addresses, clocks. */

import { formatEther, parseEther } from "viem";

export const WEI_PER_GEN = 10n ** 18n;

/** Wei, as text, into a short GEN figure. */
export function formatGen(wei: string | bigint): string {
  let value: bigint;
  try {
    value = typeof wei === "bigint" ? wei : BigInt(wei === "" ? "0" : wei);
  } catch {
    return "0";
  }
  if (value === 0n) {
    return "0";
  }
  const text = formatEther(value);
  const [whole, fraction = ""] = text.split(".");
  const trimmed = fraction.replace(/0+$/, "");
  return trimmed === "" ? whole : `${whole}.${trimmed}`;
}

/** A typed GEN amount into wei, or null when it is not a usable number. */
export function genToWei(text: string): bigint | null {
  const cleaned = text.trim();
  if (cleaned === "" || !/^\d*(\.\d{0,18})?$/.test(cleaned)) {
    return null;
  }
  try {
    const value = parseEther(cleaned as `${number}`);
    return value > 0n ? value : null;
  } catch {
    return null;
  }
}

export function shortHex(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 3) {
    return value;
  }
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function isSameAddress(left: string, right: string): boolean {
  if (left === "" || right === "") {
    return false;
  }
  return left.toLowerCase() === right.toLowerCase();
}

export interface Countdown {
  text: string;
  past: boolean;
  soon: boolean;
}

/** Time until a unix-second deadline, in the desk's own notation. */
export function countdown(deadlineSeconds: number, now: number = Date.now()): Countdown {
  if (!Number.isFinite(deadlineSeconds) || deadlineSeconds <= 0) {
    return { text: "—", past: false, soon: false };
  }
  const delta = deadlineSeconds * 1000 - now;
  const past = delta <= 0;
  const total = Math.abs(delta);
  const days = Math.floor(total / 86_400_000);
  const hours = Math.floor((total % 86_400_000) / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);

  let text: string;
  if (days > 0) {
    text = `${days}d ${String(hours).padStart(2, "0")}h`;
  } else if (hours > 0) {
    text = `${hours}h ${String(minutes).padStart(2, "0")}m`;
  } else if (minutes > 0) {
    text = `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  } else {
    text = `${seconds}s`;
  }

  return { text: past ? `closed ${text} ago` : text, past, soon: !past && delta < 3_600_000 };
}

export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "—";
  }
  const date = new Date(seconds * 1000);
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatClock(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
    return "—";
  }
  return new Date(milliseconds).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** `YYYY-MM-DDTHH:mm` in local time, for a datetime-local input. */
export function toLocalInputValue(seconds: number): string {
  const date = new Date(seconds * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** A datetime-local value into unix seconds, or null when it is not a date. */
export function fromLocalInputValue(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }
  const parsed = new Date(value);
  const time = parsed.getTime();
  if (!Number.isFinite(time)) {
    return null;
  }
  return Math.floor(time / 1000);
}
