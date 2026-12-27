/**
 * Settings against the real local stack: tracked-site CRUD (DASH-12), sign out of all devices
 * (AUTH-12a) and account deletion (DASH-14, DATA-12, AUTH-13, SEC-14).
 */
import { DATA } from "@careeros/shared";
import { describe, expect, it } from "vitest";
import { afterDeleteRequest } from "../../lib/settings/account";
import { createOAuthUser, dashboardSession, env, sql } from "./helpers";

const DASHBOARD_URL = env("DASHBOARD_URL");

async function signedInUser(label: string, options: Parameters<typeof dashboardSession>[1] = {}) {
  const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const id = createOAuthUser(email);
  return { id, email, cookie: (await dashboardSession(email, options)).header };
}

const call = (path: string, cookie: string, init: RequestInit = {}, origin = DASHBOARD_URL) =>
  fetch(`${DASHBOARD_URL}${path}`, {
    redirect: "manual",
    ...init,
    headers: { cookie, origin, ...(init.headers as Record<string, string>) },
  });

const addSite = (cookie: string, domain: unknown, origin?: string) =>
  call(
    "/api/sites",
    cookie,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ domain }),
    },
    origin,
  );

const form = (fields: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields).toString(),
});

describe("settings (integration)", () => {
  it("PSR-12 PSR-13 PSR-16 PSR-25 DASH-16 add and remove a problem site through the API", async () => {
    const { cookie } = await signedInUser("problem-rules");
    const post = (body: unknown, origin?: string) =>
      call(
        "/api/settings/problem-rules",
        cookie,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        origin,
      );
    const rule = {
      domain: "hellointerview.com",
      prefix: ["practice", "system-design"],
      kind: "id",
      label: "System design",
      confirmedProblemId: true,
    };
    // The site must be one of the user's tracked sites first (PSR-05).
    expect((await post(rule)).status).toBe(400);
    expect((await addSite(cookie, "hellointerview.com")).status).toBe(201);
    // PSR-25: no confirmation, no rule.
    expect((await post({ ...rule, confirmedProblemId: false })).status).toBe(400);
    // The built-in sites take no rule (PSR-04).
    expect((await addSite(cookie, "leetcode.com")).status).toBe(201);
    expect((await post({ ...rule, domain: "leetcode.com" })).status).toBe(400);

    const added = await post(rule);
    expect(added.status).toBe(201);
    const { id } = await added.json();
    expect((await post(rule)).status).toBe(409);

    const html = await (await call("/settings", cookie)).text();
    expect(html).toContain("System design");
    expect(html).toContain("Problem sites");

    const removed = await call(`/api/settings/problem-rules/${id}`, cookie, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deleteHistory: false }),
    });
    expect(removed.status).toBe(200);
    // Already removed: the same answer as a rule that is not the caller's (PSR-22).
    const again = await call(`/api/settings/problem-rules/${id}`, cookie, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deleteHistory: false }),
    });
    expect(again.status).toBe(404);
  });

  it("DGN-49 DATA-13 SEC-08 set the diagnosis goal through the API", async () => {
    const { id, cookie } = await signedInUser("goal");
    const put = (goal: unknown, origin?: string) =>
      call(
        "/api/settings/diagnosis-goal",
        cookie,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ goal }),
        },
        origin,
      );
    const stored = () =>
      sql(`select diagnosis_goal, track_problems from public.account_settings
           where user_id = '${id}'`);
    expect((await put(50, "https://evil.example")).status).toBe(403);
    expect((await put(101)).status).toBe(400);
    expect(stored()).toBe("");
    const res = await put(50);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ goal: 50 });
    expect(stored()).toBe("50|f");
  });

  it("DASH-12 add (normalized, idempotent), list on the page, remove", async () => {
    const { id, cookie } = await signedInUser("sites");
    const added = await addSite(cookie, "https://www.LeetCode.com/problems/two-sum");
    expect(added.status).toBe(201);
    expect(added.headers.get("cache-control")).toBe("no-store");
    const site = await added.json();
    expect(site).toEqual({ id: expect.any(String), domain: "leetcode.com" });

    const again = await addSite(cookie, "leetcode.com");
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(site);

    const html = await (await call("/settings", cookie)).text();
    expect(html).toContain('data-testid="site-list"');
    expect(html).toContain("leetcode.com");

    const removed = await call(`/api/sites/${site.id}`, cookie, { method: "DELETE" });
    expect(removed.status).toBe(200);
    expect(sql(`select count(*) from public.tracked_domains where user_id = '${id}'`)).toBe("0");
    // Idempotent: removing it again still succeeds.
    expect((await call(`/api/sites/${site.id}`, cookie, { method: "DELETE" })).status).toBe(200);
  });

  it("DASH-12 invalid input is rejected with a code", async () => {
    const { cookie } = await signedInUser("invalid");
    for (const domain of ["", "com", "not a site", "a@b.com", 42]) {
      const res = await addSite(cookie, domain);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "INVALID_DOMAIN" });
    }
  });

  it("DATA-01 ENT-08 the 13th site is refused with LIMIT_REACHED, limit and plan", async () => {
    const { id, cookie } = await signedInUser("limit");
    sql(`insert into public.tracked_domains (user_id, domain)
         select '${id}', 'site' || g || '.com' from generate_series(1, ${DATA.MAX_TRACKED_DOMAINS}) g`);
    const res = await addSite(cookie, "one-more.com");
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: "LIMIT_REACHED",
      limit: DATA.MAX_TRACKED_DOMAINS,
      plan: "free",
    });
  });

  it("DATA-04 a user cannot remove another user's site", async () => {
    const owner = await signedInUser("owner");
    const other = await signedInUser("other");
    const site = await (await addSite(owner.cookie, "neetcode.io")).json();
    expect((await call(`/api/sites/${site.id}`, other.cookie, { method: "DELETE" })).status).toBe(
      200,
    );
    expect(sql(`select count(*) from public.tracked_domains where id = '${site.id}'`)).toBe("1");
  });

  it("SEC-08 site changes from a foreign origin are refused; no session is 401", async () => {
    const { cookie } = await signedInUser("csrf");
    expect((await addSite(cookie, "leetcode.com", "https://evil.example")).status).toBe(403);
    const anonymous = await fetch(`${DASHBOARD_URL}/api/sites`, {
      method: "POST",
      headers: { origin: DASHBOARD_URL },
      body: "{}",
    });
    expect(anonymous.status).toBe(401);
  });

  it("AUTH-03 an expired session on Delete account gets the API's JSON 401, which Settings turns into sign-in (#78)", async () => {
    const res = await call("/api/account/delete", "sb-expired=1", form({ confirm: "DELETE" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "NOT_AUTHENTICATED" });
    expect(afterDeleteRequest(res)).toBe("/sign-in?next=%2Fsettings%23delete-account");
  });

  it("AUTH-12a sign out of all devices revokes every session of the user", async () => {
    const { id, email, cookie } = await signedInUser("global");
    await dashboardSession(email); // a second device (e.g. the extension)
    expect(Number(sql(`select count(*) from auth.sessions where user_id = '${id}'`))).toBe(2);
    const res = await call("/auth/sign-out", cookie, form({ scope: "global" }));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/sign-in");
    expect(sql(`select count(*) from auth.sessions where user_id = '${id}'`)).toBe("0");
  });

  it("AUTH-04 plain sign out keeps the other sessions", async () => {
    const { id, email, cookie } = await signedInUser("local");
    await dashboardSession(email);
    await call("/auth/sign-out", cookie, form({}));
    expect(sql(`select count(*) from auth.sessions where user_id = '${id}'`)).toBe("1");
  });

  it("DASH-14 DATA-12 SEC-14 deleting the account removes the user and all data", async () => {
    const { id, cookie } = await signedInUser("delete", { oauth: true });
    await addSite(cookie, "leetcode.com");
    sql(`insert into public.study_sessions (id, user_id, device_id, domain, started_at, ended_at)
         values (gen_random_uuid(), '${id}', gen_random_uuid(), 'leetcode.com',
                 now() - interval '1 hour', now() - interval '30 minutes')`);

    // Signed in just now (AUTH-14): Settings offers deletion directly.
    expect(await (await call("/settings", cookie)).text()).not.toContain("Sign in again with");

    // Without the typed confirmation nothing happens.
    const unconfirmed = await call("/api/account/delete", cookie, form({ confirm: "delete" }));
    expect(unconfirmed.status).toBe(303);
    expect(unconfirmed.headers.get("location")).toContain("/settings?error=delete");
    expect(sql(`select count(*) from auth.users where id = '${id}'`)).toBe("1");

    const res = await call("/api/account/delete", cookie, form({ confirm: "DELETE" }));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/sign-in");
    expect(res.headers.getSetCookie().some((c) => /sb-.*-auth-token/.test(c))).toBe(true);
    expect(
      sql(`select (select count(*) from auth.users where id = '${id}')
                + (select count(*) from public.tracked_domains where user_id = '${id}')
                + (select count(*) from public.study_sessions where user_id = '${id}')
                + (select count(*) from auth.sessions where user_id = '${id}')`),
    ).toBe("0");
  });

  it("AUTH-14 a sign-in older than 10 minutes cannot delete the account; Settings asks again", async () => {
    const { id, cookie } = await signedInUser("stale", { oauth: true, signedInMinutesAgo: 11 });

    const page = await (await call("/settings", cookie)).text();
    expect(page).toContain("Sign in again with GitHub");
    expect(page).toContain('action="/auth/sign-in"');

    const res = await call("/api/account/delete", cookie, form({ confirm: "DELETE" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain("/settings?error=reauth");
    expect(sql(`select count(*) from auth.users where id = '${id}'`)).toBe("1");

    const asked = await (await call("/settings?error=reauth", cookie)).text();
    expect(asked).toContain("more than 10 minutes ago");
  });

  it("AUTH-14 a fresh non-OAuth sign-in (e.g. an extension-link token) cannot delete", async () => {
    // A stolen session can mint and redeem /api/extension/link tokens: that gives a fresh `otp`
    // entry, never an `oauth` one.
    const { id, cookie } = await signedInUser("otp-only");
    const res = await call("/api/account/delete", cookie, form({ confirm: "DELETE" }));
    expect(res.headers.get("location")).toContain("/settings?error=reauth");
    expect(sql(`select count(*) from auth.users where id = '${id}'`)).toBe("1");
  });

  it("DASH-14 account deletion from a foreign origin is refused", async () => {
    const { id, cookie } = await signedInUser("delete-csrf");
    const res = await call(
      "/api/account/delete",
      cookie,
      form({ confirm: "DELETE" }),
      "https://evil.example",
    );
    expect(res.status).toBe(403);
    expect(sql(`select count(*) from auth.users where id = '${id}'`)).toBe("1");
  });
});
