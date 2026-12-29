/** Test only: a fake database behind a real Supabase client, so that the tests see every request. */
import { createClient } from "@supabase/supabase-js";

export const USER = "0b8f6f0e-1111-4222-8333-444455556666";
export const USERNAME = "zz_secret_user-9";
export const EMAIL = "zz-secret@example.test";
export const SLUG = "zz-secret-problem";
export const CLAIM = "11111111-1111-4111-8111-111111111111";

type Row = Record<string, unknown>;
export interface DbRequest {
  /** `GET problem_catalog` or `POST begin_weekly_summary`. */
  name: string;
  url: string;
  body: Row;
}
/** What to answer instead of the normal reply: a database error, or a connection that breaks. */
type Failure = { code: string; message?: string; status?: number } | "network";

const ago = (ms: number) => new Date(Date.now() - ms).toISOString().replace("Z", "+00:00");
export const HOUR = 3600_000;
export const DAY = 24 * HOUR;

const problem = (slug: string, topics: string[]): Row => ({ slug, topic_slugs: topics });

/**
 * One user's rows and a simple model of the claim functions. The real rules are tested in pgTAP
 * (180_weekly_summary.test.sql); here they only have to be plausible.
 */
export class FakeDatabase {
  requests: DbRequest[] = [];
  /** Per request name: the failures of its next calls, in order (null = answer normally). */
  failures: Record<string, (Failure | null)[]> = {};
  /** Runs before a request is answered. */
  before: (request: DbRequest) => void | Promise<void> = () => {};

  notice = true;
  /** DGN-57: the provider the notice was accepted for. */
  noticeProvider = "anthropic";
  summary: { paragraph: string | null; model: string | null; created_at: string | null } | null =
    null;
  claim: "none" | "live" | "failed" | "finished" = "none";
  /** The check answers null instead of a boolean. */
  nullCheck = false;
  /** The notice and the username row at begin. */
  #basis = "";

  tables: Record<string, Row[]> = {
    account_settings: [],
    problem_catalog: [
      problem(SLUG, ["array"]),
      problem("zz-other", ["graph"]),
      problem("zz-third", ["graph"]),
      problem("zz-fourth", ["graph"]),
    ],
    leetcode_profiles: [
      {
        user_id: USER,
        username: USERNAME,
        email: EMAIL,
        solved_easy: 4,
        solved_medium: 3,
        solved_hard: 2,
        solved_all: 9,
        imported_at: ago(HOUR),
        created_at: ago(DAY),
      },
    ],
    leetcode_topic_counts: [
      { topic_slug: "array", solved: 18, last_accepted_at: ago(2 * DAY) },
      { topic_slug: "graph", solved: 1, last_accepted_at: null },
    ],
    get_problem_last_days: [],
  };

  store(paragraph: string, ageMs = 0) {
    this.summary = { paragraph, model: "model-0", created_at: ago(ageMs) };
  }

  /** What the user can do during a try. */
  switchOff = () => {
    this.notice = false;
    this.summary = null;
  };
  removeUsername = () => {
    this.tables.leetcode_profiles = [];
    this.tables.leetcode_topic_counts = [];
    this.summary = null;
  };
  changeUsername = () => {
    this.removeUsername();
    this.tables.leetcode_profiles = [
      { username: "zz_other", imported_at: null, created_at: ago(0) },
    ];
  };
  importAgain = () => {
    this.tables.leetcode_profiles = (this.tables.leetcode_profiles ?? []).map((row) => ({
      ...row,
      imported_at: ago(0),
    }));
  };
  #currentBasis = () =>
    JSON.stringify([
      this.notice,
      this.noticeProvider,
      this.tables.leetcode_profiles?.map((p) => [p.created_at, p.imported_at]),
    ]);
  #holds = () => this.notice && this.#basis === this.#currentBasis();

  names = () => this.requests.map((r) => r.name);
  count = (name: string) => this.names().filter((n) => n === name).length;

  #begin(provider: unknown): Row {
    if (!this.notice || this.noticeProvider !== provider)
      return { outcome: "notice", claim_id: null, next_at: null };
    if (this.claim === "live") return { outcome: "busy", claim_id: null, next_at: ago(-60_000) };
    if (this.claim === "failed") {
      return { outcome: "retry_wait", claim_id: null, next_at: ago(-HOUR) };
    }
    if (this.claim === "finished") {
      return { outcome: "not_due", claim_id: null, next_at: ago(-7 * DAY) };
    }
    this.claim = "live";
    this.#basis = this.#currentBasis();
    return { outcome: "ok", claim_id: CLAIM, next_at: null };
  }

  #finish(body: Row): boolean {
    if (this.claim === "finished") return this.summary !== null;
    if (this.claim !== "live") return false;
    this.claim = "finished";
    if (!this.#holds()) return false;
    this.store(String(body.p_paragraph));
    return true;
  }

  #end(to: "none" | "failed"): boolean {
    if (this.claim !== "live") return false;
    this.claim = to;
    return true;
  }

  #answer(name: string, body: Row): unknown {
    if (name === "begin_weekly_summary") return [this.#begin(body.p_provider)];
    if (name === "check_weekly_summary" && this.nullCheck) return null;
    if (name === "check_weekly_summary") return this.claim === "live" && this.#holds();
    if (name === "finish_weekly_summary") return this.#finish(body);
    if (name === "fail_weekly_summary") return this.#end("failed");
    if (name === "release_weekly_summary") return this.#end("none");
    if (name === "ai_notices") return this.notice ? [{ feature: "weekly_summary" }] : [];
    if (name === "diagnosis_summaries") return this.summary ? [this.summary] : [];
    const rows = this.tables[name];
    if (!rows) throw new Error(`unexpected request ${name}`);
    return rows;
  }

  #fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").at(-1) ?? "";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const request = { name: table, url: String(url), body };
    this.requests.push(request);
    await this.before(request);
    const failure = this.failures[table]?.shift();
    if (failure === "network") throw new TypeError("fetch failed");
    if (failure) {
      const { code, message = `boom ${USERNAME}`, status = 400 } = failure;
      return Response.json({ code, message, details: USERNAME, hint: null }, { status });
    }
    let data = this.#answer(table, body);
    if (Array.isArray(data) && this.tables[table]) {
      // Like PostgREST: the asked columns only, and never more than 1,000 rows.
      const from = Number(url.searchParams.get("offset") ?? 0);
      const limit = Math.min(Number(url.searchParams.get("limit") ?? 1000), 1000);
      const columns = url.searchParams.get("select")?.split(",");
      data = data
        .slice(from, from + limit)
        .map((row: Row) =>
          columns ? Object.fromEntries(columns.map((c) => [c, row[c] ?? null])) : row,
        );
    }
    return Response.json(data);
  };

  client = createClient("http://db.test", "publishable", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: this.#fetch },
  });
}

/** `count` catalog problems of one topic; the last one alone is in `lastTopic`. */
export const manyProblems = (count: number, lastTopic: string): Row[] =>
  Array.from({ length: count }, (_, i) =>
    problem(`zz-p${String(i).padStart(5, "0")}`, [i === count - 1 ? lastTopic : "array"]),
  );
