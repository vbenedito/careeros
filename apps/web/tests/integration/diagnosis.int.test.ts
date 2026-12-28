/**
 * The Diagnosis page against the real local stack and a running dashboard (DASH-19, DGN-46,
 * DGN-56): signed out, and a signed-in user with a saved and imported profile. The catalog is left
 * empty, as every other suite expects it. `DASHBOARD_DIAGNOSIS_OFF_URL` is a server of the same build
 * with the release switch off.
 */
import { describe, expect, it } from "vitest";
import { createOAuthUser, dashboardSession, env, sql } from "./helpers";

const DASHBOARD_URL = env("DASHBOARD_URL");
const OFF_URL = env("DASHBOARD_DIAGNOSIS_OFF_URL");

describe("diagnosis page (integration)", () => {
  it("DASH-19 AUTH-03 a signed-out visitor is sent to sign in", async () => {
    const response = await fetch(`${DASHBOARD_URL}/diagnosis`, { redirect: "manual" });
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/sign-in?next=%2Fdiagnosis");
  });

  it("DASH-19 DGN-25 DGN-46 DGN-56 shows the imported numbers and never the username", async () => {
    const email = `diag-${Date.now()}@example.test`;
    const id = createOAuthUser(email);
    // Every LeetCode username of the integration tests starts with zzlc_ (log canary, AC13).
    const username = `zzlc_diag_${Date.now() % 1_000_000}`;
    sql(`insert into public.leetcode_profiles
           (user_id, username, solved_easy, solved_medium, solved_hard, solved_all, imported_at)
         values ('${id}', '${username}', 30, 20, 10, 60, '2026-12-27T12:00:00Z');
         insert into public.leetcode_topic_counts (user_id, topic_slug, solved)
         values ('${id}', 'array', 40), ('${id}', 'graph', 2)`);
    const { header } = await dashboardSession(email);
    const response = await fetch(`${DASHBOARD_URL}/diagnosis`, {
      headers: { cookie: `${header}; tz=UTC` },
    });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Profile imported Dec 27, 2026");
    expect(html).toContain("40 solved, target 30");
    expect(html).toContain("2 of 15 solved");
    expect(html).toContain("Signs of strength in DSA");
    expect(html).toContain('href="/diagnosis"');
    expect(html).not.toContain(username);
  });
});

describe("diagnosis release switch off (integration)", () => {
  it("DGN-56 a real 404 like an unknown page, no link, no cards, save refused, remove allowed", async () => {
    const email = `diag-off-${Date.now()}@example.test`;
    createOAuthUser(email);
    const { header } = await dashboardSession(email);
    const get = async (path: string) => {
      const res = await fetch(`${OFF_URL}${path}`, {
        headers: { cookie: `${header}; tz=UTC` },
        redirect: "manual",
      });
      return { status: res.status, html: await res.text() };
    };

    const unknown = await get("/no-such-page");
    const hidden = await get("/diagnosis");
    expect([unknown.status, hidden.status]).toEqual([404, 404]);
    expect(hidden.html).not.toContain("Loading your diagnosis");

    const dashboard = await get("/dashboard");
    expect(dashboard.status).toBe(200);
    expect(dashboard.html).not.toContain('href="/diagnosis"');
    const settings = await get("/settings");
    expect(settings.status).toBe(200);
    expect(settings.html).not.toContain('id="leetcode"');
    expect(settings.html).not.toContain('id="diagnosis-goal"');

    const send = (method: string, body?: unknown) =>
      fetch(`${OFF_URL}/api/settings/leetcode`, {
        method,
        headers: { cookie: header, origin: OFF_URL },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    expect((await send("PUT", { username: "zzlc_off" })).status).toBe(404);
    expect((await send("DELETE")).status).toBe(200);
  });
});
