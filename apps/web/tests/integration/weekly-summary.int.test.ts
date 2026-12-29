/**
 * The weekly AI paragraph (#324) against the real database, through the API, and the two routes on
 * the running dashboard. `AI_ENABLED` is not set there (scripts/ci/integration.sh): no test can call
 * the AI provider. The flow with a provider is tested in lib/diagnosis/weekly-summary.test.ts.
 */
import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import { createOAuthUser, dashboardSession, env, retryOn429, sql } from "./helpers";

const API_URL = env("API_URL");
const DASHBOARD_URL = env("DASHBOARD_URL");
const options = { auth: { persistSession: false } };
const admin = createClient(API_URL, env("SECRET_KEY"), options);

const users: string[] = [];
function newUser(accepted = true) {
  const email = `summary-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = createOAuthUser(email);
  users.push(id);
  if (accepted) {
    sql(`insert into public.ai_notices (user_id, feature) values ('${id}', 'weekly_summary')`);
  }
  return { id, email };
}
afterAll(() => {
  sql(`delete from auth.users where id = any('{${users.join(",")}}'::uuid[])`);
});

async function signedInClient(email: string) {
  const link = await retryOn429(() => admin.auth.admin.generateLink({ type: "magiclink", email }));
  if (link.error) throw link.error;
  const client = createClient(API_URL, env("PUBLISHABLE_KEY"), options);
  const verified = await retryOn429(() =>
    client.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "magiclink" }),
  );
  if (verified.error) throw verified.error;
  return client;
}

const begin = async (id: string) => {
  const { data, error } = await admin.rpc("begin_weekly_summary", { p_user_id: id });
  if (error) throw error;
  return data[0] as { outcome: string; claim_id: string | null; next_at: string | null };
};
const finish = (id: string, claim: string | null) =>
  admin.rpc("finish_weekly_summary", {
    p_user_id: id,
    p_claim_id: claim,
    p_paragraph: "Focus on graphs.",
    p_model: "model-1",
  });
const count = (table: string, id: string) =>
  Number(sql(`select count(*) from ${table} where user_id = '${id}'`));

describe("weekly summary functions through the API (integration)", () => {
  it("DGN-30 AC9 parallel begins of one user give exactly one claim", async () => {
    for (let round = 0; round < 5; round++) {
      const { id } = newUser();
      const both = await Promise.all([begin(id), begin(id)]);
      expect(both.map((r) => r.outcome).sort()).toEqual(["busy", "ok"]);
    }
  });

  it("DGN-30 DATA-22 begin, finish, a repeated finish, then not due for 7 days", async () => {
    const { id } = newUser();
    const { claim_id: claim } = await begin(id);
    expect((await finish(id, claim)).data).toBe(true);
    expect((await finish(id, claim)).data).toBe(true);
    expect(count("public.diagnosis_summaries", id)).toBe(1);
    const next = await begin(id);
    expect(next.outcome).toBe("not_due");
    expect(Date.parse(next.next_at ?? "") - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);
  });

  it("DGN-31 DGN-36 check says yes, then no once the notice is gone; release leaves no wait", async () => {
    const { id } = newUser();
    const claim = { p_user_id: id, p_claim_id: (await begin(id)).claim_id };
    const check = async () => (await admin.rpc("check_weekly_summary", claim)).data;
    expect(await check()).toBe(true);
    sql(`delete from public.ai_notices where user_id = '${id}'`);
    expect(await check()).toBe(false);
    expect((await admin.rpc("release_weekly_summary", claim)).data).toBe(true);
    expect((await begin(id)).outcome).toBe("notice");
  });

  it("DGN-30 DATA-22 fail makes the next try wait, release does not", async () => {
    const { id } = newUser();
    const claim = async (name: string) =>
      admin.rpc(name, { p_user_id: id, p_claim_id: (await begin(id)).claim_id });
    expect((await claim("release_weekly_summary")).data).toBe(true);
    expect((await claim("fail_weekly_summary")).data).toBe(true);
    expect((await begin(id)).outcome).toBe("retry_wait");
  });

  it("DATA-22 SEC-07 a visitor and a signed-in user cannot call the functions", async () => {
    const { id, email } = newUser();
    const visitor = createClient(API_URL, env("PUBLISHABLE_KEY"), options);
    const signedIn = await signedInClient(email);
    const claim = { p_user_id: id, p_claim_id: id };
    for (const client of [visitor, signedIn]) {
      for (const [name, args] of [
        ["begin_weekly_summary", { p_user_id: id }],
        ["check_weekly_summary", claim],
        ["finish_weekly_summary", { ...claim, p_paragraph: "x", p_model: "m" }],
        ["fail_weekly_summary", claim],
        ["release_weekly_summary", claim],
      ] as const) {
        expect((await client.rpc(name, args)).error?.code, name).toBe("42501");
      }
    }
    expect(count("private.weekly_summary_claims", id)).toBe(0);
  });

  it("DATA-25 the page after a full page of 1,000 rows is empty, not an error", async () => {
    const { id, email } = newUser(false);
    sql(`with s as (
           insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
           select gen_random_uuid(), '${id}', gen_random_uuid(), 'leetcode.com',
             now() - n * interval '1 minute', now() - n * interval '1 minute' + interval '10 seconds'
           from generate_series(1, 1000) as n returning id, user_id, domain)
         insert into public.study_session_problems (session_id, user_id, domain, problem_slug)
         select id, user_id, domain, 'p-' || row_number() over () from s`);
    const client = await signedInClient(email);
    const page = (from: number) =>
      client
        .rpc("get_problem_last_days", { p_tz: "UTC" })
        .order("domain")
        .order("problem_slug")
        .range(from, from + 999);
    const [first, second] = [await page(0), await page(1000)];
    expect(new Set(first.data?.map((r: { problem_slug: string }) => r.problem_slug)).size).toBe(
      1000,
    );
    expect(second).toMatchObject({ error: null, data: [] });
  });
});

describe("weekly summary routes (integration)", () => {
  const post = async (path: string, cookie: string, origin = DASHBOARD_URL, body?: unknown) => {
    const res = await fetch(`${DASHBOARD_URL}${path}`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json() };
  };
  const SUMMARY = "/api/diagnosis/summary";
  const NOTICE = "/api/ai/notice";
  const feature = { feature: "weekly_summary" };
  const accept = { ...feature, provider: "anthropic" };

  it("SEC-08 AUTH-03 no session is 401 and another origin is 403", async () => {
    const { id, email } = newUser(false);
    const { header } = await dashboardSession(email);
    for (const [path, body] of [
      [SUMMARY, undefined],
      [NOTICE, accept],
    ] as const) {
      expect((await post(path, "", DASHBOARD_URL, body)).status, path).toBe(401);
      expect((await post(path, header, "https://evil.example", body)).status, path).toBe(403);
    }
    expect(count("public.ai_notices", id)).toBe(0);
  });

  it("DGN-31 Continue stores the notice once", async () => {
    const { id, email } = newUser(false);
    const { header } = await dashboardSession(email);
    for (let i = 0; i < 2; i++) {
      expect(await post(NOTICE, header, DASHBOARD_URL, accept)).toEqual({
        status: 200,
        body: { accepted: true },
      });
    }
    expect(count("public.ai_notices", id)).toBe(1);
    for (const body of [
      feature,
      { ...accept, feature: "other" },
      { ...accept, provider: "other" },
    ]) {
      expect((await post(NOTICE, header, DASHBOARD_URL, body)).status).toBe(400);
    }
  });

  it("DGN-57 DGN-31 a notice accepted for one provider does not count for another", async () => {
    const { id, email } = newUser(false);
    const { header } = await dashboardSession(email);
    await post(NOTICE, header, DASHBOARD_URL, accept);
    const beginFor = async (provider: string) => {
      const args = { p_user_id: id, p_provider: provider };
      const { data, error } = await admin.rpc("begin_weekly_summary", args);
      if (error) throw error;
      return data[0].outcome as string;
    };
    expect(await beginFor("openai")).toBe("notice");
    await post(NOTICE, header, DASHBOARD_URL, { ...accept, provider: "openai" });
    expect(count("public.ai_notices", id)).toBe(1);
    expect(await beginFor("anthropic")).toBe("notice");
    expect(await beginFor("openai")).toBe("ok");
  });

  it("DGN-29 DGN-40 AC12 with AI off nothing is written, and a stored paragraph still shows", async () => {
    const { id, email } = newUser();
    const { header } = await dashboardSession(email);
    expect(await post(SUMMARY, header)).toEqual({ status: 200, body: { status: "unavailable" } });
    for (const table of [
      "private.weekly_summary_claims",
      "public.diagnosis_summaries",
      "public.ai_calls",
    ]) {
      expect(count(table, id), table).toBe(0);
    }
    sql(`insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
         values ('${id}', 'Focus on graphs.', 'model-1', now() - interval '1 day')`);
    expect((await post(SUMMARY, header)).body).toMatchObject({
      status: "ready",
      paragraph: "Focus on graphs.",
    });
  });

  it("DGN-36 DATA-23 the switch off deletes the notice and the paragraph", async () => {
    const { id, email } = newUser();
    const { header } = await dashboardSession(email);
    sql(`insert into public.diagnosis_summaries (user_id, paragraph, model, created_at)
         values ('${id}', 'Focus on graphs.', 'model-1', now())`);
    const off = async (cookie: string, origin = DASHBOARD_URL) => {
      const res = await fetch(`${DASHBOARD_URL}${NOTICE}`, {
        method: "DELETE",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify(feature),
      });
      return { status: res.status, body: await res.json() };
    };
    expect((await off("")).status).toBe(401);
    expect((await off(header, "https://evil.example")).status).toBe(403);
    expect(count("public.ai_notices", id)).toBe(1);
    for (let i = 0; i < 2; i++) {
      expect(await off(header)).toEqual({ status: 200, body: { accepted: false } });
    }
    expect(count("public.ai_notices", id)).toBe(0);
    expect(count("public.diagnosis_summaries", id)).toBe(0);
    // AI is off in CI: with nothing stored, nothing can be shown.
    expect(await post(SUMMARY, header)).toEqual({ status: 200, body: { status: "unavailable" } });
  });
});
