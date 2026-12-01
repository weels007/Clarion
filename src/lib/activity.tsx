/** Session transactions: what this browser sent to the desk, and how it settled. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { ExecutionResult, TransactionStatus } from "genlayer-js/types";
import type { CalldataEncodable } from "genlayer-js/types";
import { explainError } from "./errors";
import { waitForDesk, writeDesk } from "./genlayer";

export type ActivityStatus = "pending" | "accepted" | "failed" | "error";

export interface ActivityEntry {
  id: string;
  hash: string | null;
  method: string;
  label: string;
  status: ActivityStatus;
  error: string | null;
  createdAt: number;
}

export interface RunOutcome {
  ok: boolean;
  hash: string | null;
  error: string | null;
}

export interface RunInput {
  /** One key per action, e.g. `answer:q-1`, so a double click cannot send twice. */
  key: string;
  method: string;
  label: string;
  account: string;
  args?: CalldataEncodable[];
  value?: bigint;
}

interface ActivityValue {
  entries: ActivityEntry[];
  isBusy: (key: string) => boolean;
  run: (input: RunInput) => Promise<RunOutcome>;
  clear: () => void;
}

const STORAGE_KEY = "clarion.activity.v1";
const MAX_ENTRIES = 40;

const ActivityContext = createContext<ActivityValue | null>(null);

function loadStored(): ActivityEntry[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const entries: ActivityEntry[] = [];
    for (const item of parsed) {
      if (item === null || typeof item !== "object") {
        continue;
      }
      const record = item as Record<string, unknown>;
      if (typeof record.id !== "string" || typeof record.method !== "string") {
        continue;
      }
      const status = record.status;
      if (
        status !== "pending" &&
        status !== "accepted" &&
        status !== "failed" &&
        status !== "error"
      ) {
        continue;
      }
      entries.push({
        id: record.id,
        hash: typeof record.hash === "string" ? record.hash : null,
        method: record.method,
        label: typeof record.label === "string" ? record.label : record.method,
        status,
        error: typeof record.error === "string" ? record.error : null,
        createdAt: typeof record.createdAt === "number" ? record.createdAt : Date.now(),
      });
    }
    return entries.slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

export function ActivityProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<ActivityEntry[]>(() => loadStored());
  const [busyKeys, setBusyKeys] = useState<string[]>([]);
  const keysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
    } catch {
      // A full or blocked session store must never break the desk.
    }
  }, [entries]);

  const update = useCallback((id: string, patch: Partial<ActivityEntry>) => {
    setEntries((previous) =>
      previous.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    );
  }, []);

  const run = useCallback(
    async (input: RunInput): Promise<RunOutcome> => {
      if (keysRef.current.has(input.key)) {
        return {
          ok: false,
          hash: null,
          error: "That action is already on its way. Wait for it to settle.",
        };
      }
      keysRef.current.add(input.key);
      setBusyKeys(Array.from(keysRef.current));

      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const entry: ActivityEntry = {
        id,
        hash: null,
        method: input.method,
        label: input.label,
        status: "pending",
        error: null,
        createdAt: Date.now(),
      };
      setEntries((previous) => [entry, ...previous].slice(0, MAX_ENTRIES));

      try {
        const hash = await writeDesk({
          account: input.account,
          functionName: input.method,
          args: input.args,
          value: input.value,
        });
        update(id, { hash });

        const receipt = await waitForDesk(hash);
        if (receipt.txExecutionResultName === ExecutionResult.FINISHED_WITH_ERROR) {
          const reason = "The desk reached consensus but the call itself failed.";
          update(id, { status: "failed", error: reason });
          return { ok: false, hash, error: reason };
        }
        if (receipt.statusName === TransactionStatus.UNDETERMINED) {
          const reason =
            "Validators could not agree on this call. Nothing was paid; try it again.";
          update(id, { status: "failed", error: reason });
          return { ok: false, hash, error: reason };
        }
        update(id, { status: "accepted" });
        return { ok: true, hash, error: null };
      } catch (caught) {
        const reason = explainError(caught);
        update(id, { status: "error", error: reason });
        return { ok: false, hash: null, error: reason };
      } finally {
        keysRef.current.delete(input.key);
        setBusyKeys(Array.from(keysRef.current));
      }
    },
    [update],
  );

  const clear = useCallback(() => setEntries([]), []);

  const isBusy = useCallback((key: string) => busyKeys.includes(key), [busyKeys]);

  const value = useMemo<ActivityValue>(
    () => ({ entries, isBusy, run, clear }),
    [entries, isBusy, run, clear],
  );

  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}

export function useActivity(): ActivityValue {
  const value = useContext(ActivityContext);
  if (value === null) {
    throw new Error("useActivity must be used inside ActivityProvider.");
  }
  return value;
}
