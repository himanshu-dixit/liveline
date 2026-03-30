import {
  type FormEvent,
  useEffect,
  useMemo,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  parsePatchFiles,
  trimPatchContext,
  type FileDiffMetadata,
} from "@pierre/diffs";
import "./App.css";
import { buildMarkdownReview } from "@/features/review/markdown";
import { ReviewPage } from "@/features/review/review-page";
import { SetupPage } from "@/features/review/setup-page";
import {
  commentStorageKey,
  createCommentId,
  DEFAULT_REPO_PATH,
  loadRecentComparisons,
  pushRecentComparison,
  RECENT_COMPARISONS_KEY,
  reviewStorageKey,
  safelyParseLineComments,
  safelyParseReviewedFiles,
  sanitizeFileSegment,
} from "@/features/review/storage";
import {
  fileLabel,
  fileReviewKey,
  getFileChangeStats,
  type AppPage,
  type DiffResult,
  type GroupedLineComments,
  type RecentComparison,
  type RepoContext,
  type StoredLineComment,
} from "@/features/review/types";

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
  const [isReloading, setIsReloading] = useState(false);
  const [includeStash, setIncludeStash] = useState(false);
  const [includeLocalChanges, setIncludeLocalChanges] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [error, setError] = useState("");
  const [renderError, setRenderError] = useState("");
  const [recentComparisons, setRecentComparisons] = useState<RecentComparison[]>([]);
  const [isCommentsSheetOpen, setIsCommentsSheetOpen] = useState(false);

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
  }, [diffResult, repo, reviewedFiles, reviewStateReady]);

  useEffect(() => {
    if (!repo || !diffResult || !commentStateReady) {
      return;
    }

    const key = commentStorageKey(repo.repoRoot, diffResult.base, diffResult.target);
    window.localStorage.setItem(key, JSON.stringify(lineComments));
  }, [commentStateReady, diffResult, lineComments, repo]);

  async function runCompare(
    base: string,
    target: string,
    repoPath?: string,
    withStash = false,
    withLocalChanges = false,
    preserveComments = false,
  ) {
    setError("");
    setRenderError("");
    setDiffResult(null);
    setParsedFiles([]);
    setReviewedFiles([]);
    setReviewStateReady(false);
    if (!preserveComments) {
      setLineComments([]);
      setCommentStateReady(false);
    }

    const nextBase = base.trim();
    const nextTarget = target.trim();

    if (!nextBase || (!withLocalChanges && !nextTarget)) {
      setError("Enter both branches before comparing.");
      return;
    }

    setIsComparing(true);

    try {
      const result = await invoke<DiffResult>("compare_branches", {
        base: nextBase,
        target: nextTarget,
        repoPath: repoPath || selectedRepoPath || null,
        includeStash: withStash,
        includeWorkingTree: withLocalChanges,
      });

      setDiffResult(result);
      const nextRepoRoot = repoPath || repo?.repoRoot || selectedRepoPath || "";
      if (nextRepoRoot) {
        const updatedRecent = pushRecentComparison(loadRecentComparisons(), {
          repoRoot: nextRepoRoot,
          base: result.base,
          target: nextTarget,
          timestamp: Date.now(),
          includeStash: withStash,
          includeLocalChanges: withLocalChanges,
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
    const effectiveTarget = includeLocalChanges ? repo?.currentBranch || targetBranch : targetBranch;
    await runCompare(
      baseBranch,
      effectiveTarget,
      selectedRepoPath || undefined,
      includeStash,
      includeLocalChanges,
    );
  }

  async function handleRunRecentComparison(entry: RecentComparison) {
    setRepoPathInput(entry.repoRoot);
    setSelectedRepoPath(entry.repoRoot);
    setBaseBranch(entry.base);
    setTargetBranch(entry.target);
    setIncludeStash(Boolean(entry.includeStash));
    setIncludeLocalChanges(Boolean(entry.includeLocalChanges));
    await runCompare(
      entry.base,
      entry.target,
      entry.repoRoot,
      Boolean(entry.includeStash),
      Boolean(entry.includeLocalChanges),
    );
  }

  async function handleReload() {
    const requestedRepoPath = selectedRepoPath || repo?.repoRoot || DEFAULT_REPO_PATH;
    setIsReloading(true);
    setError("");

    try {
      const context = await invoke<RepoContext>("get_repo_context", { repoPath: requestedRepoPath });
      const current = context.currentBranch || context.branches[0] || "";
      const fallbackBase =
        context.branches.find((branch) => branch !== current) || current;

      setRepo(context);
      setRepoPathInput(context.repoRoot);
      setSelectedRepoPath(context.repoRoot);

      const nextBase = baseBranch || fallbackBase;
      const nextTarget = includeLocalChanges ? current : (targetBranch || current);

      if (diffResult) {
        await runCompare(
          nextBase,
          nextTarget,
          context.repoRoot,
          includeStash,
          includeLocalChanges,
          true,
        );
      }
    } catch (reloadError) {
      setError(
        reloadError instanceof Error ? reloadError.message : "Unable to reload repository state.",
      );
    } finally {
      setIsReloading(false);
    }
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
  const sidebarFiles = useMemo(
    () =>
      parsedFiles.map((file, index) => {
        const stats = getFileChangeStats(file);
        return {
          index,
          path: file.name,
          additions: stats.additions,
          deletions: stats.deletions,
          deleted: file.type === "deleted",
          reviewed: reviewedFiles.includes(fileReviewKey(file)),
          selected: index === selectedFileIndex,
        };
      }),
    [parsedFiles, reviewedFiles, selectedFileIndex],
  );
  const selectedFile = parsedFiles[selectedFileIndex];
  const selectedFileComments = useMemo(
    () =>
      selectedFile
        ? lineComments.filter((comment) => comment.fileKey === fileReviewKey(selectedFile))
        : [],
    [lineComments, selectedFile],
  );
  const groupedLineComments = useMemo<GroupedLineComments[]>(
    () =>
      lineComments.reduce<GroupedLineComments[]>((groups, comment) => {
        const existingGroup = groups.find((group) => group.fileKey === comment.fileKey);

        if (existingGroup) {
          existingGroup.comments.push(comment);
          return groups;
        }

        groups.push({
          fileKey: comment.fileKey,
          fileLabel: comment.fileLabel,
          comments: [comment],
        });
        return groups;
      }, []),
    [lineComments],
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

  function handleDeleteAllComments() {
    if (lineComments.length === 0) {
      return;
    }

    if (!window.confirm("Delete all comments for this comparison?")) {
      return;
    }

    setLineComments([]);
  }

  if (page === "review") {
    return (
      <ReviewPage
        diffResult={diffResult}
        parsedFiles={parsedFiles}
        selectedFileIndex={selectedFileIndex}
        reviewedFiles={reviewedFiles}
        lineComments={lineComments}
        selectedFileComments={selectedFileComments}
        groupedLineComments={groupedLineComments}
        sidebarFiles={sidebarFiles}
        reviewedCount={reviewedCount}
        totalDiffStats={totalDiffStats}
        copyStatus={copyStatus}
        error={error}
        renderError={renderError}
        isCommentsSheetOpen={isCommentsSheetOpen}
        isReloading={isReloading}
        onBackToSetup={handleBackToSetup}
        onSelectFile={handleSelectFile}
        onToggleReviewed={toggleReviewed}
        onDeleteComment={handleDeleteSelectedFileComment}
        onDeleteAllComments={handleDeleteAllComments}
        onSaveComment={handleSaveSelectedFileComment}
        onSetCommentsSheetOpen={setIsCommentsSheetOpen}
        onReload={handleReload}
        onDownloadMarkdown={handleDownloadMarkdown}
        onCopyMarkdown={handleCopyMarkdown}
      />
    );
  }

  return (
    <SetupPage
      repo={repo}
      repoPathInput={repoPathInput}
      baseBranch={baseBranch}
      targetBranch={targetBranch}
      includeStash={includeStash}
      includeLocalChanges={includeLocalChanges}
      diffResult={diffResult}
      error={error}
      recentComparisons={recentComparisons}
      isLoadingRepo={isLoadingRepo}
      isComparing={isComparing}
      isReloading={isReloading}
      onRepoPathInputChange={setRepoPathInput}
      onBaseBranchChange={setBaseBranch}
      onTargetBranchChange={setTargetBranch}
      onIncludeStashChange={setIncludeStash}
      onIncludeLocalChangesChange={setIncludeLocalChanges}
      onUseRepo={handleUseRepo}
      onPickRepo={handlePickRepo}
      onReload={handleReload}
      onCompare={handleCompare}
      onOpenReview={() => {
        window.location.hash = "/review";
      }}
      onRunRecentComparison={handleRunRecentComparison}
    />
  );
}

export default App;
