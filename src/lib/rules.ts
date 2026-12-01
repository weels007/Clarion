/** The desk's own rules, mirrored for the forms. The contract is the authority. */

export const MIN_DEADLINE_SECONDS = 3_600; // 1 hour
export const MAX_DEADLINE_SECONDS = 30 * 86_400; // 30 days
export const CLOSE_GRACE_SECONDS = 7 * 86_400; // review stays open past the deadline

export const MAX_QUESTION_CHARS = 280;
export const MAX_RULE_CHARS = 700;
export const MAX_CLAIM_CHARS = 500;
export const MAX_URL_CHARS = 500;

export function looksLikeSourceUrl(value: string): boolean {
  const text = value.trim().toLowerCase();
  if (!text.startsWith("http://") && !text.startsWith("https://")) {
    return false;
  }
  const rest = text.split("://")[1] ?? "";
  const authority = rest.split("/")[0].split("?")[0].split("#")[0];
  const host = authority.includes("@")
    ? authority.slice(authority.lastIndexOf("@") + 1)
    : authority;
  const bare = host.split(":")[0];
  if (bare === "" || bare.startsWith("[")) {
    return false;
  }
  if (bare === "localhost" || bare.startsWith("127.") || bare.endsWith(".local")) {
    return false;
  }
  return bare.includes(".");
}
