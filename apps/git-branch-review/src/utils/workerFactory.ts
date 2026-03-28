import DiffsWorker from "@pierre/diffs/worker/worker.js?worker";

export function workerFactory() {
  return new DiffsWorker();
}
