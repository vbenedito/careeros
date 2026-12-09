"use client";

/**
 * RDS-50..54: the post editor and Stop this post. It holds the editable fields of every network
 * in local state, so switching the network tab keeps the edits; Save changes sends only the
 * fields that changed, with the PR number, head SHA and blob SHA the page loaded (RDS-52 (3)).
 * The browser adds `Origin` and `Sec-Fetch-Site`; the server checks them. Nothing secret reaches
 * this component: the props are the record's own texts and public SHAs.
 */
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { EditorData, EditorNetwork, HoldTarget } from "@/lib/admin/posts-tab-view";

/** RDS-54: the confirm step. */
export const STOP_CONFIRM =
  "Stop this post? Nothing goes out on any network. To undo, remove the label on GitHub.";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const FIELD =
  "w-full min-w-0 rounded-lg border border-border bg-background px-3 text-base sm:text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";
const LABEL = "flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground";

type Fields = Pick<EditorNetwork, "on" | "title" | "caption" | "hashtags" | "altText">;
type Message = { tone: "ok" | "error"; text: string; failures?: string[] | undefined } | null;

const fieldsOf = (n: EditorNetwork): Fields => ({
  on: n.on,
  title: n.title,
  caption: n.caption,
  hashtags: n.hashtags,
  altText: n.altText,
});

/** RDS-52 (3): only the fields that differ from what the page loaded. Pure. */
export function changedFields(
  initial: readonly EditorNetwork[],
  current: Readonly<Record<string, Fields>>,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const n of initial) {
    const now = current[n.platform];
    if (!now) continue;
    const edit: Record<string, unknown> = {};
    if (n.on !== null && now.on !== n.on) edit.on = now.on;
    if (now.caption !== n.caption) edit.caption = now.caption;
    if (now.hashtags.join(" ") !== n.hashtags.join(" ")) edit.hashtags = now.hashtags;
    if (n.title !== null && now.title !== n.title) edit.title = now.title;
    if (n.altText !== null && now.altText !== n.altText) edit.alt_text = now.altText;
    if (Object.keys(edit).length > 0) out[n.platform] = edit;
  }
  return out;
}

/** "studyplan", " #studyplan " → "#studyplan"; anything with inner spaces keeps only the first word. */
export function normalizeHashtag(input: string): string | null {
  const word = input.trim().split(/\s+/)[0] ?? "";
  const bare = word.replace(/^#+/, "");
  return bare === "" ? null : `#${bare}`;
}

async function post(
  path: string,
  body: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}

const textOf = (status: number, data: Record<string, unknown>) =>
  typeof data.message === "string"
    ? data.message
    : status === 0
      ? "Could not reach the server. Try again."
      : `Something went wrong (HTTP ${status}).`;

function StopControl({ hold, onDone }: { hold: HoldTarget; onDone: (m: Message) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const textId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  // The confirm step takes focus (Cancel, the safe choice); closing it gives focus back to Stop.
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      stopRef.current?.focus();
    }
  }, [confirming]);
  const close = () => {
    returnFocus.current = true;
    setConfirming(false);
  };
  const stop = async () => {
    setBusy(true);
    const { status, data } = await post(`/admin/posts/${hold.stem}/hold`, {
      pr: hold.pr,
      headSha: hold.headSha,
    });
    setBusy(false);
    close();
    onDone({ tone: data.ok === true ? "ok" : "error", text: textOf(status, data) });
    if (data.ok === true) router.refresh();
  };
  if (!confirming)
    return (
      <Button
        ref={stopRef}
        type="button"
        variant="outline"
        className="min-h-11 rounded-full border-destructive/60 px-5 text-destructive hover:bg-destructive/10"
        onClick={() => setConfirming(true)}
      >
        Stop this post
      </Button>
    );
  return (
    <div
      role="alertdialog"
      aria-label="Stop this post"
      aria-describedby={textId}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) close();
      }}
      className="flex basis-full flex-col gap-3 rounded-lg border border-destructive/60 p-3"
    >
      <p id={textId} className="text-sm">
        {STOP_CONFIRM}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          className="min-h-11 rounded-full px-5"
          disabled={busy}
          onClick={stop}
        >
          {busy ? "Stopping…" : "Yes, stop it"}
        </Button>
        <Button
          ref={cancelRef}
          type="button"
          variant="ghost"
          className="min-h-11 rounded-full px-5"
          disabled={busy}
          onClick={close}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Hashtags({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const add = () => {
    const tag = normalizeHashtag(draft);
    if (tag !== null && !value.includes(tag)) onChange([...value, tag]);
    setDraft("");
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1.5 text-xs text-muted-foreground">Hashtags</legend>
      <ul className="flex flex-wrap gap-1.5">
        {value.length === 0 && <li className="text-sm">None</li>}
        {value.map((h) => (
          <li
            key={h}
            className="flex min-w-0 items-center gap-1 rounded-full border border-border bg-muted py-0.5 pr-0.5 pl-3 text-sm"
          >
            <span className="min-w-0 break-words">{h}</span>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove ${h}`}
              onClick={() => onChange(value.filter((t) => t !== h))}
              className={`inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-background lg:size-8 ${FOCUS}`}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <label htmlFor={id} className="sr-only">
          New hashtag
        </label>
        <input
          id={id}
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="#hashtag"
          className={`${FIELD} h-11 max-w-56 flex-1`}
        />
        <Button
          type="button"
          variant="outline"
          disabled={disabled || draft.trim() === ""}
          onClick={add}
          className="min-h-11 rounded-full border-dashed px-4 text-primary"
        >
          Add hashtag
        </Button>
      </div>
    </fieldset>
  );
}

function AltText({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
}) {
  return (
    <label className={LABEL}>
      Alt text
      <textarea
        value={value}
        disabled={disabled}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
        className={`${FIELD} resize-y py-2 leading-relaxed text-foreground`}
      />
    </label>
  );
}

/**
 * RDS-50, RDS-52, RDS-53: the editable post. `editor` null with `hold` set: only Stop this post
 * (a merged post that is not out yet, or an open PR past the edit window).
 */
export function PostEditor({
  editor,
  hold,
}: {
  editor: EditorData | null;
  hold: HoldTarget | null;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(editor);
  const [fields, setFields] = useState<Record<string, Fields>>(() =>
    Object.fromEntries((editor?.networks ?? []).map((n) => [n.platform, fieldsOf(n)])),
  );
  const [active, setActive] = useState(editor?.initialNetwork ?? null);

  if (loaded === null)
    return hold === null ? null : (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <StopControl hold={hold} onDone={setMessage} />
        </div>
        {/* Always in the DOM, so screen readers announce the text when it is filled in. */}
        <p
          role="status"
          className={`text-sm ${message?.tone === "error" ? "text-destructive" : ""}`}
        >
          {message?.text}
        </p>
      </div>
    );

  const net = loaded.networks.find((n) => n.platform === active) ?? loaded.networks[0];
  const cur = net ? fields[net.platform] : undefined;
  const changes = changedFields(loaded.networks, fields);
  const dirty = Object.keys(changes).length > 0;
  const set = (patch: Partial<Fields>) => {
    if (!net || !cur) return;
    setFields({ ...fields, [net.platform]: { ...cur, ...patch } });
    setMessage(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || busy) return;
    setBusy(true);
    const { status, data } = await post(`/admin/posts/${loaded.stem}/save`, {
      pr: loaded.pr,
      headSha: loaded.headSha,
      blobSha: loaded.blobSha,
      platforms: changes,
    });
    setBusy(false);
    const failures = Array.isArray(data.failures) ? data.failures.map(String) : undefined;
    if (data.ok === true) {
      // The saved values are the new baseline; the new head and blob SHA come from GitHub.
      if (typeof data.headSha === "string" && typeof data.blobSha === "string") {
        const headSha = data.headSha;
        const blobSha = data.blobSha;
        setLoaded({
          ...loaded,
          headSha,
          blobSha,
          networks: loaded.networks.map((n) => ({ ...n, ...fields[n.platform] })),
        });
      }
      setMessage({ tone: "ok", text: textOf(status, data) });
      router.refresh();
    } else {
      setMessage({ tone: "error", text: textOf(status, data), failures });
    }
  };

  const hold2 = hold && { ...hold, headSha: hold.pr === null ? null : loaded.headSha };

  return (
    <form onSubmit={save} className="flex min-w-0 flex-col gap-4" aria-label="Edit post">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!dirty || busy} className="min-h-11 rounded-full px-5">
          {busy ? "Saving…" : "Save changes"}
        </Button>
        {hold2 && <StopControl hold={hold2} onDone={setMessage} />}
      </div>
      <div role="status" className="flex flex-col gap-1 text-sm empty:hidden">
        {message && (
          <>
            <p
              className={message.tone === "error" ? "font-medium text-destructive" : "font-medium"}
            >
              {message.text}
            </p>
            {message.failures && message.failures.length > 0 && (
              <ul className="list-inside list-disc text-xs text-muted-foreground">
                {message.failures.map((f) => (
                  <li key={f} className="break-words">
                    {f}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <fieldset className="flex flex-wrap gap-1 border-b border-border pb-3">
        <legend className="sr-only">Network</legend>
        {loaded.networks.map((n) => (
          <button
            key={n.platform}
            type="button"
            aria-pressed={n.platform === net?.platform}
            onClick={() => setActive(n.platform)}
            className={`inline-flex min-h-11 items-center rounded-md px-4 text-sm ${FOCUS} ${
              n.platform === net?.platform
                ? "bg-muted font-semibold text-foreground underline"
                : "text-muted-foreground"
            }`}
          >
            {n.name}
            {changes[n.platform] ? " •" : ""}
            {changes[n.platform] && <span className="sr-only"> (changed)</span>}
          </button>
        ))}
      </fieldset>

      {net && cur && (
        <div className="flex min-w-0 flex-col gap-4">
          {net.on === null ? (
            <p className="text-sm">
              Draft: this network's texts are not ready yet. It stays a draft.
            </p>
          ) : (
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={cur.on === true}
                disabled={busy}
                onChange={(e) => set({ on: e.target.checked })}
                className="size-5 accent-primary"
              />
              {`Post this video on ${net.name}`}
            </label>
          )}
          {cur.title !== null && (
            <label className={LABEL}>
              Title
              <input
                value={cur.title}
                disabled={busy}
                onChange={(e) => set({ title: e.target.value })}
                className={`${FIELD} h-11 text-foreground`}
              />
            </label>
          )}
          <label className={LABEL}>
            {net.captionLabel}
            <textarea
              value={cur.caption}
              disabled={busy}
              rows={6}
              onChange={(e) => set({ caption: e.target.value })}
              aria-invalid={net.limit !== null && cur.caption.length > net.limit ? true : undefined}
              className={`${FIELD} resize-y py-2 leading-relaxed text-foreground`}
            />
            <span className="self-end tabular-nums">
              {net.limit === null
                ? `${cur.caption.length} characters`
                : `${cur.caption.length} / ${net.limit}${cur.caption.length > net.limit ? ", over the limit" : ""}`}
            </span>
          </label>
          <Hashtags
            value={cur.hashtags}
            disabled={busy}
            onChange={(hashtags) => set({ hashtags })}
          />
          {cur.altText !== null && (
            <AltText value={cur.altText} disabled={busy} onChange={(altText) => set({ altText })} />
          )}
          <p className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
            Link (set by the pipeline)
            <span className="min-w-0 break-words text-sm text-foreground">
              {net.link ?? "None"}
            </span>
          </p>
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {`Saving adds a commit to this post's pull request. The checks and the marketing review run again before the merge at ${loaded.closeTime}. Stop this post adds the hold label, so nothing goes out.`}
      </p>
    </form>
  );
}
