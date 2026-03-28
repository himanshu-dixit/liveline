import {
  FormEvent,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ArrowLeftIcon } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  parsePatchFiles,
  trimPatchContext,
  type FileDiffMetadata,
} from "@pierre/diffs";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { AppSidebar, type ReviewSidebarFile } from "./components/app-sidebar";
import { SelectedFileDiff } from "./components/selected-file-diff";
import "./App.css";

type RepoContext = {
  cwd: string;
  repoRoot: string;
  currentBranch: string;
  branches: string[];
};

type DiffSummary = {
  filesChanged: number;
  insertions: number;
  deletions: number;
};

type RecentComparison = {
  repoRoot: string;
  base: string;
  target: string;
  timestamp: number;
};

type DiffResult = {
  base: string;
  target: string;
  diff: string;
  comment: string;
  summary: DiffSummary;
};

type StoredLineComment = {
  id: string;
  fileKey: string;
  fileLabel: string;
  side: "additions" | "deletions";
  startLine: number;
  endLine: number;
  body: string;
};

const RECENT_COMPARISONS_KEY = "git-branch-review-recent-comparisons";
const DEFAULT_REPO_PATH = "/Users/himanshu/Desktop/adquick/adquick";

function reviewStorageKey(repoRoot: string, base: string, target: string) {
  return `git-branch-review:${repoRoot}:${base}...${target}`;
}

function fileReviewKey(file: FileDiffMetadata) {
  return file.prevName ? `${file.prevName} -> ${file.name}` : file.name;
}

function fileLabel(file: FileDiffMetadata) {
  return file.prevName ? `${file.prevName} → ${file.name}` : file.name;
}

function sanitizeFileSegment(value: string) {
  return value.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "review";
}

function commentStorageKey(repoRoot: string, base: string, target: string) {
  return `git-branch-review-comments:${repoRoot}:${base}...${target}`;
}

type AppPage = "setup" | "review";

function App() {
  const [page, setPage] = useState<AppPage>(() =>
    window.location.hash === "#/review" ? "review" : "setup",
  );
  const [repo, setRepo] = useState<RepoContext | null>(null);
  const [repoPathInput, setRepoPathInput] = useState(DEFAULT_REPO_PATH);
  const [selectedRepoPath, setSelectedRepoPath] = useState(DEFAULT_REPO_PATH);
  const [baseBranch, setBaseBranch] = useState("");
  const [targetBranch, setTargetBranch] = useState("");
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [parsedFiles, setParsedFiles] = useState<FileDiffMetadata[]>([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [reviewedFiles, setReviewedFiles] = useState<string[]>([]);
  const [lineComments, setLineComments] = useState<StoredLineComment[]>([]);
  const [reviewStateReady, setReviewStateReady] = useState(false);
  const [commentStateReady, setCommentStateReady] = useState(false);
  const [isLoadingRepo, setIsLoadingRepo] = useState(true);
  const [isComparing, setIsComparing] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [error, setError] = useState("");
  const [renderError, setRenderError] = useState("");
  const [recentComparisons, setRecentComparisons] = useState<RecentComparison[]>([]);

  useEffect(() => {
    setRecentComparisons(loadRecentComparisons());
  }, []);

  useEffect(() => {
    function syncPageFromHash() {
      setPage(window.location.hash === "#/review" ? "review" : "setup");
    }

    window.addEventListener("hashchange", syncPageFromHash);
    syncPageFromHash();

    return () => {
      window.removeEventListener("hashchange", syncPageFromHash);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadRepoContext() {
      const requestedRepoPath = selectedRepoPath || DEFAULT_REPO_PATH;

      try {
        const context = await invoke<RepoContext>("get_repo_context", { repoPath: requestedRepoPath });

        if (!isMounted) {
          return;
        }

        const current = context.currentBranch || context.branches[0] || "";
        const fallbackBase =
          context.branches.find((branch) => branch !== current) || current;

        setRepo(context);
        setRepoPathInput(context.repoRoot);
        setSelectedRepoPath(context.repoRoot);
        setTargetBranch(current);
        setBaseBranch(fallbackBase);
      } catch (loadError) {
        if (requestedRepoPath === DEFAULT_REPO_PATH) {
          try {
            const context = await invoke<RepoContext>("get_repo_context", {
              repoPath: null,
            });

            if (!isMounted) {
              return;
            }

            const current = context.currentBranch || context.branches[0] || "";
            const fallbackBase =
              context.branches.find((branch) => branch !== current) || current;

            setRepo(context);
            setRepoPathInput(context.repoRoot);
            setSelectedRepoPath(context.repoRoot);
            setTargetBranch(current);
            setBaseBranch(fallbackBase);
            return;
          } catch {
            // Fall through to the original error handling below.
          }
        }

        if (!isMounted) {
          return;
        }

        setRepo(null);
        setError(
          loadError instanceof Error ? loadError.message : "Unable to inspect repository.",
        );
      } finally {
        if (isMounted) {
          setIsLoadingRepo(false);
        }
      }
    }

    void loadRepoContext();

    return () => {
      isMounted = false;
    };
  }, [selectedRepoPath]);

  useEffect(() => {
    if (!diffResult?.diff) {
      setParsedFiles([]);
      setSelectedFileIndex(0);
      setRenderError("");
      setReviewStateReady(false);
      return;
    }

    try {
      const patches = parsePatchFiles(trimPatchContext(diffResult.diff, 3));
      const files = patches.flatMap((patch) => patch.files);
      setParsedFiles(files);
      setSelectedFileIndex(0);
      setRenderError("");
    } catch (parseError) {
      setParsedFiles([]);
      setRenderError(
        parseError instanceof Error ? parseError.message : "Unable to render diff files.",
      );
    }
  }, [diffResult]);

  useEffect(() => {
    if (!repo || !diffResult) {
      setReviewedFiles([]);
      setReviewStateReady(false);
      return;
    }

    const key = reviewStorageKey(repo.repoRoot, diffResult.base, diffResult.target);
    const saved = window.localStorage.getItem(key);
    const parsed = saved ? safelyParseReviewedFiles(saved) : [];
    const validKeys = new Set(parsedFiles.map((file) => fileReviewKey(file)));
    setReviewedFiles(parsed.filter((entry) => validKeys.has(entry)));
    setReviewStateReady(true);
  }, [diffResult, parsedFiles, repo]);

  useEffect(() => {
    if (!repo || !diffResult) {
      setLineComments([]);
      setCommentStateReady(false);
      return;
    }

    const key = commentStorageKey(repo.repoRoot, diffResult.base, diffResult.target);
    const saved = window.localStorage.getItem(key);
    const parsed = saved ? safelyParseLineComments(saved) : [];
    const validKeys = new Set(parsedFiles.map((file) => fileReviewKey(file)));
    setLineComments(parsed.filter((entry) => validKeys.has(entry.fileKey)));
    setCommentStateReady(true);
  }, [diffResult, parsedFiles, repo]);

  useEffect(() => {
    if (!repo || !diffResult || !reviewStateReady) {
      return;
    }

    const key = reviewStorageKey(repo.repoRoot, diffResult.base, diffResult.target);
    window.localStorage.setItem(key, JSON.stringify(reviewedFiles));
  }, [diffResult, repo, reviewedFiles]);

  useEffect(() => {
    if (!repo || !diffResult || !commentStateReady) {
      return;
    }

    const key = commentStorageKey(repo.repoRoot, diffResult.base, diffResult.target);
    window.localStorage.setItem(key, JSON.stringify(lineComments));
  }, [commentStateReady, diffResult, lineComments, repo]);

  async function runCompare(base: string, target: string, repoPath?: string) {
    setError("");
    setRenderError("");
    setDiffResult(null);
    setParsedFiles([]);
    setReviewedFiles([]);
    setLineComments([]);
    setReviewStateReady(false);
    setCommentStateReady(false);

    const nextBase = base.trim();
    const nextTarget = target.trim();

    if (!nextBase || !nextTarget) {
      setError("Enter both branches before comparing.");
      return;
    }

    setIsComparing(true);

    try {
      const result = await invoke<DiffResult>("compare_branches", {
        base: nextBase,
        target: nextTarget,
        repoPath: repoPath || selectedRepoPath || null,
      });

      setDiffResult(result);
      const nextRepoRoot = repoPath || repo?.repoRoot || selectedRepoPath || "";
      if (nextRepoRoot) {
        const updatedRecent = pushRecentComparison(loadRecentComparisons(), {
          repoRoot: nextRepoRoot,
          base: result.base,
          target: result.target,
          timestamp: Date.now(),
        });
        setRecentComparisons(updatedRecent);
        window.localStorage.setItem(
          RECENT_COMPARISONS_KEY,
          JSON.stringify(updatedRecent),
        );
      }
      window.location.hash = "/review";
    } catch (compareError) {
      setError(
        compareError instanceof Error ? compareError.message : "Unable to compare branches.",
      );
    } finally {
      setIsComparing(false);
    }
  }

  async function handleCompare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCompare(baseBranch, targetBranch, selectedRepoPath || undefined);
  }

  async function handleRunRecentComparison(entry: RecentComparison) {
    setRepoPathInput(entry.repoRoot);
    setSelectedRepoPath(entry.repoRoot);
    setBaseBranch(entry.base);
    setTargetBranch(entry.target);
    await runCompare(entry.base, entry.target, entry.repoRoot);
  }

  function toggleReviewed(file: FileDiffMetadata) {
    const key = fileReviewKey(file);

    setReviewedFiles((current) =>
      current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key],
    );
  }

  const reviewedCount = parsedFiles.filter((file) =>
    reviewedFiles.includes(fileReviewKey(file)),
  ).length;
  const markdownDocument =
    repo && diffResult
      ? buildMarkdownReview({
          pagePath: window.location.hash === "#/review" ? "/#/review" : "/#/",
          repoRoot: repo.repoRoot,
          base: diffResult.base,
          target: diffResult.target,
          summary: diffResult.summary,
          files: parsedFiles,
          lineComments,
        })
      : "";

  async function handleCopyMarkdown() {
    if (!markdownDocument) {
      return;
    }

    try {
      await navigator.clipboard.writeText(markdownDocument);
      setCopyStatus("Markdown copied.");
    } catch {
      setCopyStatus("Clipboard write failed.");
    }
  }

  function handleDownloadMarkdown() {
    if (!markdownDocument || !diffResult) {
      return;
    }

    const blob = new Blob([markdownDocument], { type: "text/markdown;charset=utf-8" });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const base = sanitizeFileSegment(diffResult.base);
    const target = sanitizeFileSegment(diffResult.target);

    anchor.href = url;
    anchor.download = `${base}-to-${target}-review.md`;
    anchor.click();
    window.URL.revokeObjectURL(url);
  }

  async function handlePickRepo() {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Select a git repository",
    });

    if (typeof selected === "string" && selected.trim()) {
      setError("");
      setDiffResult(null);
      setParsedFiles([]);
      setReviewedFiles([]);
      setLineComments([]);
      setReviewStateReady(false);
      setCommentStateReady(false);
      setRepoPathInput(selected);
      setSelectedRepoPath(selected);
    }
  }

  function handleUseRepo() {
    setError("");
    setDiffResult(null);
    setParsedFiles([]);
    setReviewedFiles([]);
    setLineComments([]);
    setReviewStateReady(false);
    setCommentStateReady(false);
    setSelectedRepoPath(repoPathInput.trim());
  }

  function handleSelectFile(index: number) {
    setSelectedFileIndex(index);
  }

  function handleBackToSetup() {
    window.location.hash = "/";
  }

  const selectedFile = parsedFiles[selectedFileIndex];
  const totalDiffStats = useMemo(
    () =>
      parsedFiles.reduce(
        (totals, file) => {
          const stats = getFileChangeStats(file);
          totals.additions += stats.additions;
          totals.deletions += stats.deletions;
          return totals;
        },
        { additions: 0, deletions: 0 },
      ),
    [parsedFiles],
  );
  const sidebarFiles = useMemo<ReviewSidebarFile[]>(
    () =>
      parsedFiles.map((file, index) => {
        const stats = getFileChangeStats(file);
        return {
          index,
          path: file.name,
          additions: stats.additions,
          deletions: stats.deletions,
          reviewed: reviewedFiles.includes(fileReviewKey(file)),
          selected: index === selectedFileIndex,
        };
      }),
    [parsedFiles, reviewedFiles, selectedFileIndex],
  );
  const selectedFileComments = useMemo(
    () =>
      selectedFile
        ? lineComments.filter((comment) => comment.fileKey === fileReviewKey(selectedFile))
        : [],
    [lineComments, selectedFile],
  );

  function handleSaveSelectedFileComment(comment: {
    commentId?: string;
    side: "additions" | "deletions";
    startLine: number;
    endLine: number;
    body: string;
  }) {
    if (!selectedFile) {
      return;
    }

    setLineComments((current) => {
      if (comment.commentId) {
        return current.map((entry) =>
          entry.id === comment.commentId
            ? {
                ...entry,
                side: comment.side,
                startLine: comment.startLine,
                endLine: comment.endLine,
                body: comment.body,
              }
            : entry,
        );
      }

      return [
        ...current,
        {
          id: createCommentId(),
          fileKey: fileReviewKey(selectedFile),
          fileLabel: fileLabel(selectedFile),
          side: comment.side,
          startLine: comment.startLine,
          endLine: comment.endLine,
          body: comment.body,
        },
      ];
    });
  }

  function handleDeleteSelectedFileComment(commentId: string) {
    setLineComments((current) => current.filter((comment) => comment.id !== commentId));
  }

  if (page === "review") {
    return (
      <main className="review-page">
        {copyStatus ? <p className="info floating-message">{copyStatus}</p> : null}
        {error ? <p className="error floating-message">{error}</p> : null}

        {!diffResult ? (
          <section className="review-empty-state">
            <p>No diff has been generated yet.</p>
            <button type="button" className="compare-submit" onClick={handleBackToSetup}>
              Select repo and branches
            </button>
          </section>
        ) : parsedFiles.length > 0 ? (
          <SidebarProvider>
            <AppSidebar
              baseBranch={diffResult.base}
              targetBranch={diffResult.target}
              files={sidebarFiles}
              onSelectFile={handleSelectFile}
            />
            <SidebarInset className="review-sidebar-inset">
              <div className="review-toolbar">
                <div className="review-toolbar-main">
                  <div className="review-toolbar-copy">
                    <button
                      type="button"
                      className="secondary-button review-back-button-inline"
                      onClick={handleBackToSetup}
                      aria-label="Back"
                      title="Back"
                    >
                      <ArrowLeftIcon size={16} />
                    </button>
                    <span className="review-toolbar-title">
                      {diffResult.base} → {diffResult.target}
                    </span>
                  </div>
                </div>
                <div className="review-toolbar-actions">
                  <div className="review-toolbar-summary">
                    <span>{reviewedCount}/{parsedFiles.length || 0} reviewed</span>
                    <span>{parsedFiles.length} files</span>
                    <span className="review-toolbar-summary-added">
                      +{totalDiffStats.additions}
                    </span>
                    <span className="review-toolbar-summary-removed">
                      -{totalDiffStats.deletions}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="compare-submit review-generate-button"
                    onClick={handleDownloadMarkdown}
                  >
                    Generate markdown
                  </button>
                  <button type="button" className="secondary-button" onClick={handleCopyMarkdown}>
                    Copy markdown
                  </button>
                </div>
              </div>
              <section className="diff-viewer-pane">
                <div className="review-mobile-sidebar-toggle">
                  <SidebarTrigger className="-ml-1" />
                </div>
                {renderError ? <p className="error">{renderError}</p> : null}

                {selectedFile ? (
                  <>
                    <div className="diff-viewer-header">
                      <div className="diff-viewer-file-meta">
                        <span className="meta-label">
                          File {selectedFileIndex + 1} of {parsedFiles.length}
                        </span>
                      </div>
                      <div className="diff-viewer-actions">
                        <button
                          type="button"
                          className={`inline-review-toggle ${reviewedFiles.includes(fileReviewKey(selectedFile)) ? "is-reviewed" : ""}`}
                          onClick={() => toggleReviewed(selectedFile)}
                        >
                          {reviewedFiles.includes(fileReviewKey(selectedFile))
                            ? "Reviewed"
                            : "Mark reviewed"}
                        </button>
                      </div>
                    </div>
                    <SelectedFileDiff
                      file={selectedFile}
                      comments={selectedFileComments}
                      onSaveComment={handleSaveSelectedFileComment}
                      onDeleteComment={handleDeleteSelectedFileComment}
                    />
                  </>
                ) : (
                  <p className="empty-state">Select a file to inspect its diff.</p>
                )}
              </section>
            </SidebarInset>
          </SidebarProvider>
        ) : (
          <section className="review-empty-state">
            <p>{diffResult.diff ? "No renderable files were found in this diff." : "No changes found."}</p>
          </section>
        )}
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-sidebar px-4 py-6 text-sidebar-foreground sm:px-6 sm:py-10">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-7xl items-center justify-center">
        <section className="w-full max-w-2xl">
          <div className="space-y-5">
            <div className="rounded-[24px] border border-sidebar-border bg-sidebar-accent p-5">
              <div className="mb-4 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-sidebar-foreground">Repository</h2>
                  <p className="text-sm text-sidebar-foreground/60">
                    Select the repo you want to review.
                  </p>
                </div>
                {isLoadingRepo ? <span className="badge">Loading…</span> : null}
              </div>

              <div className="repo-picker">
                <label>
                  <span>Repository path</span>
                  <input
                    value={repoPathInput}
                    onChange={(event) => setRepoPathInput(event.currentTarget.value)}
                    placeholder="/path/to/repository"
                  />
                </label>
                <button type="button" className="secondary-button" onClick={handleUseRepo}>
                  Use repo
                </button>
                <button type="button" className="secondary-button" onClick={handlePickRepo}>
                  Browse
                </button>
              </div>
              <div className="homepage-repository-divider" aria-hidden="true" />

            </div>

            <div className="rounded-[24px] border border-sidebar-border bg-sidebar-accent p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-sidebar-foreground">Branches</h2>
                <p className="text-sm text-sidebar-foreground/60">
                  Choose the two branches to compare.
                </p>
              </div>

              <form className="compare-form" onSubmit={handleCompare}>
                <label>
                  <span>Base branch</span>
                  <input
                    list="branch-options"
                    value={baseBranch}
                    onChange={(event) => setBaseBranch(event.currentTarget.value)}
                    placeholder="main"
                  />
                </label>

                <label>
                  <span>Target branch</span>
                  <input
                    list="branch-options"
                    value={targetBranch}
                    onChange={(event) => setTargetBranch(event.currentTarget.value)}
                    placeholder={repo?.currentBranch || "feature/my-change"}
                  />
                </label>

                <button type="submit" disabled={isComparing || isLoadingRepo}>
                  {isComparing ? "Comparing..." : "Open review"}
                </button>

                <datalist id="branch-options">
                  {repo?.branches.map((branch) => (
                    <option key={branch} value={branch} />
                  ))}
                </datalist>
              </form>

              {error ? <p className="error">{error}</p> : null}

              {diffResult ? (
                <div className="setup-ready-bar">
                  <p className="info">A diff is ready. Open the dedicated review page.</p>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => (window.location.hash = "/review")}
                  >
                    Go to review
                  </button>
                </div>
              ) : null}
            </div>

            <div className="rounded-[24px] border border-sidebar-border bg-sidebar-accent p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-sidebar-foreground">Recent comparisons</h2>
                <p className="text-sm text-sidebar-foreground/60">
                  Reopen a saved branch pair.
                </p>
              </div>

              <div className="space-y-3">
                {recentComparisons.length > 0 ? (
                  recentComparisons.map((entry) => (
                    <button
                      key={`${entry.repoRoot}:${entry.base}:${entry.target}`}
                      type="button"
                      className="flex w-full flex-col items-start gap-2 rounded-[22px] border border-sidebar-border bg-sidebar px-4 py-4 text-left transition hover:border-sidebar-primary/40 hover:bg-sidebar-accent"
                      onClick={() => void handleRunRecentComparison(entry)}
                    >
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-sm font-medium text-sidebar-foreground">
                          {entry.base} to {entry.target}
                        </span>
                        <span className="text-xs text-sidebar-foreground/50">
                          {new Date(entry.timestamp).toLocaleDateString()}
                        </span>
                      </div>
                      <span className="truncate text-xs text-sidebar-foreground/55">
                        {entry.repoRoot}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="rounded-[22px] border border-dashed border-sidebar-border bg-sidebar px-4 py-6 text-sm text-sidebar-foreground/55">
                    No previous comparisons yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function getFileChangeStats(file: FileDiffMetadata) {
  let additions = 0;
  let deletions = 0;

  for (const hunk of file.hunks) {
    additions += hunk.additionLines;
    deletions += hunk.deletionLines;
  }

  return { additions, deletions };
}

function createCommentId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function safelyParseReviewedFiles(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

function safelyParseLineComments(value: string) {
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

function loadRecentComparisons() {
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
            typeof entry?.timestamp === "number",
        )
      : [];
  } catch {
    return [];
  }
}

function pushRecentComparison(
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
          entry.target === nextEntry.target
        ),
    ),
  ].slice(0, 8);
}

function buildMarkdownReview({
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

function toInlineMarkdown(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function formatRangeLabel(
  comment: Pick<StoredLineComment, "side" | "startLine" | "endLine">,
) {
  const prefix = comment.side === "additions" ? "+" : "-";
  if (comment.startLine === comment.endLine) {
    return `${prefix}${comment.startLine}`;
  }

  return `${prefix}${comment.startLine}-${prefix}${comment.endLine}`;
}

export default App;
