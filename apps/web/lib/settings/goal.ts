/** The Diagnosis goal card (DGN-49): check, live targets and texts. Pure. */
import {
  DIAGNOSIS,
  DIAGNOSIS_TOPICS,
  DiagnosisGoalRequestSchema,
  topicTarget,
} from "@careeros/shared";

const coreNames = DIAGNOSIS_TOPICS.filter((t) => t.group === "core").map((t) => t.name);

export const GOAL_COPY = {
  title: "Diagnosis goal",
  label: "Solved problems per core topic",
  help: `A number from ${DIAGNOSIS.DGN_GOAL_MIN} to ${DIAGNOSIS.DGN_GOAL_MAX}. Core topics: ${coreNames.join(", ")}.`,
  summaryNote: "A weekly summary already written stays as it is until the next one.",
  saved: "Goal saved.",
  invalid: `Enter a whole number from ${DIAGNOSIS.DGN_GOAL_MIN} to ${DIAGNOSIS.DGN_GOAL_MAX}.`,
  loadError: "Couldn't load your diagnosis goal. Reload the page to try again.",
} as const;

/** The number in the field, or null when the server would refuse it. */
export function parseGoal(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const parsed = DiagnosisGoalRequestSchema.safeParse({ goal: Number(raw.trim()) });
  return parsed.success ? parsed.data.goal : null;
}

export function targetsText(goal: number): string {
  return `Targets: ${topicTarget(goal, "core")} per core topic, ${topicTarget(goal, "important")} per important topic, ${topicTarget(goal, "smaller")} per smaller topic.`;
}

export function goalError(status: number | null): string {
  if (status === null) return "Couldn't reach CareerOS. Check your connection and try again.";
  if (status === 401) return "Your session ended. Sign in again.";
  return "Couldn't save this setting. Try again in a moment.";
}
