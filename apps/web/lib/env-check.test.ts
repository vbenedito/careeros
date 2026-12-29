import { describe, expect, it } from "vitest";
import { assertProductionEnv, productionEnvProblems } from "./env-check";

const valid = {
  PRIVACY_CONTROLLER: "Jane Doe",
  PRIVACY_CONTACT_EMAIL: "privacy@example.test",
  DATA_REGION: "Sao Paulo",
  SITE_URL: "https://careeros.example",
  NEXT_PUBLIC_EXTENSION_ID: "abcdefghijklmnopabcdefghijklmnop",
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  EXTENSION_INSTALL_URL:
    "https://chromewebstore.google.com/detail/careeros/abcdefghijklmnopabcdefghijklmnop",
};

const without = (name: keyof typeof valid) => ({ ...valid, [name]: undefined });
const names = (env: Record<string, string | undefined>) =>
  productionEnvProblems(env).map((p) => p.split(" ")[0]);

describe("production build validation (ENV-05b)", () => {
  it("ENV-05b accepts a complete production configuration", () => {
    expect(productionEnvProblems(valid)).toEqual([]);
    expect(() => assertProductionEnv(valid)).not.toThrow();
  });

  it("ENV-05b SITE_URL must be https", () => {
    expect(names(without("SITE_URL"))).toEqual(["SITE_URL"]);
    expect(names({ ...valid, SITE_URL: "http://careeros.example" })).toEqual(["SITE_URL"]);
    expect(names({ ...valid, SITE_URL: "not a url" })).toEqual(["SITE_URL"]);
  });

  it("ENV-05b the extension ID is 32 letters a-p", () => {
    for (const id of [
      undefined,
      "",
      "abc",
      "ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP",
      `${"a".repeat(31)}q`,
      "a".repeat(33),
    ]) {
      expect(names({ ...valid, NEXT_PUBLIC_EXTENSION_ID: id }), String(id)).toEqual([
        "NEXT_PUBLIC_EXTENSION_ID",
      ]);
    }
  });

  it("ENV-05b Supabase URL must be https and the publishable key set", () => {
    expect(names({ ...valid, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" })).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
    ]);
    expect(names(without("NEXT_PUBLIC_SUPABASE_URL"))).toEqual(["NEXT_PUBLIC_SUPABASE_URL"]);
    expect(names({ ...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "  " })).toEqual([
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    ]);
  });

  it("ENV-05b the install URL must be a Chrome Web Store listing, not the search", () => {
    for (const url of [
      undefined,
      "https://chromewebstore.google.com/search/CareerOS",
      "http://chromewebstore.google.com/detail/x/abc",
      "https://evil.example/detail/x/abc",
      "https://chromewebstore.google.com.evil.example/detail/x/abc",
    ]) {
      expect(names({ ...valid, EXTENSION_INSTALL_URL: url }), String(url)).toEqual([
        "EXTENSION_INSTALL_URL",
      ]);
    }
  });

  it("ENV-05b SEC-13 the privacy settings are still required", () => {
    expect(names(without("DATA_REGION"))).toEqual(["DATA_REGION"]);
  });

  it("ENV-05b the error names every problem and points at the Vercel project and scope", () => {
    expect(() => assertProductionEnv({})).toThrow(/SITE_URL[\s\S]*EXTENSION_INSTALL_URL/);
    expect(() => assertProductionEnv({})).toThrow(/Vercel project[\s\S]*Production scope/);
  });

  it("DGN-07 the CI-only LEETCODE_GRAPHQL_STUB fails the production build", () => {
    expect(names({ ...valid, LEETCODE_GRAPHQL_STUB: "http://127.0.0.1:4011" })).toEqual([
      "LEETCODE_GRAPHQL_STUB",
    ]);
  });

  it("TEST-01 the CI-only OPS_GITHUB_API_STUB fails the production build", () => {
    expect(names({ ...valid, OPS_GITHUB_API_STUB: "http://127.0.0.1:4010" })).toEqual([
      "OPS_GITHUB_API_STUB",
    ]);
  });

  it("ADM-08 OPS_LEDGER_TOKEN is optional; a NEXT_PUBLIC_ twin fails the build", () => {
    expect(productionEnvProblems(valid)).toEqual([]);
    expect(productionEnvProblems({ ...valid, OPS_LEDGER_TOKEN: "github_pat_x" })).toEqual([]);
    expect(names({ ...valid, NEXT_PUBLIC_OPS_LEDGER_TOKEN: "github_pat_x" })).toEqual([
      "NEXT_PUBLIC_OPS_LEDGER_TOKEN",
    ]);
  });

  it("RDS-51 OPS_POSTS_WRITE_TOKEN is optional; a NEXT_PUBLIC_ twin fails the build", () => {
    expect(productionEnvProblems({ ...valid, OPS_POSTS_WRITE_TOKEN: "github_pat_x" })).toEqual([]);
    expect(names({ ...valid, NEXT_PUBLIC_OPS_POSTS_WRITE_TOKEN: "github_pat_x" })).toEqual([
      "NEXT_PUBLIC_OPS_POSTS_WRITE_TOKEN",
    ]);
  });

  it("DGN-37 DGN-40 DGN-41 the AI variables are optional; a NEXT_PUBLIC_ key fails the build", () => {
    expect(
      productionEnvProblems({
        ...valid,
        AI_ENABLED: "true",
        AI_MONTHLY_SPEND_CAP_USD: "5",
        ANTHROPIC_API_KEY: "test-key",
        OPENAI_API_KEY: "test-key",
        AI_MODEL: "gpt-6-luna",
      }),
    ).toEqual([]);
    for (const name of ["NEXT_PUBLIC_ANTHROPIC_API_KEY", "NEXT_PUBLIC_OPENAI_API_KEY"]) {
      const problems = productionEnvProblems({ ...valid, [name]: "test-key" });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(new RegExp(`^${name} must not exist`));
      expect(problems[0]).not.toContain("test-key");
    }
  });

  it("DGN-57 AI_MODEL is optional; one that is not in the list fails the build, without its value", () => {
    for (const AI_MODEL of [undefined, "", "claude-haiku-5-5", " gpt-6-luna "]) {
      expect(productionEnvProblems({ ...valid, AI_MODEL })).toEqual([]);
    }
    const problems = productionEnvProblems({ ...valid, AI_MODEL: "sk-pasted-key" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^AI_MODEL must be empty or one of: claude-haiku-5-5, gpt-6-luna /);
    expect(problems[0]).not.toContain("sk-pasted-key");
  });

  it("ENV-05c EXTENSION_STORE_VERSION is optional: missing, empty and major.minor.patch pass", () => {
    for (const value of [undefined, "", "0.2.3", " 0.3.0 "]) {
      expect(productionEnvProblems({ ...valid, EXTENSION_STORE_VERSION: value })).toEqual([]);
    }
  });

  it("ENV-05c an invalid EXTENSION_STORE_VERSION fails the build check without echoing it", () => {
    for (const value of ["latest-secret", "9.9", "v9.9.9", "9.9.9-beta"]) {
      const problems = productionEnvProblems({ ...valid, EXTENSION_STORE_VERSION: value });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^EXTENSION_STORE_VERSION must be/);
      expect(problems[0]).not.toContain(value);
    }
  });
});
