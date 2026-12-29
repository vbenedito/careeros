/**
 * Environment configuration (ENV-05). Fails fast with a clear message instead of a confusing
 * runtime error deep inside the Supabase client.
 */

import {
  type AiProvider,
  type ExtensionFeature,
  isExtensionFeatureLive,
  LEETCODE,
  parseExtensionVersion,
} from "@careeros/shared";
import { AI_MODELS, type AiModelId, DEFAULT_AI_MODEL, resolveAiModel } from "./ai-models";

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name} (see apps/web/.env.example)`);
  }
  return value;
}

/** Public values: safe in the browser (RLS protects the data). */
export function publicEnv() {
  return {
    supabaseUrl: required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
    supabasePublishableKey: required(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ),
  };
}

/**
 * The dashboard's own origin, used for OAuth redirects and Origin checks (SEC-08). Taken from
 * configuration, never from the request's Host header, so it cannot be spoofed.
 */
export function siteUrl(): string {
  return new URL(required("SITE_URL", process.env.SITE_URL)).origin;
}

/** ID of the extension build this dashboard talks to (AUTH-06). Public by design. */
export function extensionId(): string {
  return required("NEXT_PUBLIC_EXTENSION_ID", process.env.NEXT_PUBLIC_EXTENSION_ID);
}

/**
 * Publication details for /privacy (SEC-13). Optional so local and CI builds work; set in
 * production (#31). Missing values render as a visible "not configured" marker.
 */
export function privacyConfig() {
  const value = (name: string) => process.env[name]?.trim() || null;
  return {
    controller: value("PRIVACY_CONTROLLER"),
    contactEmail: value("PRIVACY_CONTACT_EMAIL"),
    dataRegion: value("DATA_REGION"),
  };
}

/**
 * Read-only token for the private ledger repository (ADM-08). Server-only: it has no
 * `NEXT_PUBLIC_` twin and must never be logged or passed to a client component. Optional:
 * without it the admin page says "Ledger unavailable".
 */
export function opsLedgerToken(): string | null {
  return process.env.OPS_LEDGER_TOKEN?.trim() || null;
}

/**
 * RDS-51: write token for the two admin post actions (save edits to an open record PR, add
 * `hold`): `careeros-ops` only, Contents and Pull requests read and write. Server-only like
 * `OPS_LEDGER_TOKEN`: no `NEXT_PUBLIC_` twin, never logged, never passed to a client component.
 * Read only by the write module (`lib/admin/post-write.ts`). Unset: editing is not set up.
 */
export function opsPostsWriteToken(): string | null {
  return process.env.OPS_POSTS_WRITE_TOKEN?.trim() || null;
}

/** RDS-51: whether the write token exists, without exposing it (the page shows the editor). */
export function postEditingConfigured(): boolean {
  return opsPostsWriteToken() !== null;
}

/** DGN-57: the AI model in use, from `AI_MODEL`; null when the value is not in the list. */
export function aiModel(): AiModelId | null {
  return resolveAiModel(process.env.AI_MODEL);
}

/** DGN-44, DGN-57: the provider that the notice and the privacy page name. */
export function aiProvider(): AiProvider {
  return AI_MODELS[aiModel() ?? DEFAULT_AI_MODEL].provider;
}

/**
 * DGN-40: kill switch for every AI call. Only the exact value `true` turns AI on; missing or
 * anything else = off, and so is a model that is not in the list (DGN-57).
 */
export function aiEnabled(): boolean {
  return process.env.AI_ENABLED === "true" && aiModel() !== null;
}

/**
 * DGN-56: release switch of the Diagnosis screens and their routes. Only the exact value `true`
 * turns them on; missing or anything else = off. Read per request; never sent to the browser.
 */
export function diagnosisEnabled(): boolean {
  return process.env.DIAGNOSIS_ENABLED === "true";
}

/**
 * DGN-41: monthly spend cap in USD (calendar month, UTC). A plain non-negative decimal such as `5`
 * or `7.50`; missing or anything else = null, which keeps AI calls off.
 */
export function aiMonthlySpendCapUsd(): number | null {
  const raw = process.env.AI_MONTHLY_SPEND_CAP_USD?.trim() ?? "";
  return /^\d{1,6}(\.\d+)?$/.test(raw) ? Number(raw) : null;
}

/**
 * DGN-37: the API key of one AI provider. Server-only: no `NEXT_PUBLIC_` twin, never logged, never
 * echoed in an error. Used only by `lib/llm/generate.ts`. Optional: without the key of the provider in
 * use AI calls stay off; another provider's key is never used in its place.
 */
export function aiApiKey(provider: AiProvider): string | null {
  const keys: Record<AiProvider, string | undefined> = {
    anthropic: process.env.ANTHROPIC_API_KEY,
    openai: process.env.OPENAI_API_KEY,
  };
  return keys[provider]?.trim() || null;
}

/**
 * The origin of a CI-only local stub named by the variable `name`, or null. A stub is used only
 * when ALL of these hold: the variable is set, `CI` is set, the code does not run on Vercel
 * (`VERCEL_ENV` is set on every Vercel build and runtime, so never in production or preview), and
 * the URL is plain `http://127.0.0.1:<port>` (nothing can leave the machine). The production build
 * check also fails when such a variable exists (`productionEnvProblems`).
 */
function localStubOrigin(name: string): string | null {
  const stub = process.env[name]?.trim();
  if (!stub || !process.env.CI || process.env.VERCEL_ENV) return null;
  try {
    const url = new URL(stub);
    if (url.protocol === "http:" && url.hostname === "127.0.0.1" && url.port !== "") {
      return url.origin;
    }
  } catch {
    // Not a URL: ignored.
  }
  return null;
}

/**
 * Test-only (TEST-01, #232): the base URL of the GitHub REST API the admin page reads. It is the
 * real `https://api.github.com` unless `OPS_GITHUB_API_STUB` names a local stub
 * (`localStubOrigin`); the token can then only go to the same machine.
 */
export function githubApiBase(fallback: string): string {
  return localStubOrigin("OPS_GITHUB_API_STUB") ?? fallback;
}

/**
 * DGN-12: kill switch of the LeetCode import. Only the exact value `true` turns it on; missing or
 * anything else = off.
 */
export function leetcodeImportEnabled(): boolean {
  return process.env.LEETCODE_IMPORT_ENABLED === "true";
}

/**
 * DGN-07: the only LeetCode address the server calls. Test-only: `LEETCODE_GRAPHQL_STUB` names a
 * local stub instead (`localStubOrigin`), so no test reaches LeetCode.
 */
export function leetcodeGraphqlUrl(): string {
  const stub = localStubOrigin("LEETCODE_GRAPHQL_STUB");
  return stub ? `${stub}/graphql/` : LEETCODE.LEETCODE_GRAPHQL_URL;
}

/**
 * ENV-05c (#242): the extension version live in the Chrome Web Store (`EXTENSION_STORE_VERSION`,
 * server-only, strict `major.minor.patch`). Missing, empty or invalid = null: every gated feature
 * is hidden (safe default). An invalid value never breaks a request and is never echoed or logged
 * (the production build check fails on it, so it only reaches here in preview and local runs).
 * Read on every call, so the server-rendered pages and routes (dynamic) see a changed value after
 * a redeploy; static pages (landing, privacy) read it at build time.
 */
export function extensionStoreVersion(): string | null {
  const raw = process.env.EXTENSION_STORE_VERSION?.trim();
  return raw && parseExtensionVersion(raw) ? raw : null;
}

/** ENV-05c: is a dashboard feature that needs a newer extension live for store users? */
export function extensionFeatureLive(feature: ExtensionFeature): boolean {
  return isExtensionFeatureLive(feature, extensionStoreVersion());
}

/**
 * Origin for pages built at build time (landing, robots, sitemap: LAND-04/07), where SITE_URL
 * may be absent (CI builds, preview deployments). Falls back to Vercel's production domain,
 * then localhost. Never used for security decisions: those use siteUrl().
 */
export function buildSiteUrl(): string {
  const configured = process.env.SITE_URL?.trim();
  if (configured) return new URL(configured).origin;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return new URL(`https://${vercel}`).origin;
  return "http://localhost:3000";
}
