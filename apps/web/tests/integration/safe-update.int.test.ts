/**
 * #387: Supabase loads `safeupdate` for API connections, which refuses an UPDATE or DELETE without
 * WHERE, inside functions too. pgTAP connects as `postgres`, without the library and without the
 * right to load it. Here psql signs in as `authenticator`, the role PostgREST uses, so the server
 * loads what it loads for the API. Everything runs in one transaction that is rolled back: the
 * import slot and the pause belong to the whole service, and other test files run at the same time.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOAuthUser, env, sql } from "./helpers";

/** Runs statements like an API request would; psql stops at the first error and prints its code. */
function asApi(statements: string): { ok: boolean; output: string } {
  // The local stack's well-known development password (not a secret).
  const url = "postgresql://authenticator:postgres@127.0.0.1:5432/postgres";
  const flags = ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"];
  try {
    const args = ["exec", "-i", env("DB_CONTAINER"), "psql", url, ...flags];
    const output = execFileSync("docker", args, {
      input: `begin;\n${statements}\nrollback;`,
      encoding: "utf8",
      stdio: "pipe",
    });
    return { ok: true, output };
  } catch (error) {
    return { ok: false, output: String((error as { stderr?: unknown }).stderr) };
  }
}

const email = `safe-update-${randomUUID()}@example.test`;
let userId: string;

beforeAll(() => {
  userId = createOAuthUser(email);
});
afterAll(() => {
  sql(`delete from auth.users where id = '${userId}'`);
});

/** Saves a username, starts an import and leaves its claim in the psql variable `claim`. */
const started = () => `
  set local role authenticated;
  select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true) \\g /dev/null
  select public.save_leetcode_username('first') \\g /dev/null
  reset role;
  set local role service_role;
  select outcome, claim_id as claim from public.begin_leetcode_import('${userId}') \\gset
  \\echo begin :outcome`;

describe("database functions on an API connection (#387)", () => {
  it("DATA-20 the connection refuses an UPDATE without WHERE, as the API does", () => {
    const { ok, output } = asApi("create temp table t (x int); update t set x = 1;");
    expect(ok).toBe(false);
    expect(output).toContain("21000");
  });

  it("DATA-20 DGN-10 an import can begin and finish", () => {
    const { ok, output } = asApi(`${started()}
      select 'finish', public.finish_leetcode_import('${userId}', :'claim', 1, 1, 1, 3,
        '[{"topic_slug":"array","solved":1,"last_accepted_at":null}]');`);
    expect(output).toBe("begin ok\nfinish|t\n");
    expect(ok).toBe(true);
  });

  it("DATA-20 DGN-08 a blocked import can fail and pause the service", () => {
    const { ok, output } = asApi(`${started()}
      select 'fail', public.fail_leetcode_import('${userId}', :'claim', true);
      select outcome from public.begin_leetcode_import('${userId}');`);
    expect(output).toBe("begin ok\nfail|t\npaused\n");
    expect(ok).toBe(true);
  });

  it.each([
    ["check", "public.check_weekly_summary(:'u', :'claim')", "busy"],
    ["finish", "public.finish_weekly_summary(:'u', :'claim', 'Focus.', 'model-1')", "not_due"],
    ["fail", "public.fail_weekly_summary(:'u', :'claim')", "retry_wait"],
    ["release", "public.release_weekly_summary(:'u', :'claim')", "ok"],
  ])("DATA-22 DGN-30 a weekly summary can begin and %s", (name, call, next) => {
    const { ok, output } = asApi(`\\set u ${userId}
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true) \\g /dev/null
      select public.accept_ai_notice('weekly_summary') \\g /dev/null
      reset role;
      set local role service_role;
      select outcome, claim_id as claim from public.begin_weekly_summary(:'u') \\gset
      \\echo begin :outcome
      select '${name}', ${call};
      select outcome from public.begin_weekly_summary(:'u');`);
    expect(output).toBe(`begin ok\n${name}|t\n${next}\n`);
    expect(ok).toBe(true);
  });

  it("DATA-13 DGN-49 the goal can be set twice", () => {
    const { ok, output } = asApi(`set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true) \\g /dev/null
      select public.set_diagnosis_goal(20);
      select public.set_diagnosis_goal(40);
      select diagnosis_goal from public.account_settings;`);
    expect(output.trim()).toBe("40");
    expect(ok).toBe(true);
  });

  it("DATA-20 DGN-03 DGN-36 the user's own writes work", () => {
    const { ok, output } = asApi(`${started()}
      reset role;
      set local role authenticated;
      select public.save_leetcode_username('second');
      select public.accept_ai_notice('weekly_summary');
      select public.turn_off_weekly_summary();
      select public.remove_leetcode_username();`);
    expect(output.trim()).toBe("begin ok");
    expect(ok).toBe(true);
  });
});
