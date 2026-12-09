/**
 * The admin page guard against the running dashboard (ADM-02..04, acceptance 1). CI runs the server with a canary
 * OPS_LEDGER_TOKEN and points its GitHub reads at scripts/ci/github-stub.ts (invented data, TEST-01), which accepts
 * only that token, so the admin page shows the stub's sessions. "Ledger unavailable (HTTP 401)" is covered by the
 * unit tests (github.test.ts, repo.test.ts).
 */
import { describe, expect, it } from "vitest";
import { createOAuthUser, dashboardSession, env, sql } from "./helpers";

const DASHBOARD_URL = env("DASHBOARD_URL");
const get = (path: string, cookie?: string) =>
  fetch(`${DASHBOARD_URL}${path}`, { redirect: "manual", headers: cookie ? { cookie } : {} });

/** The body with this response's CSP nonce masked, so two renders can be compared. */
async function body(res: Response): Promise<string> {
  const nonce = /'nonce-([^']+)'/.exec(res.headers.get("content-security-policy") ?? "")?.[1];
  const text = await res.text();
  return nonce ? text.replaceAll(nonce, "NONCE") : text;
}

/**
 * The body in a form two renders of the same 404 can be compared in. React streams the flight
 * data (`self.__next_f.push`) in chunks whose boundaries and order follow timing (a signed-in
 * request waits for the database, a signed-out one does not), so the chunks are joined and their
 * rows sorted. That is per-request noise, not per-user state: the rows themselves must be equal.
 */
function comparable(text: string): string {
  const flight =
    /<script nonce="NONCE">self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)<\/script>/g;
  const rows = [...text.matchAll(flight)]
    .map((m) => m[1] ?? "")
    .join("")
    .split("\\n")
    .filter(Boolean)
    .sort();
  return `${text.replace(flight, "")}\n${rows.join("\n")}`;
}

/** Fails with the first differing position and 80 characters around it, not the whole page. */
function expectSame(actual: string, expected: string) {
  if (actual === expected) return;
  let i = 0;
  while (i < actual.length && actual[i] === expected[i]) i++;
  const around = (t: string) => t.slice(Math.max(0, i - 80), i + 80);
  throw new Error(
    `bodies differ at ${i}:\n  actual:   ${around(actual)}\n  expected: ${around(expected)}`,
  );
}

describe("admin page (integration)", () => {
  it("ADM-02 acceptance 1: signed out, not admin, admin answer 404, 404, 200", async () => {
    const stamp = Date.now();
    createOAuthUser(`admin-no-${stamp}@example.test`);
    const plain = await dashboardSession(`admin-no-${stamp}@example.test`);
    const adminId = createOAuthUser(`admin-yes-${stamp}@example.test`);
    // Seeded like the owner does it: by hand, with SQL (ADM-01).
    sql(`insert into public.admins (user_id) values ('${adminId}')`);
    const admin = await dashboardSession(`admin-yes-${stamp}@example.test`);

    const signedOut = await get("/admin");
    expect(signedOut.status).toBe(404);
    expect(signedOut.headers.get("location")).toBeNull();
    const notAdmin = await get("/admin", plain.header);
    expect(notAdmin.status).toBe(404);
    const allowed = await get("/admin", admin.header);
    expect(allowed.status).toBe(200);
    const html = await allowed.text();
    expect(html).toContain("<h1");
    // RDS-30, RDS-32: the Overview tab, the freshness line under the title, the rail with the tabs.
    expect(html).toContain("Admin overview");
    expect(html).toContain("GitHub data is up to 10 minutes old.");
    for (const tab of ["/admin/posts", "/admin/engineering", "/admin/cost", "/admin/docs"])
      expect(html).toContain(`href="${tab}"`);
    // RDS-31: the zones; the published fixture post from the same stub is a posted video with its
    // link (ADM-21); the scheduled 2030 post is not.
    for (const zone of [
      "Today",
      "Pipeline, all posts",
      "Next 7 days",
      "Posted videos",
      "Performance",
    ])
      expect(html).toContain(`>${zone}</h2>`);
    expect(html).not.toContain("Posts unavailable");
    expect(html).toContain("Fixture live post");
    expect(html).not.toContain("Fixture next post");
    expect(html).toContain('href="https://example.test/p/fixture-live"');
    // The ledger panels moved to their tabs: the Overview does not read the ledger.
    expect(html).not.toContain("Second fixture session");
    const canary = process.env.OPS_LEDGER_TOKEN;
    if (canary) expect(html).not.toContain(canary);
    expect(html).toContain('name="robots" content="noindex, nofollow"');

    // The 404 is the not-found page of an unknown path: same status, same noindex, same content.
    // Next.js renders a 404 thrown by a matched route as an error shell that shows the same
    // app/not-found.tsx on the client, so the bytes of /does-not-exist (a signed-out unknown path
    // goes to sign-in, AUTH-03, so the signed-in one is the reference) differ from it. What must
    // not differ is signed out versus not admin: nothing tells "not signed in" from "not admin".
    const unknown = await get("/does-not-exist", plain.header);
    expect(unknown.status).toBe(404);
    const unknownBody = await body(unknown);
    const signedOutBody = await body(signedOut);
    expectSame(comparable(await body(notAdmin)), comparable(signedOutBody));
    for (const text of [signedOutBody, unknownBody]) {
      expect(text).toContain("Page not found");
      expect(text).toContain('name="robots" content="noindex, nofollow"');
    }

    // RDS-30: every tab is guarded, 404 for everyone else and noindex for the admin; a path under
    // /admin that is no tab is a 404 for the admin too.
    for (const tab of ["posts", "engineering", "cost", "docs"]) {
      expect((await get(`/admin/${tab}`)).status, tab).toBe(404);
      expect((await get(`/admin/${tab}`, plain.header)).status, tab).toBe(404);
      const page = await get(`/admin/${tab}`, admin.header);
      expect(page.status, tab).toBe(200);
      const text = await page.text();
      expect(text, tab).toContain('name="robots" content="noindex, nofollow"');
      expect(text, tab).toContain("GitHub data is up to 10 minutes old.");
      const canaryToken = process.env.OPS_LEDGER_TOKEN;
      if (canaryToken) expect(text, tab).not.toContain(canaryToken);
      // The tabs of the ledger show the stub's data (ADM-08): the token reached GitHub as Bearer.
      for (const down of ["Ledger unavailable", "GitHub unavailable", "Posts unavailable"])
        expect(text, tab).not.toContain(down);
      if (tab === "engineering") expect(text).toContain("Second fixture session");
      if (tab === "posts") {
        // RDS-40, RDS-41: the stub's open record PRs are in Upcoming; the bad record is named.
        for (const title of [
          "Fixture open PR post",
          "Fixture held PR post",
          "Fixture pending PR post",
        ])
          expect(text, title).toContain(title);
        expect(text).toMatch(
          /Skipped invalid file: PR #8104 posts\/\d{4}\/\d{4}-\d{2}-\d{2}-fixture-bad-pr\.json/,
        );
        expect(text).not.toContain("Open pull requests unavailable");
      }
    }

    // RDS-42, RDS-43: the post view of an open PR (all steps), a held PR, and a merged post.
    const day = (offset: number) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(Date.now() + offset * 86_400_000));
    const view = async (query: string) => {
      const res = await get(`/admin/posts?${query}`, admin.header);
      expect(res.status, query).toBe(200);
      const text = await res.text();
      for (const token of [process.env.OPS_LEDGER_TOKEN, process.env.OPS_POSTS_WRITE_TOKEN])
        if (token) expect(text, query).not.toContain(token);
      return text;
    };
    const open = await view(`show=upcoming&post=${day(3)}-fixture-open-pr`);
    // RDS-50: an open PR before the auto-merge time is the editor (CI sets the write token).
    for (const word of ["<form", "Save changes", "Stop this post", "Post this video on Instagram"])
      expect(open, word).toContain(word);
    for (const word of ["Pipeline steps", "PR opened", "Passed", "Approved", "Open PR on GitHub"])
      expect(open, word).toContain(word);
    expect(open).toContain("https://github.com/vbenedito/careeros-ops/pull/8101");
    expect(open).not.toContain("This post is merged");
    const held = await view(`show=upcoming&post=${day(4)}-fixture-held-pr`);
    expect(held).toContain("Stopped (hold)");
    expect(held).not.toContain("<form");
    expect(held).not.toContain("Stop this post");
    const pending = await view(`show=upcoming&post=${day(5)}-fixture-pending-pr`);
    expect(pending).toContain("Pending");
    expect(pending).toContain("Waiting");
    const merged = await view("show=all&post=2030-01-02-fixture-live");
    expect(merged).toContain("This post is merged. Change it on GitHub.");
    expect(merged).not.toContain("Open PR on GitHub");
    expect(merged).not.toContain("<form");
    expect(merged).not.toContain("<input");
    // An unknown stem and unknown parameters select nothing and still answer 200.
    expect(await view("show=nope&post=2030-01-01-not-here")).toContain("Select a post");
    expect((await get("/admin/anything", plain.header)).status).toBe(404);
    expect((await get("/admin/anything", admin.header)).status).toBe(404);
    expect((await get("/admin", plain.header)).status).toBe(404);
    expect((await get("/admin", admin.header)).status).toBe(200);
  });

  it("RDS-52 RDS-54 acceptance 5: the two post actions against the stubbed GitHub", async () => {
    const STUB = "http://127.0.0.1:4010";
    const OPS = `${STUB}/repos/vbenedito/careeros-ops`;
    const ledger = { authorization: `Bearer ${env("OPS_LEDGER_TOKEN")}` };
    const stamp = Date.now();
    createOAuthUser(`admin-w-no-${stamp}@example.test`);
    const plain = await dashboardSession(`admin-w-no-${stamp}@example.test`);
    const adminId = createOAuthUser(`admin-w-yes-${stamp}@example.test`);
    sql(`insert into public.admins (user_id) values ('${adminId}')`);
    const admin = await dashboardSession(`admin-w-yes-${stamp}@example.test`);
    const writes = async () => (await (await fetch(`${STUB}/__stub/writes`)).json()) as unknown[];
    await fetch(`${STUB}/__stub/reset`, { method: "POST" });

    try {
      const pull = (await (await fetch(`${OPS}/pulls/8101`, { headers: ledger })).json()) as {
        title: string;
        head: { sha: string };
      };
      const stem = pull.title.replace("post: ", "");
      const files = (await (
        await fetch(`${OPS}/pulls/8101/files`, { headers: ledger })
      ).json()) as {
        sha: string;
      }[];
      const loaded = { pr: 8101, headSha: pull.head.sha, blobSha: files[0]?.sha };
      const send = (
        action: "save" | "hold",
        body: unknown,
        cookie: string | undefined,
        origin = DASHBOARD_URL,
      ) =>
        fetch(`${DASHBOARD_URL}/admin/posts/${stem}/${action}`, {
          method: "POST",
          redirect: "manual",
          headers: {
            "content-type": "application/json",
            origin,
            "sec-fetch-site": "same-origin",
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify(body),
        });
      const edit = (caption: string, headSha = loaded.headSha) => ({
        ...loaded,
        headSha,
        platforms: { instagram: { caption } },
      });

      // ADM-02: signed out and not admin get the 404; SEC-08: another origin is refused.
      expect((await send("save", edit("x"), undefined)).status).toBe(404);
      expect((await send("save", edit("x"), plain.header)).status).toBe(404);
      expect((await send("hold", { pr: 8101, headSha: loaded.headSha }, plain.header)).status).toBe(
        404,
      );
      expect((await send("save", edit("x"), admin.header, "https://evil.example")).status).toBe(
        403,
      );
      // A stale head: 409, nothing written. An empty caption: 422, nothing written.
      const stale = await send("save", edit("New", "0".repeat(40)), admin.header);
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({
        message: "This post changed on GitHub. Reload to see the new version.",
      });
      expect((await send("save", edit("   "), admin.header)).status).toBe(422);
      expect(await writes()).toEqual([]);

      // A valid save: one file committed to the PR branch, nothing else.
      const saved = await send("save", edit("A caption edited in the admin"), admin.header);
      expect(saved.status).toBe(200);
      expect(await saved.json()).toMatchObject({ ok: true });
      expect(await writes()).toEqual([
        {
          method: "PUT",
          path: expect.stringMatching(new RegExp(`/contents/posts/\\d{4}/${stem}\\.json$`)),
        },
      ]);
      // RDS-53: the page shows the new text and asks for a new review.
      const page = await (
        await get(`/admin/posts?show=upcoming&post=${stem}`, admin.header)
      ).text();
      expect(page).toContain("A caption edited in the admin");
      expect(page).toContain("Needed again");

      // Stop this post: one label on the PR (the head moved with the save, so re-read it).
      const after = (await (await fetch(`${OPS}/pulls/8101`, { headers: ledger })).json()) as {
        head: { sha: string };
      };
      const held = await send("hold", { pr: 8101, headSha: after.head.sha }, admin.header);
      expect(held.status).toBe(200);
      expect((await writes()).slice(1)).toEqual([
        { method: "POST", path: "/repos/vbenedito/careeros-ops/issues/8101/labels" },
      ]);
    } finally {
      await fetch(`${STUB}/__stub/reset`, { method: "POST" });
    }
  });

  it("ADM-03 /admin is not in the sitemap and not linked from the signed-in pages", async () => {
    expect(await (await get("/sitemap.xml")).text()).not.toContain("/admin");
    const email = `admin-links-${Date.now()}@example.test`;
    createOAuthUser(email);
    const { header } = await dashboardSession(email);
    for (const path of ["/dashboard", "/settings"]) {
      expect(await (await get(path, header)).text(), path).not.toMatch(/href="\/admin/);
    }
  });
});
