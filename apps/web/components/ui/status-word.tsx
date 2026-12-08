import { AlertTriangle, Check, Clock, Minus, X } from "lucide-react";
import type { ComponentProps } from "react";
import { buildStatusWord, type StatusIcon, type StatusTone } from "@/lib/ui/status-word";
import { cn } from "@/lib/utils";

const ICONS: Record<StatusIcon, typeof Check> = {
  check: Check,
  alert: AlertTriangle,
  x: X,
  clock: Clock,
  minus: Minus,
};

/** Status colours (RDS-01: status only). The icon and the word carry the meaning, the colour supports it. */
const TONE_CLASS: Record<StatusTone, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
  pending: "text-muted-foreground",
  neutral: "text-muted-foreground",
};

/** RDS-05 status word: an icon and a word, never colour alone. */
export function StatusWord({
  tone,
  word,
  className,
  ...props
}: { tone: StatusTone; word?: string } & ComponentProps<"span">) {
  const view = buildStatusWord(tone, word);
  const Icon = ICONS[view.icon];
  return (
    <span
      className={cn("inline-flex items-center gap-1 text-sm font-medium", className)}
      {...props}
    >
      <Icon aria-hidden="true" className={cn("size-4 shrink-0", TONE_CLASS[view.tone])} />
      <span className="text-foreground">{view.word}</span>
    </span>
  );
}
