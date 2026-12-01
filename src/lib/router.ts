/** Hash routing: every deep link has to work on static hosting. */

import { useEffect, useState } from "react";

export type Route =
  | { name: "landing" }
  | { name: "board" }
  | { name: "question"; id: string }
  | { name: "ask" }
  | { name: "desk" }
  | { name: "activity" };

export const ROUTE_PATHS: Record<Exclude<Route["name"], "question">, string> = {
  landing: "",
  board: "board",
  ask: "ask",
  desk: "desk",
  activity: "activity",
};

export function parseRoute(hash: string): Route {
  const clean = hash.replace(/^#/, "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (clean === "") {
    return { name: "landing" };
  }
  const [head, tail] = clean.split("/");
  switch (head) {
    case "board":
      return { name: "board" };
    case "ask":
      return { name: "ask" };
    case "desk":
      return { name: "desk" };
    case "activity":
      return { name: "activity" };
    case "q":
      return tail === undefined || tail === ""
        ? { name: "board" }
        : { name: "question", id: decodeURIComponent(tail) };
    default:
      return { name: "landing" };
  }
}

export function href(path: string): string {
  return `#/${path}`;
}

export function questionHref(id: string): string {
  return `#/q/${encodeURIComponent(id)}`;
}

export function useRoute(): Route {
  const [hash, setHash] = useState<string>(() =>
    typeof window === "undefined" ? "" : window.location.hash,
  );

  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  return parseRoute(hash);
}

export function navigate(path: string): void {
  window.location.hash = path;
}
