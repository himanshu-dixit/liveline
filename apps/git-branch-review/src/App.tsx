import { FormEvent, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";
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

type DiffResult = {
  base: string;
  target: string;
  diff: string;
  comment: string;
  summary: DiffSummary;
};

const DIFF_OPTIONS = {
  theme: "pierre-light",
  themeType: "light",
  diffStyle: "unified",
  overflow: "scroll",
  lineDiffType: "word",
} as const;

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

function App() {
  const [repo, setRepo] = useState<RepoContext | null>(null);
  const [repoPathInput, setRepoPathInput] = useState("");
  const [selectedRepoPath, setSelectedRepoPath] = useState("");
  const [baseBranch, setBaseBranch] = useState("");
  const [targetBranch, setTargetBranch] = useState("");
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [parsedFiles, setParsedFiles] = useState<FileDiffMetadata[]>([]);
  const [reviewedFiles, setReviewedFiles] = useState<string[]>([]);
  const [reviewStateReady, setReviewStateReady] = useState(false);
  const [isLoadingRepo, setIsLoadingRepo] = useState(true);
  const [isComparing, setIsComparing] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [error, setError] = useState("");
  const [renderError, setRenderError] = useState("");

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
      setRenderError("");
      setReviewStateReady(false);
      return;
    }

    try {
      const patches = parsePatchFiles(diffResult.diff);
      setParsedFiles(patches.flatMap((patch) => patch.files));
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
    if (!repo || !diffResult || !reviewStateReady) {
      return;
    }

    const key = reviewStorageKey(repo.repoRoot, diffResult.base, diffResult.target);
    window.localStorage.setItem(key, JSON.stringify(reviewedFiles));
  }, [diffResult, repo, reviewedFiles]);

  async function handleCompare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setRenderError("");
    setDiffResult(null);
    setParsedFiles([]);
    setReviewedFiles([]);
    setReviewStateReady(false);

    if (!baseBranch.trim() || !targetBranch.trim()) {
      setError("Enter both branches before comparing.");
      return;
    }

    setIsComparing(true);

    try {
      const result = await invoke<DiffResult>("compare_branches", {
        base: baseBranch.trim(),
        target: targetBranch.trim(),
        repoPath: selectedRepoPath || null,
      });

      setDiffResult(result);
    } catch (compareError) {
      setError(
        compareError instanceof Error ? compareError.message : "Unable to compare branches.",
      );
    } finally {
      setIsComparing(false);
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
          repoRoot: repo.repoRoot,
          base: diffResult.base,
          target: diffResult.target,
          summary: diffResult.summary,
          comment: diffResult.comment,
          files: parsedFiles,
          reviewedFiles,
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
      setReviewStateReady(false);
      setRepoPathInput(selected);
      setSelectedRepoPath(selected);
    }
  }

  function handleUseRepo() {
    setError("");
    setDiffResult(null);
    setParsedFiles([]);
    setReviewedFiles([]);
    setReviewStateReady(false);
    setSelectedRepoPath(repoPathInput.trim());
  }

  return (
    <main className="shell">
      <section className="hero">
        <p className="eyebrow">Tauri Git Review</p>
        <h1>Compare two branches with real diffs.com rendering.</h1>
        <p className="lede">
          This desktop app reads the current repository, renders each changed
          file with `@pierre/diffs`, and lets you persist reviewed-file state for
          each branch comparison.
        </p>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Repository</h2>
            <p>Select a git repository and inspect its detected root.</p>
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
            Browse folder
          </button>
        </div>

        {repo ? (
          <div className="meta-grid">
            <article className="meta-card">
              <span className="meta-label">PWD</span>
              <code>{repo.cwd}</code>
            </article>
            <article className="meta-card">
              <span className="meta-label">Git root</span>
              <code>{repo.repoRoot}</code>
            </article>
            <article className="meta-card">
              <span className="meta-label">Current branch</span>
              <strong>{repo.currentBranch || "Detached HEAD"}</strong>
            </article>
            <article className="meta-card">
              <span className="meta-label">Known refs</span>
              <strong>{repo.branches.length}</strong>
            </article>
          </div>
        ) : null}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Compare</h2>
            <p>Uses `git diff base...target` against the detected repository.</p>
          </div>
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
            {isComparing ? "Comparing..." : "Show diff"}
          </button>

          <datalist id="branch-options">
            {repo?.branches.map((branch) => (
              <option key={branch} value={branch} />
            ))}
          </datalist>
        </form>

        {error ? <p className="error">{error}</p> : null}
      </section>

      {diffResult ? (
        <>
          <section className="panel results-grid">
            <article className="result-card">
              <span className="meta-label">Files changed</span>
              <strong>{diffResult.summary.filesChanged}</strong>
            </article>
            <article className="result-card">
              <span className="meta-label">Insertions</span>
              <strong>{diffResult.summary.insertions}</strong>
            </article>
            <article className="result-card">
              <span className="meta-label">Deletions</span>
              <strong>{diffResult.summary.deletions}</strong>
            </article>
            <article className="result-card">
              <span className="meta-label">Reviewed</span>
              <strong>
                {reviewedCount}/{parsedFiles.length || diffResult.summary.filesChanged}
              </strong>
            </article>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Comment</h2>
                <p>Generated locally from diff metadata and touched files.</p>
              </div>
            </div>
            <pre className="comment-box">{diffResult.comment}</pre>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Markdown</h2>
                <p>Generated review document for this branch comparison.</p>
              </div>
              <div className="action-row">
                <button type="button" className="secondary-button" onClick={handleCopyMarkdown}>
                  Copy markdown
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleDownloadMarkdown}
                >
                  Download .md
                </button>
              </div>
            </div>

            {copyStatus ? <p className="info">{copyStatus}</p> : null}
            <pre className="markdown-box">{markdownDocument}</pre>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Files</h2>
                <p>Jump between changed files and mark them reviewed.</p>
              </div>
              <span className="badge">
                {reviewedCount === parsedFiles.length && parsedFiles.length > 0
                  ? "All reviewed"
                  : "Review in progress"}
              </span>
            </div>

            {parsedFiles.length > 0 ? (
              <div className="file-list">
                {parsedFiles.map((file, index) => {
                  const reviewed = reviewedFiles.includes(fileReviewKey(file));

                  return (
                    <article
                      key={file.cacheKey || `${file.name}-${index}`}
                      className={`file-chip ${reviewed ? "is-reviewed" : ""}`}
                    >
                      <a href={`#diff-${index}`} className="file-link">
                        <span className="file-path">{fileLabel(file)}</span>
                        <span className="file-type">{file.type}</span>
                      </a>
                      <button
                        type="button"
                        className="review-toggle"
                        onClick={() => toggleReviewed(file)}
                      >
                        {reviewed ? "Reviewed" : "Mark reviewed"}
                      </button>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="empty-state">No individual files were parsed from the patch.</p>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Rendered diff</h2>
                <p>Each file is rendered with the real `@pierre/diffs` React component.</p>
              </div>
            </div>

            {renderError ? <p className="error">{renderError}</p> : null}

            {parsedFiles.length > 0 ? (
              <div className="rendered-diffs">
                {parsedFiles.map((file, index) => {
                  const reviewed = reviewedFiles.includes(fileReviewKey(file));

                  return (
                    <section
                      key={file.cacheKey || `${file.name}-render-${index}`}
                      id={`diff-${index}`}
                      className={`diff-card ${reviewed ? "is-reviewed" : ""}`}
                    >
                      <div className="diff-card-meta">
                        <span className="meta-label">File</span>
                        <strong>{fileLabel(file)}</strong>
                      </div>

                      <FileDiff
                        fileDiff={file}
                        options={DIFF_OPTIONS}
                        disableWorkerPool
                        renderHeaderMetadata={(fileDiff) => {
                          const currentReviewed = reviewedFiles.includes(fileReviewKey(fileDiff));

                          return (
                            <button
                              type="button"
                              className={`inline-review-toggle ${currentReviewed ? "is-reviewed" : ""}`}
                              onClick={() => toggleReviewed(fileDiff)}
                            >
                              {currentReviewed ? "Reviewed" : "Mark reviewed"}
                            </button>
                          );
                        }}
                      />
                    </section>
                  );
                })}
              </div>
            ) : (
              <p className="empty-state">
                {diffResult.diff ? "No renderable files were found in this diff." : "No changes found."}
              </p>
            )}
          </section>

          <details className="panel raw-diff-panel">
            <summary>Raw patch</summary>
            <pre className="diff-box">{diffResult.diff || "No changes found."}</pre>
          </details>
        </>
      ) : null}
    </main>
  );
}

function safelyParseReviewedFiles(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

function buildMarkdownReview({
  repoRoot,
  base,
  target,
  summary,
  comment,
  files,
  reviewedFiles,
}: {
  repoRoot: string;
  base: string;
  target: string;
  summary: DiffSummary;
  comment: string;
  files: FileDiffMetadata[];
  reviewedFiles: string[];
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

  return lines.join("\n");
}

export default App;
