import { ArrowLeftIcon } from "lucide-react";
import type { FileDiffMetadata } from "@pierre/diffs";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { AppSidebar, type ReviewSidebarFile } from "@/components/app-sidebar";
import { SelectedFileDiff } from "@/components/selected-file-diff";
import { fileReviewKey, formatRangeLabel, type DiffResult, type GroupedLineComments, type StoredLineComment } from "./types";

type ReviewPageProps = {
  diffResult: DiffResult | null;
  parsedFiles: FileDiffMetadata[];
  selectedFileIndex: number;
  reviewedFiles: string[];
  lineComments: StoredLineComment[];
  selectedFileComments: StoredLineComment[];
  groupedLineComments: GroupedLineComments[];
  sidebarFiles: ReviewSidebarFile[];
  reviewedCount: number;
  totalDiffStats: {
    additions: number;
    deletions: number;
  };
  copyStatus: string;
  error: string;
  renderError: string;
  isCommentsSheetOpen: boolean;
  isReloading: boolean;
  onBackToSetup: () => void;
  onSelectFile: (index: number) => void;
  onToggleReviewed: (file: FileDiffMetadata) => void;
  onDeleteComment: (commentId: string) => void;
  onDeleteAllComments: () => void;
  onSaveComment: (comment: {
    commentId?: string;
    side: "additions" | "deletions";
    startLine: number;
    endLine: number;
    body: string;
  }) => void;
  onSetCommentsSheetOpen: (open: boolean) => void;
  onReload: () => void | Promise<void>;
  onDownloadMarkdown: () => void;
  onCopyMarkdown: () => void;
};

export function ReviewPage({
  diffResult,
  parsedFiles,
  selectedFileIndex,
  reviewedFiles,
  lineComments,
  selectedFileComments,
  groupedLineComments,
  sidebarFiles,
  reviewedCount,
  totalDiffStats,
  copyStatus,
  error,
  renderError,
  isCommentsSheetOpen,
  isReloading,
  onBackToSetup,
  onSelectFile,
  onToggleReviewed,
  onDeleteComment,
  onDeleteAllComments,
  onSaveComment,
  onSetCommentsSheetOpen,
  onReload,
  onDownloadMarkdown,
  onCopyMarkdown,
}: ReviewPageProps) {
  const selectedFile = parsedFiles[selectedFileIndex];

  return (
    <main className="review-page">
      {copyStatus ? <p className="info floating-message">{copyStatus}</p> : null}
      {error ? <p className="error floating-message">{error}</p> : null}

      {!diffResult ? (
        <section className="review-empty-state">
          <p>No diff has been generated yet.</p>
          <button type="button" className="compare-submit" onClick={onBackToSetup}>
            Select repo and branches
          </button>
        </section>
      ) : parsedFiles.length > 0 ? (
        <SidebarProvider>
          <AppSidebar
            baseBranch={diffResult.base}
            targetBranch={diffResult.target}
            files={sidebarFiles}
            onSelectFile={onSelectFile}
          />
          <SidebarInset className="review-sidebar-inset">
            <div className="review-toolbar">
              <div className="review-toolbar-main">
                <div className="review-toolbar-copy">
                  <button
                    type="button"
                    className="secondary-button review-back-button-inline"
                    onClick={onBackToSetup}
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
                  className="secondary-button"
                  onClick={() => onSetCommentsSheetOpen(true)}
                >
                  Comments ({lineComments.length})
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void onReload()}
                  disabled={isReloading}
                >
                  {isReloading ? "Reloading..." : "Reload"}
                </button>
                <button
                  type="button"
                  className="compare-submit review-generate-button"
                  onClick={onDownloadMarkdown}
                >
                  Generate markdown
                </button>
                <button type="button" className="secondary-button" onClick={onCopyMarkdown}>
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
                      {selectedFile.type === "deleted" ? (
                        <span className="review-pill is-deleted">Deleted</span>
                      ) : null}
                    </div>
                    <div className="diff-viewer-actions">
                      <button
                        type="button"
                        className={`inline-review-toggle ${reviewedFiles.includes(fileReviewKey(selectedFile)) ? "is-reviewed" : ""}`}
                        onClick={() => onToggleReviewed(selectedFile)}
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
                    onSaveComment={onSaveComment}
                    onDeleteComment={onDeleteComment}
                  />
                </>
              ) : (
                <p className="empty-state">Select a file to inspect its diff.</p>
              )}
            </section>
            <Sheet open={isCommentsSheetOpen} onOpenChange={onSetCommentsSheetOpen}>
              <SheetContent
                side="right"
                className="comments-sheet"
                aria-describedby="all-comments-description"
              >
                <SheetHeader className="comments-sheet-header">
                  <div className="comments-sheet-header-row">
                    <div>
                      <SheetTitle>All comments</SheetTitle>
                      <SheetDescription id="all-comments-description">
                        Review and remove saved inline comments across this comparison.
                      </SheetDescription>
                    </div>
                    <button
                      type="button"
                      className="comment-delete"
                      onClick={onDeleteAllComments}
                      disabled={lineComments.length === 0}
                    >
                      Delete all
                    </button>
                  </div>
                </SheetHeader>
                <div className="comments-sheet-body">
                  {groupedLineComments.length === 0 ? (
                    <p className="comments-sheet-empty">No comments added yet.</p>
                  ) : (
                    groupedLineComments.map((group) => (
                      <section key={group.fileKey} className="comments-sheet-group">
                        <div className="comments-sheet-group-header">
                          <h3>{group.fileLabel}</h3>
                          <span>{group.comments.length} comment{group.comments.length === 1 ? "" : "s"}</span>
                        </div>
                        <div className="comments-sheet-list">
                          {group.comments.map((comment) => (
                            <article key={comment.id} className="comments-sheet-card">
                              <div className="comments-sheet-card-meta">
                                <span>{formatRangeLabel(comment)}</span>
                              </div>
                              <p>{comment.body}</p>
                              <button
                                type="button"
                                className="comment-delete"
                                onClick={() => onDeleteComment(comment.id)}
                              >
                                Delete
                              </button>
                            </article>
                          ))}
                        </div>
                      </section>
                    ))
                  )}
                </div>
              </SheetContent>
            </Sheet>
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
