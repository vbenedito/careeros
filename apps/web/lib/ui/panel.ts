/** RDS-05 panel: title, body, empty state, error state with the HTTP status only. */
export type PanelState =
  | { kind: "ready" }
  | { kind: "empty"; message: string }
  | { kind: "error"; message: string };

export interface PanelInput {
  /** HTTP status of a failed load; `undefined` when the load worked. */
  errorStatus?: number | undefined;
  hasData: boolean;
  emptyMessage: string;
}

/**
 * An error wins over empty. The message carries the status number and nothing else from the
 * response (no body, no URL; AGENTS.md §3).
 */
export function buildPanelState({ errorStatus, hasData, emptyMessage }: PanelInput): PanelState {
  if (errorStatus !== undefined) {
    const status = Number.isInteger(errorStatus) && errorStatus > 0 ? ` (HTTP ${errorStatus})` : "";
    return { kind: "error", message: `Couldn't load this panel${status}.` };
  }
  if (!hasData) return { kind: "empty", message: emptyMessage };
  return { kind: "ready" };
}
