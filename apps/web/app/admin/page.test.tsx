import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "test-token-not-real";
const guard = vi.hoisted(() => ({ order: [] as string[], allowed: true }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/admin/guard", () => ({
  requireAdmin: async () => {
    guard.order.push("guard");
    if (!guard.allowed) throw new Error("NEXT_NOT_FOUND");
  },
}));
const load = vi.hoisted(() => ({ result: null as unknown }));
vi.mock("@/lib/admin/ledger", () => ({
  loadLedger: async () => {
    guard.order.push("ledger");
    return load.result;
  },
}));

const repo = vi.hoisted(() => ({ result: { status: "unavailable", httpStatus: null } as unknown }));
const workflows = vi.hoisted(() => ({ result: { status: "unavailable" } as unknown }));
vi.mock("@/lib/admin/workflows", () => ({
  loadWorkflows: async () => {
    guard.order.push("workflows");
    return workflows.result;
  },
}));

const posts = vi.hoisted(() => ({ result: { status: "ok", posts: [], invalid: [] } as unknown }));
vi.mock("@/lib/admin/posts", () => ({
  loadPosts: async () => {
    guard.order.push("posts");
    return posts.result;
  },
}));

const recordPrs = vi.hoisted(() => ({
  result: { status: "unavailable", httpStatus: null } as unknown,
}));
vi.mock("@/lib/admin/record-prs", () => ({
  loadRecordPrs: async () => {
    guard.order.push("record-prs");
    return recordPrs.result;
  },
}));

vi.mock("@/lib/admin/repo", () => ({
  loadRepo: async () => {
    guard.order.push("repo");
    return repo.result;
  },
}));

import { SidebarProvider } from "@/components/ui/sidebar";
import { TWO_SESSIONS } from "@/lib/admin/fixtures";
import { WORKFLOWS } from "@/lib/admin/health-view";
import AdminCostPage from "./cost/page";
import AdminDocsPage from "./docs/page";
import AdminEngineeringPage from "./engineering/page";
import AdminOverviewPage from "./page";
import AdminPostsPage from "./posts/page";

beforeEach(() => {
  guard.order = [];
  guard.allowed = true;
  repo.result = { status: "unavailable", httpStatus: null };
  posts.result = { status: "ok", posts: [], invalid: [] };
  workflows.result = { status: "unavailable" };
  recordPrs.result = { status: "unavailable", httpStatus: null };
  vi.stubEnv("OPS_LEDGER_TOKEN", TOKEN);
});

/** Everything a client could receive: the element tree with its props. */
const serialized = (node: ReactNode) =>
  JSON.stringify(node, (_k, v) => (isValidElement(v) || typeof v !== "function" ? v : "[fn]"));

/** The top bar's menu button needs the provider the layout supplies. */
const html = (node: ReactNode) =>
  renderToStaticMarkup(<SidebarProvider>{node}</SidebarProvider>).replaceAll("<!-- -->", "");

const PAGES = [
  ["overview", AdminOverviewPage, ["posts", "workflows", "record-prs"]],
  ["posts", AdminPostsPage, ["posts", "record-prs"]],
  ["engineering", AdminEngineeringPage, ["ledger", "repo"]],
  ["cost", AdminCostPage, ["ledger"]],
  ["docs", AdminDocsPage, ["ledger"]],
] as const;

describe("admin tabs (RDS-30, ADM-02, ADM-16)", () => {
  for (const [name, Page, loads] of PAGES) {
    it(`ADM-02 RDS-30 ${name}: the guard runs first, a refusal reads nothing, only what the tab needs is loaded`, async () => {
      load.result = { status: "ok", sessions: [], invalid: [] };
      await Page();
      // ADM-16: each tab loads its own sources, never the ones of another tab.
      expect(guard.order).toEqual(["guard", ...loads]);
      guard.order = [];
      guard.allowed = false;
      await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
      expect(guard.order).toEqual(["guard"]);
    });

    it(`RDS-32 ${name}: the freshness line sits under the h1`, async () => {
      load.result = { status: "ok", sessions: [], invalid: [] };
      const markup = html(await Page());
      expect(markup.indexOf("<h1")).toBeGreaterThan(-1);
      expect(markup.indexOf("<h1")).toBeLessThan(
        markup.indexOf("GitHub data is up to 10 minutes old."),
      );
    });
  }

  it("ADM-08 ADM-09 the token is never in the props or markup; no form (ADM-04)", async () => {
    load.result = {
      status: "ok",
      invalid: ["2030/bad.json"],
      sessions: [
        {
          schema: 1,
          session: "2030-01-02-a",
          date: "2030-01-02",
          goal: "fixture",
          corrects: null,
          main: { tokens: 10, measure: "measured" },
          agents: [],
        },
      ],
    };
    for (const [, Page] of PAGES) {
      const page = await Page();
      expect(serialized(page)).not.toContain(TOKEN);
      const markup = html(page);
      expect(markup).not.toContain(TOKEN);
      expect(markup).not.toContain("<form");
    }
    const engineering = html(await AdminEngineeringPage());
    expect(engineering).toContain("2030/bad.json");
    expect(engineering).toContain("measured");
  });

  it("ADM-08 unavailable ledger: each ledger tab says so with the HTTP status only", async () => {
    for (const Page of [AdminEngineeringPage, AdminCostPage, AdminDocsPage]) {
      load.result = { status: "unavailable", httpStatus: 401 };
      expect(html(await Page())).toContain("Ledger unavailable (HTTP 401)");
      load.result = { status: "unavailable", httpStatus: null };
      const markup = html(await Page());
      expect(markup).toContain("Ledger unavailable");
      expect(markup).not.toContain("HTTP");
      expect(markup).not.toContain(TOKEN);
    }
  });

  it("ADM-11 ADM-12 ADM-19 ADM-09 the Engineering tab holds Progress, Skills, Reviews and Sessions; GitHub down leaves the ledger panels", async () => {
    load.result = { status: "ok", sessions: TWO_SESSIONS, invalid: [] };
    repo.result = { status: "unavailable", httpStatus: 403 };
    const markup = html(await AdminEngineeringPage());
    const order = ["v1 progress", "Skills used", "Reviews", "Sessions"].map((t) =>
      markup.indexOf(`>${t}</h2>`),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(markup).toContain("GitHub unavailable (HTTP 403)");
    expect(markup).toContain("Merge state unavailable (HTTP 403)");
    expect(markup).toContain("#90");
    for (const label of ["Details: skills", "Details: reviews", "Details: sessions"])
      expect(markup).toContain(label);
    // Panels of other tabs are not here.
    for (const other of ["Agent cost", "Production health", "Docs Claude sees"])
      expect(markup).not.toContain(`>${other}</h2>`);
  });

  it("ADM-12 with GitHub up the progress panel and merge states come from it", async () => {
    load.result = { status: "ok", sessions: TWO_SESSIONS, invalid: [] };
    repo.result = {
      status: "ok",
      issues: [{ number: 12, title: "Fixture open issue", state: "open", labels: ["v1"] }],
      prs: [
        {
          number: 90,
          state: "closed",
          draft: false,
          merged: true,
          body: "",
          headSha: "c".repeat(40),
        },
      ],
      checks: {},
      checksUnknown: [],
    };
    const markup = html(await AdminEngineeringPage());
    expect(markup).toContain("Fixture open issue");
    expect(markup).toContain("Merged");
  });

  it("ADM-10 ADM-10a the Cost tab holds the cost panel and its Details", async () => {
    load.result = { status: "ok", sessions: TWO_SESSIONS, invalid: [] };
    const markup = html(await AdminCostPage());
    expect(markup).toContain(">Agent cost</h2>");
    expect(markup).toContain("Details: tokens per day");
    expect(markup).not.toContain(">Reviews</h2>");
  });

  it("ADM-13 ADM-15 the Docs tab holds the docs map and the diagram, also without a ledger", async () => {
    load.result = { status: "ok", sessions: TWO_SESSIONS, invalid: [] };
    let markup = html(await AdminDocsPage());
    expect(markup).toContain("Docs Claude sees");
    expect(markup).toContain("How it connects");
    expect(markup).toContain("Details: docs Claude sees");
    load.result = { status: "unavailable", httpStatus: null };
    markup = html(await AdminDocsPage());
    expect(markup).toContain("Fixed map");
    expect(markup).toContain("How it connects");
  });

  it("ADM-20 every Details block is closed", async () => {
    load.result = { status: "ok", sessions: TWO_SESSIONS, invalid: [] };
    for (const Page of [AdminEngineeringPage, AdminCostPage, AdminDocsPage]) {
      const details = html(await Page()).match(/<details[^>]*>/g) ?? [];
      expect(details.length).toBeGreaterThan(0);
      for (const d of details) expect(d).not.toContain(" open");
    }
  });

  it("RDS-40 RDS-41 the Posts tab lists posts; open PRs down leaves the posts on main and says so", async () => {
    const markup = html(await AdminPostsPage());
    expect(markup).toContain(">Posts</h2>");
    expect(markup).toContain("No upcoming posts.");
    expect(markup).toContain("Open pull requests unavailable");
    expect(guard.order).toEqual(["guard", "posts", "record-prs"]);
    posts.result = { status: "unavailable", httpStatus: 502 };
    expect(html(await AdminPostsPage())).toContain("Posts unavailable (HTTP 502)");
  });
});

describe("admin overview (RDS-31, RDS-32, ADM-17, ADM-18, ADM-21)", () => {
  const okWorkflows = (conclusion: string) => ({
    status: "ok",
    inputs: WORKFLOWS.map(({ file }) => ({
      file,
      result: {
        ok: true,
        run: { status: "completed", conclusion, updatedAt: new Date().toISOString() },
      },
    })),
  });

  it("RDS-31 the zones come in order and the empty states say so in words", async () => {
    workflows.result = okWorkflows("success");
    const markup = html(await AdminOverviewPage());
    const order = [
      ">Today</h2>",
      ">Pipeline, all posts</h2>",
      ">Next 7 days</h2>",
      ">Failures, last 7 days</h2>",
      ">Production health</h2>",
      ">Posted videos</h2>",
      ">Performance</h2>",
    ].map((t) => markup.indexOf(t));
    expect(order.every((i) => i > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(markup).toContain("No post today.");
    expect(markup).toContain("No failures in the last 7 days.");
    expect(markup).toContain(
      "No numbers yet. Views, shares, saves and watch time will come from YouTube, Instagram and TikTok once the import is built.",
    );
    // A day with no record says so in words, for every one of the 7 days.
    expect(markup.match(/has no video yet on any network\./g)?.length).toBe(7);
    for (const word of ["Draft", "Scheduled", "Queued", "Published", "Failed", "Skipped"])
      expect(markup).toContain(`>${word}</dt>`);
  });

  it("ADM-18 ADM-17 RDS-31 the health rows, posts workflows included, sit on the Overview and fail on their own", async () => {
    workflows.result = okWorkflows("failure");
    const failing = html(await AdminOverviewPage());
    expect(failing).toContain("10 of 10 need attention");
    expect(failing).toContain(">Posts pipeline</h3>");
    expect(failing).toContain(">Posts: publish</span>");
    workflows.result = { status: "unavailable" };
    const markup = html(await AdminOverviewPage());
    expect(markup).toContain("GitHub unavailable");
    expect(markup).toContain("No post today."); // the other zones stay
  });

  it("ADM-21 RDS-31 an unavailable posts source gives the HTTP status only, zone by zone; Performance stays", async () => {
    posts.result = { status: "unavailable", httpStatus: 502 };
    const markup = html(await AdminOverviewPage());
    expect(markup.match(/Posts unavailable \(HTTP 502\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(markup).toContain("No numbers yet.");
    expect(markup).not.toContain(TOKEN);
  });

  it("ADM-21 RDS-31 the Posted videos zone lists a published post newest first with its link", async () => {
    const record = (date: string, slug: string) => ({
      schema: 1,
      slug,
      date,
      time: "19:00",
      timezone: "America/Sao_Paulo",
      pillar: "p",
      format: "f",
      video: { release: "r", asset: "a.mp4", sha256: "b".repeat(64) },
      music_license: "original:careeros_music:1",
      ai_label: false,
      platforms: {
        instagram: {
          status: "ready",
          caption: "c",
          hashtags: [],
          link: null,
          alt_text: null,
          text_version: "t",
        },
      },
    });
    const state = (url: string) => ({
      schema: 1,
      platforms: {
        instagram: {
          status: "published",
          attempts: 1,
          platform_id: "x",
          url,
          published_at: "2030-01-02T22:03:00.000Z",
          issue: null,
          error: null,
          metrics: null,
        },
      },
    });
    posts.result = {
      status: "ok",
      invalid: [],
      posts: [
        {
          stem: "2030-01-02-old",
          record: record("2030-01-02", "old"),
          state: state("https://example.test/old"),
          stateInvalid: false,
        },
        {
          stem: "2030-01-09-new",
          record: record("2030-01-09", "new"),
          state: state("https://example.test/new"),
          stateInvalid: false,
        },
        {
          stem: "2030-01-16-later",
          record: record("2030-01-16", "later"),
          state: null,
          stateInvalid: false,
        },
      ],
    };
    const markup = html(await AdminOverviewPage());
    expect(markup.indexOf("https://example.test/new")).toBeGreaterThan(-1);
    expect(markup.indexOf("https://example.test/new")).toBeLessThan(
      markup.indexOf("https://example.test/old"),
    );
    // A post that is not published is not a posted video.
    expect(markup).not.toContain(">later<");
    expect(markup).toContain("2 videos: 2 network posts are published");
  });
});
