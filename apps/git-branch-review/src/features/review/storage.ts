import type { RecentComparison, StoredLineComment } from "./types";

export const RECENT_COMPARISONS_KEY = "git-branch-review-recent-comparisons";
export const DEFAULT_REPO_PATH = "/Users/himanshu/Desktop/adquick/adquick";

export function reviewStorageKey(repoRoot: string, base: string, target: string) {
  return `git-branch-review:${repoRoot}:${base}...${target}`;
}

export function commentStorageKey(repoRoot: string, base: string, target: string) {
  return `git-branch-review-comments:${repoRoot}:${base}...${target}`;
}

export function sanitizeFileSegment(value: string) {
  return value.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "review";
}

export function createCommentId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function safelyParseReviewedFiles(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

export function safelyParseLineComments(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is StoredLineComment =>
            typeof entry?.id === "string" &&
            typeof entry?.fileKey === "string" &&
            typeof entry?.fileLabel === "string" &&
            (entry?.side === "additions" || entry?.side === "deletions") &&
            typeof entry?.startLine === "number" &&
            typeof entry?.endLine === "number" &&
            typeof entry?.body === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export function loadRecentComparisons() {
  const saved = window.localStorage.getItem(RECENT_COMPARISONS_KEY);
  if (!saved) {
    return [];
  }

  try {
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is RecentComparison =>
            typeof entry?.repoRoot === "string" &&
            typeof entry?.base === "string" &&
            typeof entry?.target === "string" &&
            typeof entry?.timestamp === "number" &&
            (typeof entry?.includeStash === "boolean" || typeof entry?.includeStash === "undefined") &&
            (typeof entry?.includeLocalChanges === "boolean" || typeof entry?.includeLocalChanges === "undefined"),
        )
      : [];
  } catch {
    return [];
  }
}

export function pushRecentComparison(
  current: RecentComparison[],
  nextEntry: RecentComparison,
) {
  return [
    nextEntry,
    ...current.filter(
      (entry) =>
        !(
          entry.repoRoot === nextEntry.repoRoot &&
          entry.base === nextEntry.base &&
          entry.target === nextEntry.target &&
          Boolean(entry.includeStash) === Boolean(nextEntry.includeStash) &&
          Boolean(entry.includeLocalChanges) === Boolean(nextEntry.includeLocalChanges)
        ),
    ),
  ].slice(0, 8);
}
