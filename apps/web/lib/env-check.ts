/**
 * Production build validation (ENV-05b, SEC-13). Pure, so it is unit-tested; `next.config.ts`
 * calls it when `VERCEL_ENV === "production"` and fails the build on any problem. Preview, CI
 * and local builds are never checked, so they keep working without these values.
 *
 * Each message names the variable and where to fix it: the settings must exist in the Vercel
 * project that builds production, in the Production scope (and `NEXT_PUBLIC_*` values are
 * inlined at build time, so a redeploy is needed after changing them).
 */

import { parseExtensionVersion } from "@careeros/shared";
import { AI_MODELS, resolveAiModel } from "./ai-models";

type Env = Readonly<Record<string, string | undefined>>;

const WHERE =
  "set it in the Vercel project that builds production (Settings → Environment Variables, Production scope), then redeploy";
const EXTENSION_ID = /^[a-p]{32}$/;
const STORE_HOST = "chromewebstore.google.com";

function parse(value: string | undefined): URL | null {
  try {
    return value ? new URL(value) : null;
  } catch {
    return null;
  }
}

/** Human-readable problems with the production configuration; empty when it is valid. */
export function productionEnvProblems(env: Env): string[] {
  const problems: string[] = [];
  const get = (name: string) => env[name]?.trim() ?? "";

  const missingPrivacy = ["PRIVACY_CONTROLLER", "PRIVACY_CONTACT_EMAIL", "DATA_REGION"].filter(
    (name) => !get(name),
  );
  if (missingPrivacy.length > 0) {
    problems.push(`${missingPrivacy.join(", ")} missing (shown on /privacy, SEC-13); ${WHERE}`);
  }

  if (parse(get("SITE_URL"))?.protocol !== "https:") {
    problems.push(
      `SITE_URL must be the https origin of the dashboard (without it, redirects, Origin checks, the canonical URL and HSTS break); ${WHERE}`,
    );
  }
  if (!EXTENSION_ID.test(get("NEXT_PUBLIC_EXTENSION_ID"))) {
    problems.push(
      `NEXT_PUBLIC_EXTENSION_ID must be the 32-letter (a-p) ID of the published extension; ${WHERE}`,
    );
  }
  if (parse(get("NEXT_PUBLIC_SUPABASE_URL"))?.protocol !== "https:") {
    problems.push(
      `NEXT_PUBLIC_SUPABASE_URL must be the https URL of the hosted Supabase project, not localhost; ${WHERE}`,
    );
  }
  if (!get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")) {
    problems.push(`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing; ${WHERE}`);
  }
  const install = parse(get("EXTENSION_INSTALL_URL"));
  if (
    install?.protocol !== "https:" ||
    install.hostname !== STORE_HOST ||
    !install.pathname.startsWith("/detail/")
  ) {
    problems.push(
      `EXTENSION_INSTALL_URL must be the Chrome Web Store listing (https://${STORE_HOST}/detail/…), not the store search; ${WHERE}`,
    );
  }
  // ADM-08: OPS_LEDGER_TOKEN is optional (without it /admin says "Ledger unavailable"), but a
  // NEXT_PUBLIC_ twin would be inlined into the browser bundle: fail the build instead.
  if (get("NEXT_PUBLIC_OPS_LEDGER_TOKEN")) {
    problems.push(
      "NEXT_PUBLIC_OPS_LEDGER_TOKEN must not exist: the ledger token is server-only and a NEXT_PUBLIC_ value is sent to every browser (ADM-08, SEC-07); rename it to OPS_LEDGER_TOKEN, scoped to Production",
    );
  }
  // RDS-51: the posts write token is server-only too.
  if (get("NEXT_PUBLIC_OPS_POSTS_WRITE_TOKEN")) {
    problems.push(
      "NEXT_PUBLIC_OPS_POSTS_WRITE_TOKEN must not exist: the posts write token is server-only and a NEXT_PUBLIC_ value is sent to every browser (RDS-51, SEC-07); rename it to OPS_POSTS_WRITE_TOKEN, scoped to Production",
    );
  }
  // DGN-37: the AI provider keys are server-only too. The AI variables are optional: missing = AI off,
  // and the build passes.
  for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) {
    if (get(`NEXT_PUBLIC_${key}`)) {
      problems.push(
        `NEXT_PUBLIC_${key} must not exist: the AI provider key is server-only and a NEXT_PUBLIC_ value is sent to every browser (DGN-37, SEC-07); rename it to ${key}, scoped to Production`,
      );
    }
  }
  // DGN-57: a model that is not in the list would keep AI off with no sign of why. The value is not
  // echoed: a key pasted into the wrong field must not reach the build log.
  if (resolveAiModel(env.AI_MODEL) === null) {
    problems.push(
      `AI_MODEL must be empty or one of: ${Object.keys(AI_MODELS).join(", ")} (DGN-57); ${WHERE}`,
    );
  }
  // TEST-01 (#232): OPS_GITHUB_API_STUB redirects the admin page's GitHub reads (CI only; the code
  // also ignores it on Vercel). It has no place in a production configuration.
  if (get("OPS_GITHUB_API_STUB")) {
    problems.push(
      "OPS_GITHUB_API_STUB must not exist in production: it is a CI-only test switch for the admin page; remove it",
    );
  }
  // DGN-07: LEETCODE_GRAPHQL_STUB redirects the import's calls (CI only, ignored on Vercel too).
  if (get("LEETCODE_GRAPHQL_STUB")) {
    problems.push(
      "LEETCODE_GRAPHQL_STUB must not exist in production: it is a CI-only test switch for the LeetCode import; remove it",
    );
  }
  // ENV-05c: EXTENSION_STORE_VERSION is optional (missing = gated features hidden), but a value that
  // is not major.minor.patch would make every dashboard request fail: fail the build instead. The
  // value is never echoed.
  const storeVersion = get("EXTENSION_STORE_VERSION");
  if (storeVersion && !parseExtensionVersion(storeVersion)) {
    problems.push(
      `EXTENSION_STORE_VERSION must be empty or the extension version live in the Chrome Web Store as major.minor.patch, e.g. 0.3.0 (ENV-05c); ${WHERE}`,
    );
  }
  return problems;
}

/** Throws one error listing every problem (used by `next.config.ts` for production builds). */
export function assertProductionEnv(env: Env): void {
  const problems = productionEnvProblems(env);
  if (problems.length > 0) {
    throw new Error(
      `Invalid production configuration:\n${problems.map((p) => `- ${p}`).join("\n")}`,
    );
  }
}
