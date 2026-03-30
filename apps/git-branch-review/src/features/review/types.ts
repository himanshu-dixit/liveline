import type { FileDiffMetadata } from "@pierre/diffs";

export type RepoContext = {
  cwd: string;
  repoRoot: string;
  currentBranch: string;
  branches: string[];
};

export type DiffSummary = {
  filesChanged: number;
  insertions: number;
  deletions: number;
};

export type RecentComparison = {
  repoRoot: string;
  base: string;
  target: string;
  timestamp: number;
  includeStash?: boolean;
  includeLocalChanges?: boolean;
};

export type DiffResult = {
  base: string;
  target: string;
  diff: string;
  comment: string;
  summary: DiffSummary;
};

export type StoredLineComment = {
  id: string;
  fileKey: string;
  fileLabel: string;
  side: "additions" | "deletions";
  startLine: number;
  endLine: number;
  body: string;
};

export type GroupedLineComments = {
  fileKey: string;
  fileLabel: string;
  comments: StoredLineComment[];
};

export type AppPage = "setup" | "review";

export function fileReviewKey(file: FileDiffMetadata) {
  return file.prevName ? `${file.prevName} -> ${file.name}` : file.name;
}

export function fileLabel(file: FileDiffMetadata) {
  return file.prevName ? `${file.prevName} → ${file.name}` : file.name;
}

export function getFileChangeStats(file: FileDiffMetadata) {
  let additions = 0;
  let deletions = 0;

  for (const hunk of file.hunks) {
    additions += hunk.additionLines;
    deletions += hunk.deletionLines;
  }

  return { additions, deletions };
}

export function formatRangeLabel(
  comment: Pick<StoredLineComment, "side" | "startLine" | "endLine">,
) {
  const prefix = comment.side === "additions" ? "+" : "-";
  if (comment.startLine === comment.endLine) {
    return `${prefix}${comment.startLine}`;
  }

  return `${prefix}${comment.startLine}-${prefix}${comment.endLine}`;
}
