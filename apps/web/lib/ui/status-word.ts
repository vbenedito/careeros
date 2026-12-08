/** RDS-05 status word: an icon and a word, never colour alone (ADM-21 rule). */
export type StatusTone = "success" | "warning" | "danger" | "pending" | "neutral";

export type StatusIcon = "check" | "alert" | "x" | "clock" | "minus";

export interface StatusWordView {
  tone: StatusTone;
  icon: StatusIcon;
  word: string;
}

const ICON: Record<StatusTone, StatusIcon> = {
  success: "check",
  warning: "alert",
  danger: "x",
  pending: "clock",
  neutral: "minus",
};

const DEFAULT_WORD: Record<StatusTone, string> = {
  success: "Done",
  warning: "Needs attention",
  danger: "Failed",
  pending: "Waiting",
  neutral: "None",
};

/** The word is always shown; an empty word falls back to the tone's default. */
export function buildStatusWord(tone: StatusTone, word?: string): StatusWordView {
  const text = word?.trim();
  return { tone, icon: ICON[tone], word: text ? text : DEFAULT_WORD[tone] };
}
