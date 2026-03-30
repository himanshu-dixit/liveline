import type { FormEvent } from "react";
import type { DiffResult, RecentComparison, RepoContext } from "./types";

type SetupPageProps = {
  repo: RepoContext | null;
  repoPathInput: string;
  baseBranch: string;
  targetBranch: string;
  includeStash: boolean;
  includeLocalChanges: boolean;
  diffResult: DiffResult | null;
  error: string;
  recentComparisons: RecentComparison[];
  isLoadingRepo: boolean;
  isComparing: boolean;
  isReloading: boolean;
  onRepoPathInputChange: (value: string) => void;
  onBaseBranchChange: (value: string) => void;
  onTargetBranchChange: (value: string) => void;
  onIncludeStashChange: (value: boolean) => void;
  onIncludeLocalChangesChange: (value: boolean) => void;
  onUseRepo: () => void;
  onPickRepo: () => void;
  onReload: () => void | Promise<void>;
  onCompare: (event: FormEvent<HTMLFormElement>) => void;
  onOpenReview: () => void;
  onRunRecentComparison: (entry: RecentComparison) => void | Promise<void>;
};

export function SetupPage({
  repo,
  repoPathInput,
  baseBranch,
  targetBranch,
  includeStash,
  includeLocalChanges,
  diffResult,
  error,
  recentComparisons,
  isLoadingRepo,
  isComparing,
  isReloading,
  onRepoPathInputChange,
  onBaseBranchChange,
  onTargetBranchChange,
  onIncludeStashChange,
  onIncludeLocalChangesChange,
  onUseRepo,
  onPickRepo,
  onReload,
  onCompare,
  onOpenReview,
  onRunRecentComparison,
}: SetupPageProps) {
  const effectiveTargetBranch = includeLocalChanges
    ? repo?.currentBranch || targetBranch
    : targetBranch;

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
                    onChange={(event) => onRepoPathInputChange(event.currentTarget.value)}
                    placeholder="/path/to/repository"
                  />
                </label>
                <button type="button" className="secondary-button" onClick={onUseRepo}>
                  Use repo
                </button>
                <button type="button" className="secondary-button" onClick={onPickRepo}>
                  Browse
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void onReload()}
                  disabled={isReloading || isComparing}
                >
                  {isReloading ? "Reloading..." : "Reload"}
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
              <div className="compare-mode-panel">
                <div className="compare-mode-header">
                  <span className="meta-label">Compare mode</span>
                  <p>
                    Choose whether the review should use only branch history, or also include
                    your local repo state.
                  </p>
                </div>
                <div className="compare-mode-options">
                  <label className="compare-checkbox">
                    <input
                      type="checkbox"
                      checked={includeLocalChanges}
                      onChange={(event) => onIncludeLocalChangesChange(event.currentTarget.checked)}
                    />
                    <span>Include current working tree and index</span>
                  </label>
                  <label className="compare-checkbox">
                    <input
                      type="checkbox"
                      checked={includeStash}
                      onChange={(event) => onIncludeStashChange(event.currentTarget.checked)}
                    />
                    <span>Include latest stash</span>
                  </label>
                </div>
              </div>

              <form className="compare-form" onSubmit={onCompare}>
                <label>
                  <span>Base branch</span>
                  <input
                    list="branch-options"
                    value={baseBranch}
                    onChange={(event) => onBaseBranchChange(event.currentTarget.value)}
                    placeholder="main"
                  />
                </label>

                <label>
                  <span>Target branch</span>
                  <input
                    list="branch-options"
                    value={effectiveTargetBranch}
                    onChange={(event) => onTargetBranchChange(event.currentTarget.value)}
                    disabled={includeLocalChanges}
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
                  <button type="button" className="secondary-button" onClick={onOpenReview}>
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
                      onClick={() => void onRunRecentComparison(entry)}
                    >
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-sm font-medium text-sidebar-foreground">
                          {entry.base} to {entry.target}
                          {entry.includeLocalChanges ? " + local" : ""}
                          {entry.includeStash ? " + stash" : ""}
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
