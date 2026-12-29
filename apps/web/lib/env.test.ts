import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aiApiKey,
  aiEnabled,
  aiModel,
  aiMonthlySpendCapUsd,
  aiProvider,
  diagnosisEnabled,
  extensionFeatureLive,
  extensionStoreVersion,
  githubApiBase,
  leetcodeGraphqlUrl,
  leetcodeImportEnabled,
} from "./env";

afterEach(() => vi.unstubAllEnvs());

describe("EXTENSION_STORE_VERSION (ENV-05c, PRB-23)", () => {
  it("ENV-05c missing and empty: no version, every gated feature hidden", () => {
    for (const value of [undefined, "", "  "]) {
      vi.stubEnv("EXTENSION_STORE_VERSION", value);
      expect(extensionStoreVersion()).toBeNull();
      expect(extensionFeatureLive("problemTracking")).toBe(false);
    }
  });

  it("PRB-23 0.2.3 hides problem tracking; 0.3.0 and newer show it; read at call time", () => {
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.2.3");
    expect(extensionFeatureLive("problemTracking")).toBe(false);
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.0");
    expect(extensionFeatureLive("problemTracking")).toBe(true);
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.1");
    expect(extensionFeatureLive("problemTracking")).toBe(true);
  });

  it("ENV-05c an invalid version counts as missing: no throw, feature hidden", () => {
    for (const value of ["latest-secret", "0.3", "v0.3.0", "0.3.0-beta"]) {
      vi.stubEnv("EXTENSION_STORE_VERSION", value);
      expect(extensionStoreVersion()).toBeNull();
      expect(() => extensionFeatureLive("problemTracking")).not.toThrow();
      expect(extensionFeatureLive("problemTracking")).toBe(false);
    }
  });

  it("ENV-05c PRB-22 the NeetCode copy is live only from store 0.3.1: unset, invalid and 0.3.0 hide it", () => {
    for (const value of [undefined, "", "nope", "0.2.3", "0.3.0"]) {
      vi.stubEnv("EXTENSION_STORE_VERSION", value);
      expect(extensionFeatureLive("problemTrackingNeetCode")).toBe(false);
    }
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.3.1");
    expect(extensionFeatureLive("problemTrackingNeetCode")).toBe(true);
    vi.stubEnv("EXTENSION_STORE_VERSION", "0.4.0");
    expect(extensionFeatureLive("problemTrackingNeetCode")).toBe(true);
  });
});

describe("AI variables (DGN-37, DGN-40, DGN-41)", () => {
  it("DGN-40 only the exact value true turns AI on", () => {
    for (const value of [undefined, "", "false", "TRUE", "1", "yes", " true"]) {
      vi.stubEnv("AI_ENABLED", value);
      expect(aiEnabled(), String(value)).toBe(false);
    }
    vi.stubEnv("AI_ENABLED", "true");
    expect(aiEnabled()).toBe(true);
  });

  it("DGN-41 the cap is a plain non-negative decimal; missing or anything else is null", () => {
    for (const value of [
      undefined,
      "",
      " ",
      "-1",
      "abc",
      "5 USD",
      "NaN",
      "Infinity",
      "1e9",
      "5,0",
    ]) {
      vi.stubEnv("AI_MONTHLY_SPEND_CAP_USD", value);
      expect(aiMonthlySpendCapUsd(), String(value)).toBeNull();
    }
    for (const [value, cap] of [
      ["0", 0],
      ["5", 5],
      [" 7.50 ", 7.5],
    ] as const) {
      vi.stubEnv("AI_MONTHLY_SPEND_CAP_USD", value);
      expect(aiMonthlySpendCapUsd()).toBe(cap);
    }
  });

  it("DGN-37 DGN-57 each provider has its own key; a missing or blank one is null", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", " key-a ");
    for (const value of [undefined, "", "  "]) {
      vi.stubEnv("OPENAI_API_KEY", value);
      // Never the other provider's key.
      expect(aiApiKey("openai")).toBeNull();
    }
    vi.stubEnv("OPENAI_API_KEY", "key-o");
    expect(aiApiKey("anthropic")).toBe("key-a");
    expect(aiApiKey("openai")).toBe("key-o");
  });

  it("DGN-57 AI_MODEL picks the model and its provider; missing or blank is Claude Haiku", () => {
    for (const value of [undefined, "", "  ", "claude-haiku-5-5"]) {
      vi.stubEnv("AI_MODEL", value);
      expect([aiModel(), aiProvider()]).toEqual(["claude-haiku-5-5", "anthropic"]);
    }
    vi.stubEnv("AI_MODEL", " gpt-6-luna ");
    expect([aiModel(), aiProvider()]).toEqual(["gpt-6-luna", "openai"]);
  });

  it("DGN-57 a model that is not in the list keeps AI off", () => {
    vi.stubEnv("AI_ENABLED", "true");
    for (const value of ["gpt-6", "GPT-6-LUNA", "openai", "constructor"]) {
      vi.stubEnv("AI_MODEL", value);
      expect(aiModel(), value).toBeNull();
      expect(aiEnabled(), value).toBe(false);
    }
  });
});

describe("OPS_GITHUB_API_STUB (TEST-01, #232)", () => {
  const REAL = "https://api.github.com";
  beforeEach(() => vi.stubEnv("CI", "true"));

  it("TEST-01 without CI the stub is ignored", () => {
    vi.stubEnv("OPS_GITHUB_API_STUB", "http://127.0.0.1:4010");
    vi.stubEnv("CI", "");
    expect(githubApiBase(REAL)).toBe(REAL);
  });

  it("TEST-01 unset, empty or invalid: the real API", () => {
    for (const value of [undefined, "", "  ", "not a url"]) {
      vi.stubEnv("OPS_GITHUB_API_STUB", value);
      expect(githubApiBase(REAL)).toBe(REAL);
    }
  });

  it("TEST-01 only plain http on 127.0.0.1 with a port is used", () => {
    vi.stubEnv("OPS_GITHUB_API_STUB", "http://127.0.0.1:4010/anything");
    expect(githubApiBase(REAL)).toBe("http://127.0.0.1:4010");
    for (const value of [
      "https://127.0.0.1:4010",
      "http://127.0.0.1",
      "http://localhost:4010",
      "http://evil.example:4010",
      "http://127.0.0.1.evil.example:4010",
    ]) {
      vi.stubEnv("OPS_GITHUB_API_STUB", value);
      expect(githubApiBase(REAL)).toBe(REAL);
    }
  });

  it("TEST-01 never on Vercel: any VERCEL_ENV turns the stub off", () => {
    vi.stubEnv("OPS_GITHUB_API_STUB", "http://127.0.0.1:4010");
    for (const env of ["production", "preview", "development"]) {
      vi.stubEnv("VERCEL_ENV", env);
      expect(githubApiBase(REAL)).toBe(REAL);
    }
  });
});

describe("LeetCode import settings", () => {
  const REAL = "https://leetcode.com/graphql/";
  afterEach(() => vi.unstubAllEnvs());

  it("DGN-12 only the exact value true turns the import on", () => {
    for (const value of [undefined, "", "1", "TRUE", " true", "false"]) {
      vi.stubEnv("LEETCODE_IMPORT_ENABLED", value);
      expect(leetcodeImportEnabled()).toBe(false);
    }
    vi.stubEnv("LEETCODE_IMPORT_ENABLED", "true");
    expect(leetcodeImportEnabled()).toBe(true);
  });

  it("DGN-07 the stub is used only in CI, off Vercel, on http://127.0.0.1:<port>", () => {
    vi.stubEnv("CI", "true");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("LEETCODE_GRAPHQL_STUB", "http://127.0.0.1:4011/x");
    expect(leetcodeGraphqlUrl()).toBe("http://127.0.0.1:4011/graphql/");
    for (const [name, value] of [
      ["CI", ""],
      ["VERCEL_ENV", "preview"],
      ["LEETCODE_GRAPHQL_STUB", ""],
      ["LEETCODE_GRAPHQL_STUB", "https://127.0.0.1:4011"],
      ["LEETCODE_GRAPHQL_STUB", "http://127.0.0.1"],
      ["LEETCODE_GRAPHQL_STUB", "http://localhost:4011"],
      ["LEETCODE_GRAPHQL_STUB", "http://127.0.0.1.example.com:4011"],
    ] as const) {
      vi.stubEnv("CI", "true");
      vi.stubEnv("VERCEL_ENV", "");
      vi.stubEnv("LEETCODE_GRAPHQL_STUB", "http://127.0.0.1:4011");
      vi.stubEnv(name, value);
      expect(leetcodeGraphqlUrl(), `${name}=${value}`).toBe(REAL);
    }
  });
});

describe("DGN-56 release switch", () => {
  it("DGN-56 only the exact value true turns the screens on", () => {
    for (const value of [undefined, "", "1", "TRUE", " true ", "false"]) {
      vi.stubEnv("DIAGNOSIS_ENABLED", value);
      expect(diagnosisEnabled(), String(value)).toBe(false);
    }
    vi.stubEnv("DIAGNOSIS_ENABLED", "true");
    expect(diagnosisEnabled()).toBe(true);
    vi.unstubAllEnvs();
  });
});
