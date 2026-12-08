import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseClient } from "@supabase/supabase-js";
import { CALENDAR_DAYS, loadDashboard } from "./data";
import { resolvePeriod } from "./period";

type Args = { p_from: string; p_to: string; p_tz: string };

/** A client whose RPCs answer from a table and record what they were asked. */
function fakeClient(answers: Record<string, (a: Args) => unknown[]>, failWith?: string) {
  const calls: { name: string; args: Args }[] = [];
  const client = {
    rpc: async (name: string, args: Args) => {
      calls.push({ name, args });
      if (failWith === name)
        return { data: null, error: { message: "boom", code: "XX000" }, status: 500 };
      return { data: answers[name]?.(args) ?? [], error: null, status: 200 };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const TODAY = "2026-12-08";

describe("dashboard reads (RDS-22, RDS-24, DASH-15)", () => {
  it("RDS-24 reads 84 days ending today with the existing RPCs only, in the viewer's zone (DASH-07)", async () => {
    const { client, calls } = fakeClient({});
    await loadDashboard(client, resolvePeriod({}, TODAY), TODAY, "America/Sao_Paulo");
    expect(new Set(calls.map((c) => c.name))).toEqual(
      new Set(["get_daily_totals", "get_domain_totals"]),
    );
    expect(calls).toHaveLength(4);
    const calendar = calls.find((c) => c.args.p_to === TODAY && c.args.p_from !== TODAY);
    expect(calendar?.name).toBe("get_daily_totals");
    expect(calendar?.args.p_from).toBe("2026-09-16");
    expect(CALENDAR_DAYS).toBe(84);
    for (const c of calls) expect(c.args.p_tz).toBe("America/Sao_Paulo");
  });

  it("RDS-21 RDS-22 today's total comes from the calendar's last day, its split from one-day domain totals", async () => {
    const { client } = fakeClient({
      get_daily_totals: ({ p_from, p_to }) =>
        p_from === p_to
          ? []
          : [
              { day: "2026-12-07", seconds: "600" },
              { day: TODAY, seconds: "4320" },
            ],
      get_domain_totals: ({ p_from, p_to }) =>
        p_from === p_to
          ? [{ domain: "leetcode.com", seconds: "4320" }]
          : [{ domain: "neetcode.io", seconds: "9000" }],
    });
    const result = await loadDashboard(client, resolvePeriod({}, TODAY), TODAY, "UTC");
    if (!result.ok) throw new Error("expected data");
    expect(result.data.todaySeconds).toBe(4320);
    expect(result.data.todayDomains).toEqual([{ domain: "leetcode.com", seconds: 4320 }]);
    expect(result.data.calendar.at(-1)).toEqual({ day: TODAY, seconds: 4320 });
    expect(result.data.domains).toEqual([{ domain: "neetcode.io", seconds: 9000 }]);
  });

  it("DASH-11 a failed read is an error, not zeros", async () => {
    const { client } = fakeClient({}, "get_domain_totals");
    const result = await loadDashboard(client, resolvePeriod({}, TODAY), TODAY, "UTC");
    expect(result.ok).toBe(false);
  });
});
