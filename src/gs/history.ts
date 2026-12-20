import type { Score } from "./model.ts";
import type { Audit, OpResult, RejectReason } from "./operations.ts";

/**
 * UI-independent, bounded history for immutable canonical score snapshots.
 * Commands stay outside this module; commit a new Score only after an operation
 * has passed its validation and acceptance checks.
 */
export type ScoreHistory = {
  past: Score[];
  present: Score;
  future: Score[];
  limit: number;
};

export function createScoreHistory(initial: Score, limit = 100): ScoreHistory {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("History limit must be a positive safe integer");
  }
  return { past: [], present: initial, future: [], limit };
}

export function commitScore(history: ScoreHistory, next: Score): ScoreHistory {
  if (next === history.present) return history;
  return {
    past: [...history.past, history.present].slice(-history.limit),
    present: next,
    future: [],
    limit: history.limit,
  };
}

export function undoScore(history: ScoreHistory): ScoreHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    limit: history.limit,
  };
}

export function redoScore(history: ScoreHistory): ScoreHistory {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present].slice(-history.limit),
    present: next,
    future: history.future.slice(1),
    limit: history.limit,
  };
}

export function canUndoScore(history: ScoreHistory): boolean {
  return history.past.length > 0;
}

export function canRedoScore(history: ScoreHistory): boolean {
  return history.future.length > 0;
}

export type ScoreOperation = (score: Score) => OpResult;

export type ExecuteScoreOperationResult =
  | { ok: true; history: ScoreHistory; audit: Audit }
  | { ok: false; history: ScoreHistory; reason: RejectReason; audit: Audit };

/** Execute a domain operation and record only successful score transitions. */
export function executeScoreOperation(
  history: ScoreHistory,
  operation: ScoreOperation,
): ExecuteScoreOperationResult {
  const result = operation(history.present);
  if (!result.ok) {
    return { ok: false, history, reason: result.reason, audit: result.audit };
  }
  return {
    ok: true,
    history: commitScore(history, result.score),
    audit: result.audit,
  };
}
