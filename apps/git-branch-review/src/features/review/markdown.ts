import type { FileDiffMetadata } from "@pierre/diffs";
import { fileLabel, fileReviewKey, formatRangeLabel, type DiffSummary, type StoredLineComment } from "./types";

function toInlineMarkdown(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function buildMarkdownReview({
  pagePath,
  repoRoot,
  base,
  target,
  summary,
  files,
  lineComments,
}: {
  pagePath: string;
  repoRoot: string;
  base: string;
  target: string;
  summary: DiffSummary;
  files: FileDiffMetadata[];
  lineComments: StoredLineComment[];
}) {
  const lines = [
    `## Page Feedback: ${pagePath}`,
    "",
    `### Title: Branch review for ${target} vs ${base}`,
    `### Description: Inline review notes for \`${repoRoot}\` across ${summary.filesChanged} changed file${summary.filesChanged === 1 ? "" : "s"} (${summary.insertions} additions, ${summary.deletions} deletions).`,
    "",
    `- Repository: \`${repoRoot}\``,
    `- Generated: ${new Date().toLocaleString()}`,
    `- Base branch: \`${base}\``,
    `- Target branch: \`${target}\``,
    "",
    "## Inline Comments",
    "",
  ];

  if (lineComments.length === 0) {
    lines.push("- No inline comments.");
    return lines.join("\n");
  }

  for (const file of files) {
    const comments = lineComments
      .filter((entry) => entry.fileKey === fileReviewKey(file))
      .sort((left, right) => {
        if (left.startLine !== right.startLine) {
          return left.startLine - right.startLine;
        }

        if (left.endLine !== right.endLine) {
          return left.endLine - right.endLine;
        }

        if (left.side !== right.side) {
          return left.side.localeCompare(right.side);
        }

        return left.id.localeCompare(right.id);
      });

    if (comments.length === 0) {
      continue;
    }

    lines.push(`### \`${fileLabel(file)}\``, "");

    for (const entry of comments) {
      const marker = formatRangeLabel(entry);
      lines.push(`- Title: \`${fileLabel(file)}\` at \`${marker}\``);
      lines.push(`- Description: ${toInlineMarkdown(entry.body)}`);
    }

    lines.push("");
  }

  return lines.join("\n");
}
