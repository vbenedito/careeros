/**
 * Constants mirrored from the approved specs. The spec tables are the source of truth;
 * change a value here only together with its spec (specs/README.md conventions).
 */

/** specs/v0/01-tracking.md §2 */
export const TRACKING = {
  IDLE_THRESHOLD_S: 60,
  MEDIA_IDLE_CEILING_S: 900,
  HEARTBEAT_PERIOD_MIN: 1,
  MAX_INTERVAL_S: 1800,
  MIN_INTERVAL_S: 5,
} as const;

/** specs/v0/03-sync.md §2 */
export const SYNC = {
  SYNC_PERIOD_MIN: 5,
  SYNC_BATCH_MAX: 200,
  BACKOFF_MIN: [1, 2, 4, 8, 16, 30],
  LOCAL_QUEUE_MAX_AGE_D: 30,
  /**
   * SYNC-06a: an ingest call that has not answered by then counts as a network error (well
   * under the 30 s after which Chrome may stop an idle MV3 service worker).
   */
  INGEST_TIMEOUT_S: 20,
  /** SYNC-05a: future-dated rejections retried at most this many times, then quarantined. */
  CLOCK_RETRY_MAX: 3,
  /**
   * SYNC-02b: how long Disconnect waits for a running cycle before its final sync; still
   * running then → SYNC_IN_PROGRESS (AUTH-12b).
   */
  DISCONNECT_WAIT_S: 30,
  /**
   * SYNC-05a: slack subtracted from the server's time when classifying a rejection as "ended in
   * the future" (the Date header has whole seconds; the server compared at its own `now()`).
   */
  CLOCK_SLACK_S: 5,
  /** SYNC-05a: a deferred interval is retried at the latest this long after it was deferred. */
  DEFERRED_RETRY_CAP_MIN: 30,
} as const;

/** specs/v0/02-auth.md (AUTH-10b, AUTH-10c) */
export const AUTH = {
  /**
   * AUTH-10b: a token refresh that has not answered by then counts as a temporary failure
   * ("unavailable"); the session is kept.
   */
  REFRESH_TIMEOUT_S: 15,
  /**
   * AUTH-10c: how long a caller waits for the extension's auth lock before giving up with a
   * temporary failure (longer than a refresh plus a bounded revoke plus one ingest call).
   */
  LOCK_TIMEOUT_S: 45,
} as const;

/**
 * specs/v1/02-entitlements.md §2. The database is the authority at run time (ADR-0012); these
 * values feed static copy (landing page) and tests, and a parity test keeps them equal to the
 * last migration that sets the `free` row (ENT-11).
 */
export const ENTITLEMENTS = {
  PLAN_FREE: "free",
  /** Same value as DATA-01. */
  FREE_MAX_TRACKED_DOMAINS: 12,
  /** ENT-05: stable code in the error details and in the dashboard API. */
  LIMIT_ERROR_CODE: "LIMIT_REACHED",
  /** ENT-06: the spec ID of the limit; released extensions map this hint to LIMIT_REACHED. */
  LIMIT_ERROR_HINT: "DATA-01",
  /** PSR-15, O4: user problem rules per account on `free` (ENT-01 column `max_problem_rules`). */
  FREE_MAX_PROBLEM_RULES: 5,
  /** PSR-15: a new limit has no released client that reads DATA-01, so it has its own hint. */
  PROBLEM_RULES_LIMIT_ERROR_HINT: "PSR-15",
} as const;

/**
 * specs/v1/01-problems.md §2 (PRB-05, PRB-11) and specs/v1/05-problem-sites.md §2 (PSR-01..09).
 * The database repeats the built-in domains, the slug and id patterns, the lengths and the rule
 * limits in study_session_problems, problem_rules and ingest v2; db-parity.test.ts keeps them
 * equal.
 */
export const PROBLEMS = {
  /** PRB-18: the one list of sites whose tabs can carry a problem (#233). Built-in rules (PSR-04). */
  PROBLEM_DOMAINS: ["leetcode.com", "neetcode.io"],
  PROBLEM_PATH_PREFIX: "/problems/",
  PROBLEM_SLUG_PATTERN: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  PROBLEM_SLUG_MAX: 100,
  PROBLEM_LIST_MAX: 200,
  /** PSR-04: LeetCode and NeetCode as rules with the same shape as a user rule (O5). */
  BUILT_IN_PROBLEM_RULES: [
    { domain: "leetcode.com", prefix: ["problems"], kind: "slug" },
    { domain: "neetcode.io", prefix: ["problems"], kind: "slug" },
  ],
  /** PSR-07: the fixed list of id kinds; a rule names one and never carries its own pattern. */
  PROBLEM_ID_KINDS: ["slug", "id"],
  /** PSR-07, O6: kind `id` of user rules (letters of both cases, digits, single `-` or `_`). */
  PROBLEM_ID_PATTERN: /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/,
  PROBLEM_ID_MAX: 64,
  /** PSR-06: literal segments before the id. */
  PROBLEM_RULE_PREFIX_MIN: 1,
  PROBLEM_RULE_PREFIX_MAX: 3,
  PROBLEM_RULE_SEGMENT_PATTERN: /^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/,
  PROBLEM_RULE_SEGMENT_MAX: 40,
  /** PSR-25: a prefix segment in this list shows the personal-data warning. */
  PROBLEM_RULE_RISKY_SEGMENTS: [
    "user",
    "users",
    "u",
    "in",
    "profile",
    "profiles",
    "account",
    "accounts",
    "share",
    "shared",
    "invite",
    "d",
    "token",
    "s",
  ],
  /** PSR-25: an id this long with letters and digits and no `-` or `_` "looks random". */
  PROBLEM_ID_RANDOM_MIN: 20,
  /** PSR-01 */
  PROBLEM_RULE_LABEL_MAX: 40,
} as const;

/**
 * specs/v2/01-diagnosis.md §3: the LeetCode username and import limits (DGN-01, DGN-05..08).
 * The database repeats and enforces those it needs; db-parity.test.ts keeps them equal.
 */
export const LEETCODE = {
  /** DGN-07: the only LeetCode address the server calls. */
  LEETCODE_GRAPHQL_URL: "https://leetcode.com/graphql/",
  LEETCODE_USERNAME_PATTERN: /^[A-Za-z0-9_-]+$/,
  LEETCODE_USERNAME_MAX: 30,
  LEETCODE_IMPORT_COOLDOWN_H: 24,
  LEETCODE_IMPORT_ATTEMPTS_MAX: 5,
  LEETCODE_BLOCK_PAUSE_H: 24,
  LEETCODE_RECENT_AC_LIMIT: 20,
  LEETCODE_IMPORT_CONCURRENCY: 1,
  /** Per call to LeetCode (DGN-07). */
  LEETCODE_IMPORT_TIMEOUT_MS: 5000,
} as const;

/** specs/v0/04-data-model.md */
export const DATA = {
  /** DATA-01 (kept for existing callers; the value now lives in ENTITLEMENTS, ENT-01). */
  MAX_TRACKED_DOMAINS: ENTITLEMENTS.FREE_MAX_TRACKED_DOMAINS,
  /** DATA-02: server accepts up to MAX_INTERVAL_S + this tolerance. */
  INTERVAL_TOLERANCE_S: 30,
  /** DATA-07: the server accepts `ended_at` up to this far ahead of its own clock. */
  FUTURE_TOLERANCE_S: 300,
  /** Hostname length limit (DNS), used by the `domain` CHECK. */
  MAX_DOMAIN_LENGTH: 253,
} as const;

/** specs/v2/01-diagnosis.md §3: limits of the weekly AI paragraph (DGN-33, DGN-38). */
export const WEEKLY_SUMMARY = {
  WEEKLY_SUMMARY_MAX_CHARS: 600,
  WEEKLY_SUMMARY_MAX_OUTPUT_TOKENS: 300,
  WEEKLY_SUMMARY_TIMEOUT_MS: 20_000,
  WEEKLY_SUMMARY_INTERVAL_D: 7,
  WEEKLY_SUMMARY_RETRY_AFTER_MIN: 60,
} as const;

/** specs/v2/01-diagnosis.md §3: limits of the diagnosis rules (DGN-22, DGN-24, DGN-49, DGN-53). */
export const DIAGNOSIS = {
  DGN_STRENGTH_MIN_SHARE: 0.6,
  DGN_GAP_MAX_SHARE: 0.35,
  DGN_STALE_DAYS: 30,
  /** DGN-49: the goal is the number of solved problems per core topic. */
  DGN_GOAL_DEFAULT: 30,
  DGN_GOAL_MIN: 10,
  DGN_GOAL_MAX: 100,
  /** DGN-49: the part of the goal that is the target of an important or a smaller topic. */
  DGN_IMPORTANT_GOAL_SHARE: 0.5,
  DGN_SMALLER_GOAL_SHARE: 0.25,
  /** DGN-53: at least this share of the solved problems is Medium or Hard. */
  DGN_MEDIUM_HARD_MIN_SHARE: 0.5,
} as const;

/** AUTH-07a: version of the dashboard ↔ extension message protocol. */
export const PROTOCOL_VERSION = 1;
