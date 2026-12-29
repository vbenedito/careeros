"use client";

/**
 * "This week's summary" (DGN-28..36). Asks once, after the page is shown in the viewer's zone, so
 * the numbers never wait for it. Nothing goes to the AI provider before **Continue** (DGN-31).
 */
import { type AiProvider, WeeklySummaryReplySchema } from "@careeros/shared";
import { useEffect, useRef, useState } from "react";
import { useTimeZoneSettled } from "@/components/dashboard/time-zone-sync";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import {
  AI_LABEL,
  DISMISSED_TEXT,
  LOADING_TEXT,
  NOTICE_FAILED_TEXT,
  NoticeAcceptedSchema,
  noticeText,
  SESSION_ENDED_TEXT,
  SUMMARY_TITLE,
  type SummaryState,
  summaryFailure,
  summaryState,
  WRITING_TEXT,
} from "@/lib/diagnosis/summary-view";
import { request } from "@/lib/http/request";

export function WeeklySummary() {
  const settled = useTimeZoneSettled();
  const asked = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  /** Set when the focused button is about to go away. */
  const moveFocus = useRef(false);
  const [state, setState] = useState<SummaryState>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await request("/api/diagnosis/summary", {
      method: "POST",
      schema: WeeklySummaryReplySchema,
    });
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    setState(result.ok ? summaryState(result.data, zone) : summaryFailure(result.status));
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: one request per page view (the ref)
  useEffect(() => {
    if (!settled || asked.current) return;
    asked.current = true;
    void load();
  }, [settled]);

  // After the render: the status has its text by then, so it can take the focus.
  useEffect(() => {
    if (!moveFocus.current || state.kind === "notice") return;
    moveFocus.current = false;
    statusRef.current?.focus();
  }, [state]);

  /** `provider`: the one the notice on the screen names (DGN-57). */
  async function accept(provider: AiProvider) {
    setBusy(true);
    const result = await request("/api/ai/notice", {
      method: "POST",
      json: { feature: "weekly_summary", provider },
      schema: NoticeAcceptedSchema,
    });
    setBusy(false);
    if (!result.ok) {
      const error = result.status === 401 ? SESSION_ENDED_TEXT : NOTICE_FAILED_TEXT;
      return setState({ kind: "notice", provider, error });
    }
    // The buttons go away: keep the focus in the panel, on what happens next.
    moveFocus.current = true;
    setState({ kind: "writing" });
    await load();
  }

  function dismiss() {
    moveFocus.current = true;
    setState({ kind: "message", text: DISMISSED_TEXT });
  }

  return (
    <Panel title={SUMMARY_TITLE}>
      {state.kind === "notice" ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm">{noticeText(state.provider)}</p>
          <div className="flex flex-wrap gap-2">
            <Button aria-disabled={busy} onClick={() => !busy && void accept(state.provider)}>
              Continue
            </Button>
            <Button variant="outline" aria-disabled={busy} onClick={() => !busy && dismiss()}>
              Not now
            </Button>
          </div>
          {state.error ? (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          ) : null}
        </div>
      ) : null}
      {/* Always in the page, so a screen reader hears what arrives in it. */}
      <div
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className="flex flex-col gap-2 outline-none focus-visible:ring-2 focus-visible:ring-ring empty:-mt-3"
      >
        {state.kind === "loading" ? (
          <p className="text-sm text-muted-foreground">{LOADING_TEXT}</p>
        ) : state.kind === "writing" ? (
          <p className="text-sm text-muted-foreground">{WRITING_TEXT}</p>
        ) : state.kind === "message" ? (
          <p className="text-sm">{state.text}</p>
        ) : state.kind === "ready" ? (
          <>
            {/* DGN-34: a text node only; the AI's text is never markup. */}
            <p className="break-words text-sm">{state.paragraph}</p>
            <p className="text-xs text-muted-foreground">{AI_LABEL}</p>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
