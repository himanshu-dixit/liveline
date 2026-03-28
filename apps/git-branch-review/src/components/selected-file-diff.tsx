import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type DiffLineAnnotation,
  setLanguageOverride,
  type FileDiffMetadata,
  type SelectedLineRange,
  VirtualizedFileDiff,
  Virtualizer as DiffsVirtualizer,
} from "@pierre/diffs";
import { getOrCreateWorkerPoolSingleton } from "@pierre/diffs/worker";
import { workerFactory } from "../utils/workerFactory";

const LARGE_DIFF_LINE_THRESHOLD = 200;
const HIGHLIGHTER_LANGS = ["typescript", "javascript", "css", "html", "ruby", "erb"] as const;
const DIFF_OPTIONS = {
  theme: { dark: "pierre-dark", light: "pierre-light" },
  diffStyle: "split",
  overflow: "scroll",
  lineDiffType: "none",
} as const;

const DIFF_UNSAFE_CSS = `
  pre,
  code,
  [data-line-content],
  [data-column-number] {
    font-size: 12px;
    line-height: 1.45;
  }
`;

type LineComment = {
  id: string;
  fileKey: string;
  fileLabel: string;
  side: "additions" | "deletions";
  startLine: number;
  endLine: number;
  body: string;
};

type DraftComment = {
  commentId?: string;
  side: "additions" | "deletions";
  startLine: number;
  endLine: number;
  body: string;
};

type SaveCommentInput = {
  commentId?: string;
  side: "additions" | "deletions";
  startLine: number;
  endLine: number;
  body: string;
};

type CommentAnnotation = {
  kind: "draft" | "comment";
  commentId?: string;
  label: string;
  body: string;
  onEdit?: () => void;
  onDelete?: () => void;
  onCancel?: () => void;
  onSave?: (body: string) => void;
};

type SelectedFileDiffProps = {
  file: FileDiffMetadata;
  comments: LineComment[];
  onSaveComment: (comment: SaveCommentInput) => void;
  onDeleteComment: (commentId: string) => void;
};

function isLargeDiffFile(file: FileDiffMetadata) {
  return file.additionLines.length + file.deletionLines.length >= LARGE_DIFF_LINE_THRESHOLD;
}

function formatRangeLabel(
  comment: Pick<DraftComment, "side" | "startLine" | "endLine">,
) {
  const prefix = comment.side === "additions" ? "+" : "-";
  if (comment.startLine === comment.endLine) {
    return `${prefix}${comment.startLine}`;
  }

  return `${prefix}${comment.startLine}-${prefix}${comment.endLine}`;
}

function createCommentAnnotationElement(annotation: DiffLineAnnotation<CommentAnnotation>) {
  const wrapper = document.createElement("div");
  wrapper.className = "line-comment";

  const meta = document.createElement("div");
  meta.className = "line-comment-meta";

  const range = document.createElement("span");
  range.textContent = annotation.metadata.label;
  meta.appendChild(range);

  const status = document.createElement("span");
  status.textContent = annotation.metadata.kind === "draft" ? "Draft" : "Comment";
  meta.appendChild(status);

  wrapper.appendChild(meta);

  if (annotation.metadata.kind === "draft") {
    const editor = document.createElement("div");
    editor.className = "line-comment-editor";

    const textarea = document.createElement("textarea");
    textarea.value = annotation.metadata.body;
    textarea.placeholder = "Add an inline comment";
    editor.appendChild(textarea);

    const actions = document.createElement("div");
    actions.className = "line-comment-actions";

    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "secondary-button";
    cancelButton.textContent = "Cancel";
    cancelButton.addEventListener("click", () => annotation.metadata.onCancel?.());
    actions.appendChild(cancelButton);

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "compare-submit";
    saveButton.textContent = annotation.metadata.commentId ? "Save changes" : "Add comment";
    const syncSaveState = () => {
      saveButton.disabled = !textarea.value.trim();
    };
    syncSaveState();
    textarea.addEventListener("input", syncSaveState);
    saveButton.addEventListener("click", () => {
      const body = textarea.value.trim();
      if (!body) {
        return;
      }

      annotation.metadata.onSave?.(body);
    });
    actions.appendChild(saveButton);

    editor.appendChild(actions);
    wrapper.appendChild(editor);

    return wrapper;
  }

  const body = document.createElement("div");
  body.className = "line-comment-body";

  const paragraph = document.createElement("p");
  paragraph.textContent = annotation.metadata.body;
  body.appendChild(paragraph);

  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.className = "secondary-button";
  editButton.textContent = "Edit";
  editButton.addEventListener("click", () => annotation.metadata.onEdit?.());
  body.appendChild(editButton);

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "comment-delete";
  deleteButton.textContent = "Delete";
  deleteButton.addEventListener("click", () => annotation.metadata.onDelete?.());
  body.appendChild(deleteButton);

  wrapper.appendChild(body);

  return wrapper;
}

export function SelectedFileDiff({
  file,
  comments,
  onSaveComment,
  onDeleteComment,
}: SelectedFileDiffProps) {
  const [draftComment, setDraftComment] = useState<DraftComment | null>(null);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const diffHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftComment(null);
  }, [file.name, file.prevName]);

  const renderedFile = useMemo(
    () => (isLargeDiffFile(file) ? setLanguageOverride(file, "text") : file),
    [file],
  );

  const handleLineSelected = useCallback((range: SelectedLineRange | null) => {
    if (!range?.side) {
      return;
    }

    const endSide = range.endSide ?? range.side;
    if (range.side !== endSide) {
      return;
    }

    setDraftComment({
      side: range.side,
      startLine: Math.min(range.start, range.end),
      endLine: Math.max(range.start, range.end),
      body: "",
    });
  }, []);

  const options = useMemo(
    () =>
      ({
        ...DIFF_OPTIONS,
        unsafeCSS: DIFF_UNSAFE_CSS,
        enableLineSelection: true,
        onLineSelected: handleLineSelected,
        renderAnnotation: createCommentAnnotationElement,
      }) as const,
    [handleLineSelected],
  );

  const annotations = useMemo(() => {
    const nextAnnotations: DiffLineAnnotation<CommentAnnotation>[] = [];
    const editingCommentId = draftComment?.commentId;

    for (const comment of comments) {
      if (comment.id === editingCommentId) {
        continue;
      }

      nextAnnotations.push({
        side: comment.side,
        lineNumber: comment.startLine,
        metadata: {
          kind: "comment",
          commentId: comment.id,
          label: formatRangeLabel(comment),
          body: comment.body,
          onEdit: () =>
            setDraftComment({
              commentId: comment.id,
              side: comment.side,
              startLine: comment.startLine,
              endLine: comment.endLine,
              body: comment.body,
            }),
          onDelete: () => onDeleteComment(comment.id),
        },
      });
    }

    if (draftComment) {
      nextAnnotations.push({
        side: draftComment.side,
        lineNumber: draftComment.startLine,
        metadata: {
          kind: "draft",
          commentId: draftComment.commentId,
          label: formatRangeLabel(draftComment),
          body: draftComment.body,
          onCancel: () => setDraftComment(null),
          onSave: (body) => {
            onSaveComment({ ...draftComment, body });
            setDraftComment(null);
          },
        },
      });
    }

    return nextAnnotations;
  }, [comments, draftComment, onDeleteComment, onSaveComment]);

  useEffect(() => {
    const scrollRoot = scrollRootRef.current;
    const content = contentRef.current;
    const diffHost = diffHostRef.current;

    if (!scrollRoot || !content || !diffHost) {
      return;
    }

    const virtualizer = new DiffsVirtualizer({
      overscrollSize: 1000,
      intersectionObserverMargin: 4000,
      resizeDebugging: false,
    });
    const workerPool = getOrCreateWorkerPoolSingleton({
      poolOptions: { workerFactory },
      highlighterOptions: {
        theme: { dark: "pierre-dark", light: "pierre-light" },
        langs: [...HIGHLIGHTER_LANGS],
      },
    });
    const diff = new VirtualizedFileDiff(options, virtualizer, undefined, workerPool);

    virtualizer.setup(scrollRoot, content);
    diff.render({
      fileDiff: renderedFile,
      containerWrapper: diffHost,
      lineAnnotations: annotations,
    });

    return () => {
      diff.cleanUp();
      virtualizer.cleanUp();
    };
  }, [annotations, options, renderedFile]);

  return (
    <div ref={scrollRootRef} className="single-diff-shell review-diff-shell">
      <div ref={contentRef} className="review-diff-content">
        <div ref={diffHostRef} />
      </div>
    </div>
  );
}
