/**
 * Texts and decisions of the LeetCode username card (DASH-20, DGN-01..06, DGN-11, DGN-12, DGN-36,
 * DGN-47). Pure.
 */
import {
  LEETCODE,
  type LeetCodeImportOutcome,
  LeetCodeUsernameRequestSchema,
} from "@careeros/shared";
import { formatDateTime } from "@/lib/diagnosis/time";

export const USERNAME_COPY = {
  title: "LeetCode username",
  label: "LeetCode username",
  help: "Public profile only. No password. CareerOS reads solved counts and the last 20 accepted problems. It doesn't check that the profile is yours.",
  importOff: "Importing is turned off for now. You can still save or remove your username.",
  notImported: "Saved. Nothing imported yet.",
  changeNote: "Saving another username deletes the imported numbers and your weekly summary.",
  saving: "Saving your username…",
  savingAndImporting: "Saving your username and importing your profile…",
  importing: "Importing your profile…",
  removed: "Username removed.",
  removeTitle: "Remove your LeetCode username?",
  removeText:
    "This deletes your username, the numbers imported from LeetCode and your weekly summary. Your study time stays.",
  loadError: "Couldn't load your LeetCode settings. Reload the page to try again.",
} as const;

export const SUMMARY_SWITCH_COPY = {
  label: "Weekly summary",
  help: "A short AI paragraph on the Diagnosis page. Turning it off deletes the current one.",
  turnedOff: "Weekly summary is off.",
  howToTurnOn: "Nothing was sent. To turn it on, open Diagnosis and choose Continue.",
  aiOff: "AI summaries are turned off for now.",
  loadError: "Couldn't load your weekly summary setting. Reload the page to try again.",
} as const;

export const INVALID_USERNAME = `Use 1 to ${LEETCODE.LEETCODE_USERNAME_MAX} letters, numbers, hyphens or underscores.`;

/** The same check as the server's (DGN-01). Spaces around a pasted name are dropped. */
export function checkUsername(raw: string): { username: string } | { error: string } {
  const parsed = LeetCodeUsernameRequestSchema.safeParse({ username: raw.trim() });
  return parsed.success ? { username: parsed.data.username } : { error: INVALID_USERNAME };
}

/** The next time an import is allowed, when the outcome carries one (DGN-05). */
export function nextAllowedOf(outcome: LeetCodeImportOutcome): string | null {
  return outcome.status === "cooldown" || outcome.status === "attempts"
    ? outcome.nextAllowedAt
    : null;
}

/** DGN-05: one line, for Import again and for a save during the cooldown. */
export const nextImportText = (iso: string, timeZone: string) =>
  `Next import possible: ${formatDateTime(iso, timeZone)}. Saving a username won't start one earlier.`;

export const lastImportText = (iso: string, timeZone: string) =>
  `Last import: ${formatDateTime(iso, timeZone)}.`;

function outcomeText(outcome: LeetCodeImportOutcome, timeZone: string): string {
  switch (outcome.status) {
    case "imported":
      return "Profile imported.";
    case "not_found":
      return "We couldn't find this username, or the profile isn't public. Check the spelling and save it again.";
    case "unavailable":
      return "Couldn't read the profile now. Try again later.";
    case "busy":
      return "Busy, try again in a minute.";
    case "cooldown":
      return `No import ran. The next one is possible on ${formatDateTime(outcome.nextAllowedAt, timeZone)}.`;
    case "attempts":
      return `Too many import tries in 24 hours. The next one is possible on ${formatDateTime(outcome.nextAllowedAt, timeZone)}.`;
    case "turned_off":
      return "Importing is turned off for now.";
    case "no_username":
      return "Save your LeetCode username first.";
  }
}

/**
 * What the card says after Save or Import again. After Save the username is stored whatever the
 * import did; a failed Import again keeps the last import (DGN-11).
 */
export function outcomeMessage(
  outcome: LeetCodeImportOutcome,
  action: "save" | "import",
  { timeZone, hasImport }: { timeZone: string; hasImport: boolean },
): string {
  const text = outcomeText(outcome, timeZone);
  if (outcome.status === "imported" || outcome.status === "no_username") return text;
  if (action === "save") return `Username saved. ${text}`;
  return hasImport ? `${text} Your last import is kept.` : text;
}

/** A request of the card that brought no usable reply. */
export function cardError(status: number | null, action: "save" | "import" | "remove" | "switch") {
  if (status === null) return "Couldn't reach CareerOS. Check your connection and try again.";
  if (status === 401) return "Your session ended. Sign in again.";
  const what = {
    save: "save your username",
    import: "import your profile",
    remove: "remove your username",
    switch: "turn the weekly summary off",
  }[action];
  return `Couldn't ${what}. Try again in a moment.`;
}
