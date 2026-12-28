"use client";

/** DGN-49, DASH-20: the diagnosis goal, with the three targets it gives. */
import { DIAGNOSIS } from "@careeros/shared";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { request } from "@/lib/http/request";
import { GOAL_COPY, goalError, parseGoal, targetsText } from "@/lib/settings/goal";

const Reply = z.object({ goal: z.number() });

export function DiagnosisGoal({ goal }: { goal: number }) {
  const router = useRouter();
  const inputId = useId();
  const helpId = useId();
  const targetsId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(String(goal));
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setValue(String(goal)), [goal]);
  const parsed = parseGoal(value);

  async function save() {
    if (busy) return;
    setSaved(false);
    setError(null);
    if (parsed === null) {
      setInvalid(true);
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    const result = await request("/api/settings/diagnosis-goal", {
      method: "PUT",
      json: { goal: parsed },
      schema: Reply,
    });
    setBusy(false);
    if (!result.ok) return setError(goalError(result.status));
    setSaved(true);
    router.refresh();
  }

  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor={inputId} className="text-sm font-medium">
        {GOAL_COPY.label}
      </label>
      <p id={helpId} className="text-sm text-muted-foreground">
        {GOAL_COPY.help}
      </p>
      <div className="flex flex-wrap gap-2">
        <Input
          ref={inputRef}
          id={inputId}
          type="number"
          inputMode="numeric"
          min={DIAGNOSIS.DGN_GOAL_MIN}
          max={DIAGNOSIS.DGN_GOAL_MAX}
          step={1}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
            setSaved(false);
          }}
          aria-invalid={invalid}
          aria-describedby={`${invalid ? `${errorId} ` : ""}${helpId} ${targetsId}`}
          className="touch:h-11 w-28 tabular-nums"
        />
        <Button type="submit" aria-disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
      {invalid ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {GOAL_COPY.invalid}
        </p>
      ) : null}
      <p id={targetsId} aria-live="polite" className="text-sm tabular-nums">
        {parsed === null ? "" : targetsText(parsed)}
      </p>
      <p className="text-xs text-muted-foreground">{GOAL_COPY.summaryNote}</p>
      <div role="status" className="text-sm empty:hidden">
        {saved ? GOAL_COPY.saved : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
