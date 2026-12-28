/**
 * The LeetCode import against the real database and a running dashboard (DGN-01..12, acceptance
 * criteria 1-7). LeetCode is a fake server in this process, on 127.0.0.1: the dashboard reaches it
 * through `LEETCODE_GRAPHQL_STUB` (scripts/ci/integration.sh). `DASHBOARD_IMPORT_OFF_URL` is a
 * second dashboard with the import turned off. The pause and the one slot are rows of the whole
 * service: only this file imports, and every test starts from a free, unpaused slot.
 */

import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createOAuthUser, dashboardSession, env, retryOn429, sql } from "./helpers";

// Every username starts with `zzlc_`: integration.sh fails when a server log holds it (AC13).
const DASHBOARD_URL = env("DASHBOARD_URL");
const OFF_URL = env("DASHBOARD_IMPORT_OFF_URL");
const STUB_PORT = Number(new URL(env("LEETCODE_GRAPHQL_STUB")).port);

type Answer = { status?: number; body: unknown };
const tags = (tagSlug: string, problemsSolved: number) => ({ tagSlug, problemsSolved });
const profile: Answer = {
  body: {
    data: {
      matchedUser: {
        profile: { realName: "Never Stored", ranking: 987654 },
        submitStatsGlobal: {
          acSubmissionNum: [
            { difficulty: "All", count: 60 },
            { difficulty: "Easy", count: 30 },
            { difficulty: "Medium", count: 20 },
            { difficulty: "Hard", count: 10 },
          ],
        },
        tagProblemCounts: {
          advanced: [],
          intermediate: [tags("int-leetcode-hash", 7)],
          fundamental: [tags("int-leetcode-array", 9), tags("int-leetcode-other", 2)],
        },
      },
    },
  },
};
const recent: Answer = {
  body: {
    data: {
      recentAcSubmissionList: [
        {
          titleSlug: "int-leetcode-two-sum",
          timestamp: "1767000000",
          title: "Never Stored",
          id: "55667788",
          lang: "cobol",
        },
        { titleSlug: "int-leetcode-unknown", timestamp: "1768000000" },
      ],
    },
  },
};

let requests: { query: string; variables: { username: string } }[] = [];
let answer: (query: string) => Answer | Promise<Answer>;
const good = (query: string) => (query.includes("recentAc") ? recent : profile);

const stub = createServer((req: IncomingMessage, res: ServerResponse) => {
  let text = "";
  req.on("data", (chunk) => {
    text += chunk;
  });
  req.on("end", async () => {
    const request = JSON.parse(text);
    requests.push(request);
    const { status = 200, body } = await answer(request.query);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  });
});

const resetService = () =>
  sql(`update private.leetcode_import_state
       set in_flight_since = null, claim_id = null, paused_until = null`);

const cleanCatalog = () =>
  sql(`delete from public.problem_catalog where slug = 'int-leetcode-two-sum';
       delete from public.problem_topics where slug like 'int-leetcode-%'`);

beforeAll(async () => {
  await new Promise<void>((done) => stub.listen(STUB_PORT, "127.0.0.1", done));
  cleanCatalog();
  sql(`insert into public.problem_topics (slug, name) values
         ('int-leetcode-array', 'Int array'), ('int-leetcode-hash', 'Int hash');
       insert into public.problem_catalog (frontend_id, slug, difficulty, topic_slugs, paid)
       values (999001, 'int-leetcode-two-sum', 'Easy',
         array['int-leetcode-array','int-leetcode-hash'], false)`);
});

beforeEach(() => {
  resetService();
  requests = [];
  answer = good;
});

afterAll(async () => {
  resetService();
  cleanCatalog();
  stub.closeAllConnections();
  await new Promise((done) => stub.close(done));
});

async function signedInUser() {
  const email = `leetcode-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = createOAuthUser(email);
  return { id, email, cookie: (await dashboardSession(email)).header };
}
type User = Awaited<ReturnType<typeof signedInUser>>;

async function call(user: User, method: string, path = "", body?: unknown, base = DASHBOARD_URL) {
  const res = await fetch(`${base}/api/settings/leetcode${path}`, {
    method,
    headers: { cookie: user.cookie, origin: base, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}
/** `get_leetcode_next_import` through the API, with a session of the user. */
async function nextImport(email: string) {
  const options = { auth: { persistSession: false } };
  const admin = createClient(env("API_URL"), env("SECRET_KEY"), options);
  const link = await retryOn429(() => admin.auth.admin.generateLink({ type: "magiclink", email }));
  if (link.error) throw link.error;
  const client = createClient(env("API_URL"), env("PUBLISHABLE_KEY"), options);
  const verified = await retryOn429(() =>
    client.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "magiclink" }),
  );
  if (verified.error) throw verified.error;
  return async () => {
    const { data, error } = await client.rpc("get_leetcode_next_import");
    if (error) throw error;
    return data as string | null;
  };
}
const save = (user: User, username: string, base?: string) =>
  call(user, "PUT", "", { username }, base);
const importAgain = (user: User) => call(user, "POST", "/import");
const remove = (user: User) => call(user, "DELETE");
const outcome = async (reply: Promise<{ body: { import: { status: string } } }>) =>
  (await reply).body.import.status;

/** Every row of the user in the two import tables, as JSON text. */
const stored = (id: string) =>
  sql(`select coalesce((select json_agg(p) from public.leetcode_profiles p
         where p.user_id = '${id}')::text, '') ||
       coalesce((select json_agg(t) from public.leetcode_topic_counts t
         where t.user_id = '${id}')::text, '')`);
const count = (table: string, id: string) =>
  Number(sql(`select count(*) from ${table} where user_id = '${id}'`));
const pauseHours = () =>
  Number(
    sql(`select coalesce(round(extract(epoch from paused_until - now()) / 3600), 0)
         from private.leetcode_import_state`),
  );

describe("LeetCode import (integration)", () => {
  it("DGN-07 DGN-10 AC1 a save stores the counts and topic dates, and nothing else", async () => {
    const user = await signedInUser();
    expect(await save(user, "zzlc_user-1")).toEqual({
      status: 200,
      body: { saved: true, import: { status: "imported" } },
    });
    expect(requests.map((r) => r.variables.username)).toEqual(["zzlc_user-1", "zzlc_user-1"]);
    expect(
      sql(`select username, solved_easy, solved_medium, solved_hard, solved_all,
             imported_at is not null
           from public.leetcode_profiles where user_id = '${user.id}'`),
    ).toBe("zzlc_user-1|30|20|10|60|t");
    expect(
      sql(`select topic_slug, solved,
             coalesce(extract(epoch from last_accepted_at)::bigint::text, '-')
           from public.leetcode_topic_counts where user_id = '${user.id}' order by 1`),
    ).toBe(
      "int-leetcode-array|9|1767000000\nint-leetcode-hash|7|1767000000\nint-leetcode-other|2|-",
    );
    const rows = stored(user.id);
    for (const other of ["two-sum", "unknown", "Never Stored", "987654", "55667788", "cobol"]) {
      expect(rows).not.toContain(other);
    }
  });

  it("DGN-05 AC2 the cooldown refuses again, also in parallel, after Remove and on a change", async () => {
    const user = await signedInUser();
    expect(await outcome(save(user, "zzlc_a"))).toBe("imported");
    requests = [];
    const both = await Promise.all([importAgain(user), importAgain(user)]);
    expect(both.map((r) => r.body.import.status)).toEqual(["cooldown", "cooldown"]);
    expect(Date.parse(both[0]?.body.import.nextAllowedAt)).toBeGreaterThan(Date.now());
    // The same username again changes nothing and is refused too.
    expect(await outcome(save(user, "zzlc_a"))).toBe("cooldown");
    expect(count("public.leetcode_topic_counts", user.id)).toBe(3);

    expect((await remove(user)).body).toEqual({ removed: true });
    expect(count("private.leetcode_import_cooldowns", user.id)).toBe(1);
    expect(await outcome(save(user, "zzlc_a"))).toBe("cooldown");
    expect(await outcome(save(user, "zzlc_b"))).toBe("cooldown");
    expect(requests).toEqual([]);
    expect(sql(`select username from public.leetcode_profiles where user_id = '${user.id}'`)).toBe(
      "zzlc_b",
    );
  });

  it("DGN-05 DATA-20 the next import time is told after an import and after Remove", async () => {
    const user = await signedInUser();
    const next = await nextImport(user.email);
    expect(await next()).toBeNull();
    expect(await outcome(save(user, "zzlc_n"))).toBe("imported");
    const after = await next();
    const hours = (Date.parse(after ?? "") - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24.1);

    expect((await remove(user)).body).toEqual({ removed: true });
    expect(await next()).toBe(after);
  });

  it("DGN-05 AC2 two parallel first imports import once", async () => {
    const user = await signedInUser();
    sql(`insert into public.leetcode_profiles (user_id, username) values ('${user.id}', 'zzlc_p')`);
    const both = await Promise.all([importAgain(user), importAgain(user)]);
    const statuses = both.map((r) => r.body.import.status);
    expect(statuses.filter((s) => s === "imported")).toHaveLength(1);
    expect(["busy", "cooldown"]).toContain(statuses.find((s) => s !== "imported"));
    expect(requests).toHaveLength(2);
  });

  it("DGN-05 AC2 a sixth attempt within 24 h is refused", async () => {
    const user = await signedInUser();
    answer = () => ({ body: { errors: [{ message: "x" }] } });
    expect(await outcome(save(user, "zzlc_c"))).toBe("unavailable");
    for (let attempt = 2; attempt <= 5; attempt++) {
      expect(await outcome(importAgain(user))).toBe("unavailable");
    }
    requests = [];
    expect(await outcome(importAgain(user))).toBe("attempts");
    expect(requests).toEqual([]);
    expect(count("private.leetcode_import_attempts", user.id)).toBe(5);
  });

  it("DGN-06 AC3 while one import is in flight another user is busy and not counted", async () => {
    const first = await signedInUser();
    const second = await signedInUser();
    let letGo = () => {};
    const gate = new Promise<void>((done) => {
      letGo = done;
    });
    answer = async (query) => {
      await gate;
      return good(query);
    };
    const running = outcome(save(first, "zzlc_d"));
    for (let i = 0; i < 100 && requests.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(requests).toHaveLength(1);
    expect(await outcome(save(second, "zzlc_e"))).toBe("busy");
    expect(count("private.leetcode_import_attempts", second.id)).toBe(0);
    letGo();
    expect(await running).toBe("imported");
    expect(await outcome(importAgain(second))).toBe("imported");
  });

  it.each([
    ["403", { status: 403, body: "{}" }],
    ["429", { status: 429, body: "{}" }],
    ["an HTML body", { body: "<html>Just a moment...</html>" }],
  ])("DGN-08 AC4 %s stores nothing, is not retried and pauses everybody", async (_, blocked) => {
    const first = await signedInUser();
    const second = await signedInUser();
    answer = () => blocked;
    expect(await outcome(save(first, "zzlc_f"))).toBe("unavailable");
    expect(requests).toHaveLength(1);
    expect(
      sql(`select imported_at is null from public.leetcode_profiles
                where user_id = '${first.id}'`),
    ).toBe("t");
    expect(pauseHours()).toBe(24);

    answer = good;
    requests = [];
    expect(await outcome(save(second, "zzlc_g"))).toBe("unavailable");
    expect(requests).toEqual([]);
  });

  it("DGN-09 DGN-11 AC5 errors and a missing field store nothing; a null user is not found", async () => {
    const missing = {
      body: { data: { matchedUser: { tagProblemCounts: {} } } },
    };
    for (const [reply, status] of [
      [{ body: { errors: [{ message: "x" }] } }, "unavailable"],
      [missing, "unavailable"],
      [{ body: { errors: [{ message: "x" }], data: { matchedUser: null } } }, "not_found"],
    ] as const) {
      const user = await signedInUser();
      answer = () => reply;
      expect(await outcome(save(user, "zzlc_h"))).toBe(status);
      expect(count("public.leetcode_topic_counts", user.id)).toBe(0);
      expect(pauseHours()).toBe(0);
      // The slot is free again.
      expect(sql("select claim_id is null from private.leetcode_import_state")).toBe("t");
    }
  });

  it("DGN-12 AC6 with the import off the username is saved and no request is made", async () => {
    const user = await signedInUser();
    expect(await save(user, "zzlc_i", OFF_URL)).toEqual({
      status: 200,
      body: { saved: true, import: { status: "turned_off" } },
    });
    expect((await call(user, "POST", "/import", undefined, OFF_URL)).body).toEqual({
      import: { status: "turned_off" },
    });
    expect(requests).toEqual([]);
    expect(count("public.leetcode_profiles", user.id)).toBe(1);
    expect(count("private.leetcode_import_attempts", user.id)).toBe(0);
  });

  it("DGN-03 AC7 Remove deletes the username, counts and paragraph, not the study history", async () => {
    const user = await signedInUser();
    expect(await outcome(save(user, "zzlc_j"))).toBe("imported");
    const session = randomUUID();
    sql(`insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
         values ('${user.id}', 'text', 'model', now());
         insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
         values ('${session}', '${user.id}', gen_random_uuid(), 'leetcode.com',
           now() - interval '10 minutes', now());
         insert into public.study_session_problems (session_id, user_id, domain, problem_slug)
         values ('${session}', '${user.id}', 'leetcode.com', 'two-sum')`);

    expect(await remove(user)).toEqual({ status: 200, body: { removed: true } });
    for (const table of [
      "public.leetcode_profiles",
      "public.leetcode_topic_counts",
      "public.diagnosis_summaries",
    ]) {
      expect(count(table, user.id), table).toBe(0);
    }
    expect(count("public.study_sessions", user.id)).toBe(1);
    expect(count("public.study_session_problems", user.id)).toBe(1);
  });
});
