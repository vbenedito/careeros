/**
 * RDS-21: the extension cell of the Today strip, as a pure function of what the extension in
 * this browser answered (DASH-11, DASH-13 words: Connected / Not installed / Not connected).
 */
import type { ExtensionStatus } from "@/lib/ui/today-strip";

export type ExtensionKind =
  | "checking"
  | "connected"
  | "not-installed"
  | "not-connected"
  | "other-account"
  | "outdated"
  | "unknown-reply"
  | "unsupported-device";

export interface ExtensionStripView {
  status: ExtensionStatus;
  /** One line under the status; `undefined` when the status says it all. */
  note: string | undefined;
  /** The "Connect the extension" link is offered (never on a phone, where it cannot work). */
  canConnect: boolean;
}

export function extensionStripView(kind: ExtensionKind, email?: string | null): ExtensionStripView {
  switch (kind) {
    case "checking":
      return { status: "Checking…", note: undefined, canConnect: false };
    case "connected":
      return { status: "Connected", note: email ? `as ${email}` : undefined, canConnect: false };
    case "not-installed":
      return { status: "Not installed", note: undefined, canConnect: true };
    case "not-connected":
      return { status: "Not connected", note: undefined, canConnect: true };
    case "other-account":
      return {
        status: "Not connected",
        note: "Connected to a different account",
        canConnect: true,
      };
    case "outdated":
      return { status: "Not connected", note: "Update the extension", canConnect: true };
    case "unknown-reply":
      return { status: "Not connected", note: "Reload the page", canConnect: false };
    case "unsupported-device":
      return {
        status: "Not installed",
        note: "Tracking runs in Chrome on a computer",
        canConnect: false,
      };
  }
}
