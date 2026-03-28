import {
  FormEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  type GetHoveredLineResult,
  parsePatchFiles,
  type DiffLineAnnotation,
  type FileDiffMetadata,
  type OnDiffLineClickProps,
  type SelectedLineRange,
  type SelectionSide,
} from "@pierre/diffs";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import {
  FileDiff,
  WorkerPoolContextProvider,
} from "@pierre/diffs/react";
import { AppSidebar, type ReviewSidebarFile } from "./components/app-sidebar";
import { workerFactory } from "./utils/workerFactory";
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

type DraftLineComment = {
  commentId?: string;
  fileKey: string;
  side: "additions" | "deletions";
  startLine: number;
  endLine: number;
  body: string;
};

type AnnotationMetadata = {
  kind: "stored" | "draft";
  commentId?: string;
  body: string;
};

type DiffPointerLocation = {
  lineNumber: number;
  side: SelectionSide;
};

type DiffScrollSnapshot = {
  fileKey: string;
  shellLeft: number;
  shellTop: number;
  panes: Array<{
    key: "deletions" | "additions" | "unified";
    left: number;
    top: number;
  }>;
};

const DIFF_OPTIONS = {
  theme: { dark: "pierre-dark", light: "pierre-light" },
  diffStyle: "split",
  overflow: "scroll",
  lineDiffType: "word",
} as const;

const DIFF_DEBUG = false;
const RECENT_COMPARISONS_KEY = "git-branch-review-recent-comparisons";
const LARGE_DIFF_LINE_THRESHOLD = 200;
const HIGHLIGHTER_LANGS = ["typescript", "javascript", "css", "html"] as const;
const DIFF_UNSAFE_CSS = `
  pre,
  code,
  [data-line-content],
  [data-column-number] {
    font-size: 12px;
    line-height: 1.45;
  }

  [data-gutter-utility-slot] {
    left: 6px;
    right: auto;
    justify-content: flex-start;
    width: 24px;
    overflow: visible;
  }

  [data-column-number] {
    padding-left: 34px;
  }

  [data-utility-button] {
    width: 18px;
    height: 18px;
    margin-right: 0;
    border: 1px solid rgba(111, 171, 101, 0.42);
    border-radius: 999px;
    background: #171b1f;
    color: #8dcf81;
    box-shadow: 0 0 0 1px rgba(111, 171, 101, 0.08);
  }
`;

function getDeepElementFromPoint(x: number, y: number) {
  let current: Element | null = document.elementFromPoint(x, y);

  while (current instanceof HTMLElement && current.shadowRoot) {
    const nested = current.shadowRoot.elementFromPoint(x, y);
    if (!nested || nested === current) {
      break;
    }
    current = nested;
  }

  return current;
}

function debugDiffLog(event: string, payload?: unknown) {
  if (!DIFF_DEBUG) {
    return;
  }

  console.log(`[git-branch-review] ${event}`, payload);
}

function findClosestAcrossShadowBoundary(element: Element | null, selector: string) {
  let current: Element | null = element;

  while (current) {
    const match = current.closest(selector);
    if (match) {
      return match;
    }

    const root = current.getRootNode();
    current = root instanceof ShadowRoot ? root.host : null;
  }

  return null;
}

function getDiffPointerLocationFromPoint(x: number, y: number): DiffPointerLocation | null {
  const target = getDeepElementFromPoint(x, y);
  const lineElement = findClosestAcrossShadowBoundary(
    target,
    "[data-line], [data-column-number], [data-no-newline]",
  );

  if (!(lineElement instanceof HTMLElement)) {
    debugDiffLog("pointer-location:missing-line", { x, y });
    return null;
  }

  const lineType = lineElement.getAttribute("data-line-type");
  if (lineType !== "change-addition" && lineType !== "change-deletion") {
    debugDiffLog("pointer-location:ignored-line-type", { x, y, lineType });
    return null;
  }

  const lineIndex = lineElement.getAttribute("data-line-index");
  const lineRoot = lineElement.getRootNode();
  const numberElement =
    lineElement.hasAttribute("data-column-number")
      ? lineElement
      : lineIndex && lineRoot instanceof ShadowRoot
        ? lineRoot.querySelector<HTMLElement>(
            `[data-column-number][data-line-index="${lineIndex}"]`,
          )
        : null;

  const lineNumberValue = numberElement?.getAttribute("data-column-number");
  const lineNumber = lineNumberValue ? Number.parseInt(lineNumberValue, 10) : Number.NaN;

  if (!Number.isFinite(lineNumber)) {
    debugDiffLog("pointer-location:invalid-line-number", {
      x,
      y,
      lineIndex,
      lineNumberValue,
    });
    return null;
  }

  const sideContainer = findClosestAcrossShadowBoundary(
    lineElement,
    "[data-additions], [data-deletions]",
  );
  if (!(sideContainer instanceof HTMLElement)) {
    debugDiffLog("pointer-location:missing-side", { x, y, lineNumber });
    return null;
  }

  const location = {
    lineNumber,
    side: (
      sideContainer.hasAttribute("data-deletions") ? "deletions" : "additions"
    ) as SelectionSide,
  };

  debugDiffLog("pointer-location:resolved", location);

  return location;
}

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

function isLargeDiffFile(file: FileDiffMetadata | undefined) {
  if (!file) {
    return false;
  }

  return file.additionLines.length + file.deletionLines.length >= LARGE_DIFF_LINE_THRESHOLD;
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
  const [repoPathInput, setRepoPathInput] = useState("");
  const [selectedRepoPath, setSelectedRepoPath] = useState("");
  const [baseBranch, setBaseBranch] = useState("");
  const [targetBranch, setTargetBranch] = useState("");
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [parsedFiles, setParsedFiles] = useState<FileDiffMetadata[]>([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [reviewedFiles, setReviewedFiles] = useState<string[]>([]);
  const [lineComments, setLineComments] = useState<StoredLineComment[]>([]);
  const [draftComment, setDraftComment] = useState<DraftLineComment | null>(null);
  const [selectedRange, setSelectedRange] = useState<SelectedLineRange | null>(null);
  const [reviewStateReady, setReviewStateReady] = useState(false);
  const [commentStateReady, setCommentStateReady] = useState(false);
  const [isLoadingRepo, setIsLoadingRepo] = useState(true);
  const [isComparing, setIsComparing] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [error, setError] = useState("");
  const [renderError, setRenderError] = useState("");
  const [recentComparisons, setRecentComparisons] = useState<RecentComparison[]>([]);
  const diffShellRef = useRef<HTMLDivElement | null>(null);
  const diffScrollSnapshotRef = useRef<DiffScrollSnapshot | null>(null);
  const handleLineSelectedRef = useRef<(range: SelectedLineRange | null) => void>(() => {});
  const startCustomGutterDragRef = useRef<
    (anchor: DiffPointerLocation, event: PointerEvent) => void
  >(() => {});
  const customGutterDragRef = useRef<{
    anchor: DiffPointerLocation;
    move: (event: PointerEvent) => void;
    end: (event: PointerEvent) => void;
  } | null>(null);
  const isCustomGutterDraggingRef = useRef(false);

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
      try {
        const context = await invoke<RepoContext>("get_repo_context", {
          repoPath: selectedRepoPath || null,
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
      } catch (loadError) {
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
      setDraftComment(null);
      setSelectedRange(null);
      setRenderError("");
      setReviewStateReady(false);
      return;
    }

    try {
      const patches = parsePatchFiles(diffResult.diff);
      const files = patches.flatMap((patch) => patch.files);
      setParsedFiles(files);
      setSelectedFileIndex(0);
      setDraftComment(null);
      setSelectedRange(null);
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
    setDraftComment(null);
    setSelectedRange(null);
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
          repoRoot: repo.repoRoot,
          base: diffResult.base,
          target: diffResult.target,
          summary: diffResult.summary,
          comment: diffResult.comment,
          files: parsedFiles,
          reviewedFiles,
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
      setDraftComment(null);
      setSelectedRange(null);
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
    setDraftComment(null);
    setSelectedRange(null);
    setReviewStateReady(false);
    setCommentStateReady(false);
    setSelectedRepoPath(repoPathInput.trim());
  }

  function handleSelectFile(index: number) {
    setDraftComment(null);
    setSelectedRange(null);
    setSelectedFileIndex(index);
  }

  function handleBackToSetup() {
    window.location.hash = "/";
  }

  const selectedFile = parsedFiles[selectedFileIndex];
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
  const selectedFileStats = selectedFile ? getFileChangeStats(selectedFile) : null;
  const selectedFileKey = selectedFile ? fileReviewKey(selectedFile) : "";
  const selectedFileComments = useMemo(
    () => lineComments.filter((comment) => comment.fileKey === selectedFileKey),
    [lineComments, selectedFileKey],
  );
  const isLargeSelectedFile = isLargeDiffFile(selectedFile);
  const selectedFileAnnotations = useMemo(
    () =>
      buildLineAnnotations(
        selectedFileComments,
        isLargeSelectedFile ? null : draftComment,
      ),
    [draftComment, isLargeSelectedFile, selectedFileComments],
  );

  function getDiffScrollTargets() {
    const host = diffShellRef.current?.querySelector("diffs-container");
    if (!(host instanceof HTMLElement) || !host.shadowRoot) {
      return [];
    }

    const root = host.shadowRoot;
    const panes = [
      ["deletions", root.querySelector<HTMLElement>("code[data-deletions]")] as const,
      ["additions", root.querySelector<HTMLElement>("code[data-additions]")] as const,
      ["unified", root.querySelector<HTMLElement>("code[data-unified]")] as const,
    ];

    return panes
      .filter((entry): entry is readonly ["deletions" | "additions" | "unified", HTMLElement] =>
        entry[1] instanceof HTMLElement,
      )
      .map(([key, element]) => ({ key, element }));
  }

  function captureDiffScrollSnapshot() {
    if (!selectedFileKey) {
      return;
    }

    diffScrollSnapshotRef.current = {
      fileKey: selectedFileKey,
      shellLeft: diffShellRef.current?.scrollLeft ?? 0,
      shellTop: diffShellRef.current?.scrollTop ?? 0,
      panes: getDiffScrollTargets().map(({ key, element }) => ({
        key,
        left: element.scrollLeft,
        top: element.scrollTop,
      })),
    };
  }

  useEffect(() => {
    if (isCustomGutterDraggingRef.current) {
      return;
    }

    if (!selectedRange || !selectedFile) {
      return;
    }

    const rangeSide = selectedRange.side;
    const rangeEndSide = selectedRange.endSide ?? selectedRange.side;

    if (!rangeSide || !rangeEndSide || rangeSide !== rangeEndSide) {
      debugDiffLog("selected-range:effect:ignored", selectedRange);
      return;
    }

    const normalizedStart = Math.min(selectedRange.start, selectedRange.end);
    const normalizedEnd = Math.max(selectedRange.start, selectedRange.end);

    if (normalizedStart === normalizedEnd) {
      debugDiffLog("selected-range:effect:single-line-ignored", {
        selectedFileKey,
        rangeSide,
        normalizedStart,
      });
      return;
    }

    debugDiffLog("selected-range:effect", {
      selectedFileKey,
      rangeSide,
      normalizedStart,
      normalizedEnd,
    });

    setDraftComment((current) => {
      if (
        current &&
        current.fileKey === selectedFileKey &&
        current.side === rangeSide &&
        current.startLine === normalizedStart &&
        current.endLine === normalizedEnd
      ) {
        return current;
      }

      return {
        fileKey: selectedFileKey,
        side: rangeSide,
        startLine: normalizedStart,
        endLine: normalizedEnd,
        body: current?.commentId ? "" : current?.body ?? "",
      };
    });
  }, [selectedFile, selectedFileKey, selectedRange]);

  useEffect(() => {
    return () => {
      if (!customGutterDragRef.current) {
        return;
      }

      window.removeEventListener("pointermove", customGutterDragRef.current.move, true);
      window.removeEventListener("pointerup", customGutterDragRef.current.end, true);
      window.removeEventListener("pointercancel", customGutterDragRef.current.end, true);
      customGutterDragRef.current = null;
      isCustomGutterDraggingRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (page !== "review" || !selectedFileKey) {
      return;
    }

    captureDiffScrollSnapshot();

    const handlePaneScroll = () => {
      captureDiffScrollSnapshot();
    };

    const shell = diffShellRef.current;
    const targets = getDiffScrollTargets();
    shell?.addEventListener("scroll", handlePaneScroll, { passive: true });
    for (const { element } of targets) {
      element.addEventListener("scroll", handlePaneScroll, { passive: true });
    }

    return () => {
      shell?.removeEventListener("scroll", handlePaneScroll);
      for (const { element } of targets) {
        element.removeEventListener("scroll", handlePaneScroll);
      }
    };
  }, [page, selectedFileKey, selectedRange, draftComment, lineComments]);

  useLayoutEffect(() => {
    const snapshot = diffScrollSnapshotRef.current;
    if (!snapshot || snapshot.fileKey !== selectedFileKey) {
      return;
    }

    if (diffShellRef.current) {
      diffShellRef.current.scrollLeft = snapshot.shellLeft;
      diffShellRef.current.scrollTop = snapshot.shellTop;
    }

    for (const { key, left, top } of snapshot.panes) {
      const target = getDiffScrollTargets().find((pane) => pane.key === key)?.element;
      if (!target) {
        continue;
      }

      target.scrollLeft = left;
      target.scrollTop = top;
    }
  }, [selectedFileKey, selectedRange, draftComment, lineComments]);

  function openDraftForLine(
    side: DraftLineComment["side"],
    startLine: number,
    endLine = startLine,
    lineType?: OnDiffLineClickProps["lineType"],
  ) {
    if (
      !selectedFile ||
      (lineType &&
        lineType !== "change-addition" &&
        lineType !== "change-deletion")
    ) {
      return;
    }

    const normalizedStart = Math.min(startLine, endLine);
    const normalizedEnd = Math.max(startLine, endLine);

    debugDiffLog("draft:open", {
      selectedFileKey,
      side,
      normalizedStart,
      normalizedEnd,
      lineType,
    });

    setDraftComment((current) => {
      if (
        current &&
        current.fileKey === selectedFileKey &&
        current.side === side &&
        current.startLine === normalizedStart &&
        current.endLine === normalizedEnd
      ) {
        return current;
      }

      return {
        fileKey: selectedFileKey,
        side,
        startLine: normalizedStart,
        endLine: normalizedEnd,
        body: "",
      };
    });
  }

  function handleEditComment(commentId: string) {
    const comment = selectedFileComments.find((entry) => entry.id === commentId);
    if (!comment) {
      return;
    }

    setSelectedRange({
      start: comment.startLine,
      end: comment.endLine,
      side: comment.side,
      endSide: comment.side,
    });
    setDraftComment({
      commentId: comment.id,
      fileKey: comment.fileKey,
      side: comment.side,
      startLine: comment.startLine,
      endLine: comment.endLine,
      body: comment.body,
    });
  }

  function handleLineSelected(range: SelectedLineRange | null) {
    debugDiffLog("line-selected", range);
    setSelectedRange(range);

    if (!range || !selectedFile) {
      return;
    }

    const rangeSide = range.side;
    const rangeEndSide = range.endSide ?? range.side;

    if (!rangeSide || !rangeEndSide || rangeSide !== rangeEndSide) {
      debugDiffLog("line-selected:ignored", range);
      return;
    }

    if (range.start === range.end) {
      debugDiffLog("line-selected:single-line-ignored", range);
      return;
    }

    openDraftForLine(rangeSide, range.start, range.end);
  }

  function startCustomGutterDrag(anchor: DiffPointerLocation, event: PointerEvent) {
    if (!selectedFile) {
      debugDiffLog("gutter-drag:start:missing-file");
      return;
    }

    debugDiffLog("gutter-drag:start", anchor);
    event.preventDefault();
    event.stopPropagation();

    if (customGutterDragRef.current) {
      window.removeEventListener("pointermove", customGutterDragRef.current.move, true);
      window.removeEventListener("pointerup", customGutterDragRef.current.end, true);
      window.removeEventListener("pointercancel", customGutterDragRef.current.end, true);
    }

    isCustomGutterDraggingRef.current = true;
    setDraftComment(null);
    setSelectedRange({
      start: anchor.lineNumber,
      end: anchor.lineNumber,
      side: anchor.side,
      endSide: anchor.side,
    });

    const move = (moveEvent: PointerEvent) => {
      const nextLocation = getDiffPointerLocationFromPoint(
        moveEvent.clientX,
        moveEvent.clientY,
      );

      if (!nextLocation || nextLocation.side !== anchor.side) {
        debugDiffLog("gutter-drag:move:ignored", {
          anchor,
          nextLocation,
        });
        return;
      }

      debugDiffLog("gutter-drag:move", {
        anchor,
        nextLocation,
      });
      setSelectedRange({
        start: anchor.lineNumber,
        end: nextLocation.lineNumber,
        side: anchor.side,
        endSide: nextLocation.side,
      });
    };

    const end = (endEvent: PointerEvent) => {
      const finalLocation =
        getDiffPointerLocationFromPoint(endEvent.clientX, endEvent.clientY) ?? anchor;

      debugDiffLog("gutter-drag:end", {
        anchor,
        finalLocation,
      });

      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      customGutterDragRef.current = null;
      isCustomGutterDraggingRef.current = false;

      if (finalLocation.side !== anchor.side) {
        debugDiffLog("gutter-drag:end:side-mismatch", {
          anchor,
          finalLocation,
        });
        setSelectedRange(null);
        return;
      }

      setSelectedRange({
        start: anchor.lineNumber,
        end: finalLocation.lineNumber,
        side: anchor.side,
        endSide: finalLocation.side,
      });
      openDraftForLine(anchor.side, anchor.lineNumber, finalLocation.lineNumber);
    };

    customGutterDragRef.current = { anchor, move, end };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  }

  handleLineSelectedRef.current = handleLineSelected;
  startCustomGutterDragRef.current = startCustomGutterDrag;

  const diffOptions = useMemo(
    () =>
      ({
        ...DIFF_OPTIONS,
        overflow: isLargeSelectedFile ? "wrap" : DIFF_OPTIONS.overflow,
        unsafeCSS: DIFF_UNSAFE_CSS,
        enableGutterUtility: true,
        enableLineSelection: true,
        onLineSelected: (range: SelectedLineRange | null) => {
          handleLineSelectedRef.current(range);
        },
        renderGutterUtility: (
          getHoveredRow: () => GetHoveredLineResult<"diff"> | undefined,
        ) => {
          const hoveredRow = getHoveredRow();
          if (!hoveredRow) {
            return null;
          }

          const button = document.createElement("button");
          button.type = "button";
          button.setAttribute("data-utility-button", "");
          button.textContent = "+";
          button.addEventListener("pointerdown", (event) => {
            startCustomGutterDragRef.current(
              {
                lineNumber: hoveredRow.lineNumber,
                side: hoveredRow.side,
              },
              event,
            );
          });

          return button;
        },
      }) as const,
    [isLargeSelectedFile],
  );

  function handleSaveDraftComment() {
    if (!draftComment) {
      return;
    }

    const body = draftComment.body.trim();

    if (!body) {
      return;
    }

    const currentFile = parsedFiles.find(
      (file) => fileReviewKey(file) === draftComment.fileKey,
    );

    if (!currentFile) {
      return;
    }

    setLineComments((current) => {
      if (draftComment.commentId) {
        return current.map((comment) =>
          comment.id === draftComment.commentId
            ? {
                ...comment,
                side: draftComment.side,
                startLine: draftComment.startLine,
                endLine: draftComment.endLine,
                body,
                fileLabel: fileLabel(currentFile),
              }
            : comment,
        );
      }

      return [
        ...current,
        {
          id: createCommentId(),
          fileKey: draftComment.fileKey,
          fileLabel: fileLabel(currentFile),
          side: draftComment.side,
          startLine: draftComment.startLine,
          endLine: draftComment.endLine,
          body,
        },
      ];
    });
    setDraftComment(null);
    setSelectedRange(null);
  }

  function handleDeleteComment(commentId: string) {
    setLineComments((current) =>
      current.filter((comment) => comment.id !== commentId),
    );
  }

  const draftRangeLabel = draftComment ? formatRangeLabel(draftComment) : "";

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
              reviewedCount={reviewedCount}
              onSelectFile={handleSelectFile}
            />
            <SidebarInset className="review-sidebar-inset">
              <div className="review-toolbar">
                <div className="review-toolbar-main">
                  <button type="button" className="secondary-button" onClick={handleBackToSetup}>
                    Back
                  </button>
                  <span className="review-toolbar-title">
                    {diffResult.base} → {diffResult.target}
                  </span>
                </div>
                <div className="review-toolbar-actions">
                  <button type="button" className="compare-submit" onClick={handleDownloadMarkdown}>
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
                        <strong>{fileLabel(selectedFile)}</strong>
                      </div>
                      <div className="diff-viewer-actions">
                        {selectedFileStats ? (
                          <span className="diff-summary-inline">
                            <span className="diff-stat added">+{selectedFileStats.additions}</span>
                            <span className="diff-stat removed">-{selectedFileStats.deletions}</span>
                          </span>
                        ) : null}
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

                    <div
                      ref={diffShellRef}
                      className={`single-diff-shell review-diff-shell ${isLargeSelectedFile ? "is-wrap-overflow" : ""}`}
                    >
                      {selectedFile ? (
                        <WorkerPoolContextProvider
                          poolOptions={{ workerFactory }}
                          highlighterOptions={{
                            theme: { dark: "pierre-dark", light: "pierre-light" },
                            langs: [...HIGHLIGHTER_LANGS],
                          }}
                        >
                          <FileDiff
                            fileDiff={selectedFile}
                            options={diffOptions}
                            selectedLines={isLargeSelectedFile ? null : selectedRange}
                            lineAnnotations={selectedFileAnnotations}
                            renderAnnotation={(annotation) => {
                              if (annotation.metadata.kind === "draft" && draftComment) {
                                return (
                                  <div className="line-comment">
                                    <div className="line-comment-meta">
                                      <span>{draftRangeLabel}</span>
                                      <span>{draftComment.commentId ? "Editing" : "Draft"}</span>
                                    </div>
                                    <div className="line-comment-editor">
                                      <textarea
                                        value={draftComment.body}
                                        onChange={(event) => {
                                          const nextBody = event.currentTarget.value;
                                          setDraftComment((current) =>
                                            current
                                              ? { ...current, body: nextBody }
                                              : current,
                                          );
                                        }}
                                        placeholder="Add an inline comment"
                                      />
                                      <div className="line-comment-actions">
                                        <button
                                          type="button"
                                          className="secondary-button"
                                          onClick={() => {
                                            setDraftComment(null);
                                            setSelectedRange(null);
                                          }}
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="button"
                                          className="compare-submit"
                                          onClick={handleSaveDraftComment}
                                          disabled={!draftComment.body.trim()}
                                        >
                                          {draftComment.commentId ? "Save changes" : "Add comment"}
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div className="line-comment">
                                  <div className="line-comment-meta">
                                    <span>
                                      {formatStoredRangeLabel(
                                        annotation.metadata.commentId,
                                        selectedFileComments,
                                      )}
                                    </span>
                                    <span>Comment</span>
                                  </div>

                                  <div className="line-comment-body">
                                    <p>{annotation.metadata.body}</p>
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      onClick={() =>
                                        handleEditComment(annotation.metadata.commentId!)
                                      }
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="comment-delete"
                                      onClick={() =>
                                        handleDeleteComment(annotation.metadata.commentId!)
                                      }
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              );
                            }}
                          />
                        </WorkerPoolContextProvider>
                      ) : null}
                      <p className="diff-attribution">
                        Diff rendering by <a href="https://diffs.com" target="_blank" rel="noreferrer">Diffs from Pierre</a>.
                      </p>
                      {isLargeSelectedFile && draftComment ? (
                        <div className="draft-comment-panel">
                          <div className="line-comment">
                            <div className="line-comment-meta">
                              <span>{draftRangeLabel}</span>
                              <span>{draftComment.commentId ? "Editing" : "Draft"}</span>
                            </div>
                            <div className="line-comment-editor">
                              <textarea
                                value={draftComment.body}
                                onChange={(event) => {
                                  const nextBody = event.currentTarget.value;
                                  setDraftComment((current) =>
                                    current
                                      ? { ...current, body: nextBody }
                                      : current,
                                  );
                                }}
                                placeholder="Add an inline comment"
                              />
                              <div className="line-comment-actions">
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() => {
                                    setDraftComment(null);
                                    setSelectedRange(null);
                                  }}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  className="compare-submit"
                                  onClick={handleSaveDraftComment}
                                  disabled={!draftComment.body.trim()}
                                >
                                  {draftComment.commentId ? "Save changes" : "Add comment"}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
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
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(126,154,98,0.08),_transparent_24%),linear-gradient(180deg,_#141518_0%,_#16181b_46%,_#181a1d_100%)] px-4 py-6 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-7xl items-center justify-center">
        <section className="w-full max-w-2xl rounded-[28px] border border-white/6 bg-[#17181b] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.28)] sm:p-8">
          <div className="space-y-2 text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.35em] text-[#9ac94b]">
              Git Branch Review
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-white md:text-[2.35rem] md:leading-[1.02]">
              Compare branches
            </h1>
            <p className="mx-auto max-w-lg text-sm leading-6 text-[#94979d]">
              Pick a repository, choose two branches, and open the review workspace.
            </p>
          </div>

          <div className="mt-8 space-y-5">
            <div className="rounded-[24px] border border-white/6 bg-[#1d1f22] p-5">
              <div className="mb-4 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">Repository</h2>
                  <p className="text-sm text-[#878b92]">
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

              {repo ? (
                <div className="results-grid">
                  <article className="result-card">
                    <span className="meta-label">Git root</span>
                    <strong>{repo.repoRoot}</strong>
                  </article>
                  <article className="result-card">
                    <span className="meta-label">Current branch</span>
                    <strong>{repo.currentBranch || "Detached HEAD"}</strong>
                  </article>
                  <article className="result-card">
                    <span className="meta-label">Known refs</span>
                    <strong>{repo.branches.length}</strong>
                  </article>
                </div>
              ) : null}
            </div>

            <div className="rounded-[24px] border border-white/6 bg-[#1d1f22] p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-white">Branches</h2>
                <p className="text-sm text-[#878b92]">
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

            <div className="rounded-[24px] border border-white/6 bg-[#1d1f22] p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-white">Recent comparisons</h2>
                <p className="text-sm text-[#878b92]">
                  Reopen a saved branch pair.
                </p>
              </div>

              <div className="space-y-3">
                {recentComparisons.length > 0 ? (
                  recentComparisons.map((entry) => (
                    <button
                      key={`${entry.repoRoot}:${entry.base}:${entry.target}`}
                      type="button"
                      className="flex w-full flex-col items-start gap-2 rounded-[22px] border border-white/6 bg-[#1b1d20] px-4 py-4 text-left transition hover:border-white/10 hover:bg-[#202226]"
                      onClick={() => void handleRunRecentComparison(entry)}
                    >
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-sm font-medium text-white">
                          {entry.base} to {entry.target}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {new Date(entry.timestamp).toLocaleDateString()}
                        </span>
                      </div>
                      <span className="truncate text-xs text-muted-foreground">
                        {entry.repoRoot}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="rounded-[22px] border border-dashed border-white/8 bg-[#1b1d20] px-4 py-6 text-sm text-[#8b9097]">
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

function buildLineAnnotations(
  comments: StoredLineComment[],
  draft: DraftLineComment | null,
): DiffLineAnnotation<AnnotationMetadata>[] {
  const annotations: DiffLineAnnotation<AnnotationMetadata>[] = comments
    .filter((comment) => comment.id !== draft?.commentId)
    .map((comment) => ({
      side: comment.side,
      lineNumber: comment.startLine,
      metadata: {
        kind: "stored",
        commentId: comment.id,
        body: comment.body,
      },
    }));

  if (draft) {
    annotations.push({
      side: draft.side,
      lineNumber: draft.startLine,
      metadata: {
        kind: "draft",
        commentId: draft.commentId,
        body: draft.body,
      },
    });
  }

  return annotations;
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
  repoRoot,
  base,
  target,
  summary,
  comment,
  files,
  reviewedFiles,
  lineComments,
}: {
  repoRoot: string;
  base: string;
  target: string;
  summary: DiffSummary;
  comment: string;
  files: FileDiffMetadata[];
  reviewedFiles: string[];
  lineComments: StoredLineComment[];
}) {
  const lines = [
    `# Review: ${target} vs ${base}`,
    "",
    `- Repository: \`${repoRoot}\``,
    `- Base branch: \`${base}\``,
    `- Target branch: \`${target}\``,
    `- Generated: ${new Date().toLocaleString()}`,
    `- Files changed: ${summary.filesChanged}`,
    `- Insertions: ${summary.insertions}`,
    `- Deletions: ${summary.deletions}`,
    `- Reviewed files: ${files.filter((file) => reviewedFiles.includes(fileReviewKey(file))).length}/${files.length || summary.filesChanged}`,
    "",
    "## Review Comment",
    "",
    comment,
    "",
    "## Files",
    "",
  ];

  if (files.length === 0) {
    lines.push("- No parsed files were available for this diff.");
  } else {
    for (const file of files) {
      const reviewed = reviewedFiles.includes(fileReviewKey(file)) ? "x" : " ";
      lines.push(`- [${reviewed}] \`${fileLabel(file)}\` (${file.type})`);
    }
  }

  lines.push("", "## Inline Comments", "");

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
      lines.push(`- \`${marker}\` ${toInlineMarkdown(entry.body)}`);
    }

    lines.push("");
  }

  return lines.join("\n");
}

function toInlineMarkdown(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function formatRangeLabel(comment: Pick<DraftLineComment, "side" | "startLine" | "endLine">) {
  const prefix = comment.side === "additions" ? "+" : "-";
  if (comment.startLine === comment.endLine) {
    return `${prefix}${comment.startLine}`;
  }

  return `${prefix}${comment.startLine}-${prefix}${comment.endLine}`;
}

function formatStoredRangeLabel(
  commentId: string | undefined,
  comments: StoredLineComment[],
) {
  const comment = comments.find((entry) => entry.id === commentId);
  return comment ? formatRangeLabel(comment) : "Comment";
}

export default App;
