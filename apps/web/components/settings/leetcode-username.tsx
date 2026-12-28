"use client";

/**
 * DASH-20, DGN-47: the LeetCode username card: save (and import), Import again, Remove, and the
 * Weekly summary switch (DGN-36). All its texts and decisions are in `lib/leetcode/card.ts`.
 */
import { LeetCodeImportOutcomeSchema } from "@careeros/shared";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { request } from "@/lib/http/request";
import {
  cardError,
  checkUsername,
  lastImportText,
  nextAllowedOf,
  nextImportText,
  outcomeMessage,
  SUMMARY_SWITCH_COPY,
  USERNAME_COPY,
} from "@/lib/leetcode/card";

const SaveReply = z.object({ saved: z.literal(true), import: LeetCodeImportOutcomeSchema });
const ImportReply = z.object({ import: LeetCodeImportOutcomeSchema });
const RemoveReply = z.object({ removed: z.literal(true) });
const WithdrawReply = z.object({ accepted: z.literal(false) });

/** The browser's zone once mounted; "UTC" in the server render, so hydration matches. */
function useViewerZone(): string {
  const [zone, setZone] = useState("UTC");
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"), []);
  return zone;
}

export function LeetCodeUsername({
  username,
  importedAt,
  nextImportAt,
  importEnabled,
}: {
  username: string | null;
  importedAt: string | null;
  /** Set only while an import is not allowed yet (DGN-05). */
  nextImportAt: string | null;
  importEnabled: boolean;
}) {
  const router = useRouter();
  const zone = useViewerZone();
  const inputId = useId();
  const helpId = useId();
  const errorId = useId();
  const nextId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const removed = useRef(false);
  const [saved, setSaved] = useState(username);
  const [value, setValue] = useState(username ?? "");
  const [next, setNext] = useState(nextImportAt);
  const [busy, setBusy] = useState<"save" | "import" | "remove" | null>(null);
  const [asking, setAsking] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** An import just ran and the page's data has not caught up yet. */
  const [justImported, setJustImported] = useState(false);

  useEffect(() => {
    setSaved(username);
    setValue(username ?? "");
  }, [username]);
  useEffect(() => setNext(nextImportAt), [nextImportAt]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new data replaces what the reply said
  useEffect(() => setJustImported(false), [username, importedAt]);
  // The button opens again when the time passes, without a reload.
  useEffect(() => {
    if (!next) return;
    const wait = () => Date.parse(next) - Date.now();
    const timer = setTimeout(() => setNext(null), Math.max(0, wait()));
    // A timer can be late after the device slept: check again when the tab is looked at.
    const check = () => {
      if (wait() <= 0) setNext(null);
    };
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [next]);

  const hasImport = saved !== null && saved === username && importedAt !== null;

  function start(action: "save" | "import" | "remove") {
    setBusy(action);
    setError(null);
    setMessage(null);
  }

  async function save() {
    if (busy) return;
    const checked = checkUsername(value);
    if ("error" in checked) {
      setInvalid(checked.error);
      inputRef.current?.focus();
      return;
    }
    setInvalid(null);
    start("save");
    const result = await request("/api/settings/leetcode", {
      method: "PUT",
      json: { username: checked.username },
      schema: SaveReply,
    });
    setBusy(null);
    if (!result.ok) return setError(cardError(result.status, "save"));
    setSaved(checked.username);
    setValue(checked.username);
    setJustImported(result.data.import.status === "imported");
    const at = nextAllowedOf(result.data.import);
    if (at) setNext(at);
    setMessage(outcomeMessage(result.data.import, "save", { timeZone: zone, hasImport }));
    router.refresh();
  }

  async function importAgain() {
    if (busy || next) return;
    start("import");
    const result = await request("/api/settings/leetcode/import", {
      method: "POST",
      schema: ImportReply,
    });
    setBusy(null);
    if (!result.ok) return setError(cardError(result.status, "import"));
    setJustImported(result.data.import.status === "imported");
    const at = nextAllowedOf(result.data.import);
    if (at) setNext(at);
    setMessage(outcomeMessage(result.data.import, "import", { timeZone: zone, hasImport }));
    router.refresh();
  }

  async function remove() {
    if (busy) return;
    start("remove");
    const result = await request("/api/settings/leetcode", {
      method: "DELETE",
      schema: RemoveReply,
    });
    setBusy(null);
    if (result.ok) {
      removed.current = true;
      setSaved(null);
      setValue("");
      setMessage(USERNAME_COPY.removed);
      router.refresh();
    } else {
      setError(cardError(result.status, "remove"));
    }
    setAsking(false);
  }

  const status =
    busy === "save"
      ? importEnabled
        ? USERNAME_COPY.savingAndImporting
        : USERNAME_COPY.saving
      : busy === "import"
        ? USERNAME_COPY.importing
        : message;

  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-col gap-2"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor={inputId} className="text-sm font-medium">
          {USERNAME_COPY.label}
        </label>
        <p id={helpId} className="text-sm text-muted-foreground">
          {USERNAME_COPY.help}
        </p>
        <div className="flex flex-wrap gap-2">
          <Input
            ref={inputRef}
            id={inputId}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setInvalid(null);
            }}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={invalid !== null}
            aria-describedby={invalid ? `${errorId} ${helpId}` : helpId}
            className="touch:h-11 max-w-xs flex-1"
          />
          <Button type="submit" aria-disabled={busy !== null}>
            {busy === "save" ? "Saving…" : "Save"}
          </Button>
        </div>
        {invalid ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {invalid}
          </p>
        ) : null}
      </form>

      {saved !== null ? (
        <div className="flex flex-col gap-2 text-sm">
          {hasImport && importedAt ? (
            <p data-testid="leetcode-last-import">{lastImportText(importedAt, zone)}</p>
          ) : justImported ? null : (
            <p data-testid="leetcode-last-import">{USERNAME_COPY.notImported}</p>
          )}
          <p className="text-muted-foreground">{USERNAME_COPY.changeNote}</p>
        </div>
      ) : null}
      {importEnabled ? null : <p className="text-sm">{USERNAME_COPY.importOff}</p>}
      {importEnabled && next ? (
        <p id={nextId} className="text-sm text-muted-foreground" data-testid="leetcode-next-import">
          {nextImportText(next, zone)}
        </p>
      ) : null}

      {saved !== null ? (
        <div className="flex flex-wrap gap-2">
          {importEnabled ? (
            <Button
              variant="outline"
              // Not `disabled`: it keeps the focus, and the reason is read with the button.
              aria-disabled={busy !== null || next !== null}
              aria-describedby={next ? nextId : undefined}
              onClick={() => void importAgain()}
            >
              {busy === "import" ? "Importing…" : "Import again"}
            </Button>
          ) : null}
          <Button
            ref={removeRef}
            variant="destructive-ghost"
            aria-disabled={busy !== null}
            onClick={() => !busy && setAsking(true)}
          >
            Remove username
          </Button>
        </div>
      ) : null}

      <div role="status" className="text-sm empty:hidden">
        {status}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Dialog open={asking} onOpenChange={(open) => !open && !busy && setAsking(false)}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            // No trigger element: back to Remove, or to the field once Remove is gone.
            event.preventDefault();
            if (removed.current) inputRef.current?.focus();
            else removeRef.current?.focus();
            removed.current = false;
          }}
        >
          <DialogTitle>{USERNAME_COPY.removeTitle}</DialogTitle>
          <DialogDescription>{USERNAME_COPY.removeText}</DialogDescription>
          <DialogFooter className="flex-col sm:flex-row">
            <DialogClose asChild>
              <Button variant="ghost" disabled={busy !== null}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="destructive" disabled={busy !== null} onClick={() => void remove()}>
              Remove username
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * DGN-36: on = the notice is accepted. Turning it off deletes the acceptance and the paragraph.
 * Turning it on stores and sends nothing, so the switch stays off and says where the notice is.
 */
export function WeeklySummarySwitch({ on, aiEnabled }: { on: boolean; aiEnabled: boolean }) {
  const router = useRouter();
  const labelId = useId();
  const helpId = useId();
  const [shown, setShown] = useState(on);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<"off" | "how" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setShown(on), [on]);

  async function flip() {
    if (busy) return;
    setError(null);
    if (!shown) return setNote("how");
    setBusy(true);
    setNote(null);
    const result = await request("/api/ai/notice", {
      method: "DELETE",
      json: { feature: "weekly_summary" },
      schema: WithdrawReply,
    });
    setBusy(false);
    if (!result.ok) return setError(cardError(result.status, "switch"));
    setShown(false);
    setNote("off");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <Switch
          checked={shown}
          onCheckedChange={() => void flip()}
          aria-disabled={busy}
          aria-labelledby={labelId}
          aria-describedby={helpId}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <span id={labelId} className="text-sm font-medium">
            {SUMMARY_SWITCH_COPY.label}
          </span>
          <p id={helpId} className="text-sm text-muted-foreground">
            {SUMMARY_SWITCH_COPY.help}
          </p>
        </div>
      </div>
      {aiEnabled ? null : <p className="text-sm">{SUMMARY_SWITCH_COPY.aiOff}</p>}
      <div role="status" className="flex flex-col text-sm empty:hidden">
        {note === "off" ? <p>{SUMMARY_SWITCH_COPY.turnedOff}</p> : null}
        {note === "how" && aiEnabled ? (
          <>
            <p>{SUMMARY_SWITCH_COPY.howToTurnOn}</p>
            <a
              href="/diagnosis"
              className="inline-flex touch:min-h-11 items-center self-start font-medium text-primary underline underline-offset-4"
            >
              Open Diagnosis
            </a>
          </>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
