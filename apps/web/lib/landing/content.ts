/**
 * Landing page copy (LAND-03). Every claim matches specs/v0; see docs/landing/content.md.
 * Kept as data so the page and its tests share one source.
 */
import { ENTITLEMENTS } from "@careeros/shared";

/** ENT-10: every limit number on the page comes from the shared constants, never typed by hand. */
export const MAX_SITES = ENTITLEMENTS.FREE_MAX_TRACKED_DOMAINS;

export const TITLE = "Study Time Tracker for Coding Interviews | CareerOS";
export const DESCRIPTION =
  "A free study time tracker for interview prep: logs your study hours on LeetCode, NeetCode and the sites you choose. Automatic, private, no timers.";

/** RDS-10: three numbered steps (a real sequence). */
export const STEPS = [
  { t: "Add the extension", d: "Install CareerOS in Chrome and sign in with Google or GitHub." },
  {
    t: "Choose your study sites",
    d: `Pick up to ${MAX_SITES} sites, like LeetCode or NeetCode. Everything else is ignored.`,
  },
  {
    t: "Study, then check your week",
    d: "Time counts while you are active on a study site and pauses when you step away. The dashboard adds up every computer you use.",
  },
] as const;

/**
 * ENV-05c, PRB-23: the sentence of FAQ 1 about the opt-in problem name; shown only while the
 * store has an extension that tracks problems (`faqEntries(true)`).
 */
export const FAQ_PROBLEM_EXCEPTION =
  "One exception, which you control: if you turn on Track LeetCode problems, it also keeps the problem name from a LeetCode address (for example two-sum).";

/** The same sentence once the store has the extension that tracks NeetCode too (0.3.1, PRB-22). */
export const FAQ_PROBLEM_EXCEPTION_NEETCODE =
  "One exception, which you control: if you turn on Track coding problems, it also keeps the problem name from a LeetCode or NeetCode address (for example two-sum).";

/** The same sentence once the store has problem rules (0.4.0, PSR-18, PSR-21). */
export const FAQ_PROBLEM_EXCEPTION_RULES =
  "One exception, which you control: if you turn on Track coding problems, it also keeps the problem name from a LeetCode or NeetCode address (for example two-sum), and the problem id from the problem sites you add.";

/** The hero demo's sentence about what is saved; the first is the pre-#226 text. */
export const DEMO_SAVED_PLAIN =
  "Only the site name and the start and end times are saved about your browsing.";
export const DEMO_SAVED_WITH_PROBLEMS =
  "By default, only the site name and the start and end times are saved about your browsing.";

const FAQ_BASE = [
  {
    q: "Does CareerOS read the pages I visit?",
    a: "No. It reads the active tab's address only to get the site name (for example leetcode.com) and check whether it is one of your study sites. It never stores or sends the address, and never reads page titles or content. Because of this, Chrome describes the permission as reading your browsing history.",
  },
  {
    q: "Which sites can I track?",
    a: `Any site you add, up to ${MAX_SITES}. Subdomains count too: adding python.org also covers docs.python.org.`,
  },
  {
    q: "What happens when I step away?",
    a: "After 60 seconds without keyboard or mouse input, tracking pauses. If the study tab in front of you is playing sound (a video, not muted), it keeps counting for up to 15 minutes without input.",
  },
  {
    q: "Does it work offline?",
    a: "Yes. Time is saved on your computer and uploaded when you're back online.",
  },
  {
    q: "Can I use it on more than one computer?",
    a: "Yes. Install the extension on each and connect it to the same account. The dashboard adds them up.",
  },
  { q: "Is it free?", a: "Yes. There's no paid plan." },
  {
    q: "Which browsers?",
    a: "Chrome on desktop. The dashboard works in any modern browser, including on your phone.",
  },
  {
    q: "How do I delete my data?",
    a: 'Settings → Delete account removes your account and all study records right away (encrypted backups expire within 90 days). When the extension is no longer connected, its "Forget local data" clears what\'s left on that computer.',
  },
] as const;

/**
 * The FAQ; with `problemTracking` false it reads as before #226 (no exception sentence). With
 * `neetCode` (extension 0.3.1 in the store, ENV-05c) the exception names both sites. The hero
 * demo label does not name a site, so it needs no such gate.
 */
export function faqEntries(
  problemTracking: boolean,
  neetCode = false,
  problemRules = false,
): readonly { q: string; a: string }[] {
  const marker = "never reads page titles or content.";
  return FAQ_BASE.map((f, i) =>
    i === 0 && problemTracking
      ? {
          q: f.q,
          a: f.a
            .replace(
              marker,
              `${marker} ${problemRules && neetCode ? FAQ_PROBLEM_EXCEPTION_RULES : neetCode ? FAQ_PROBLEM_EXCEPTION_NEETCODE : FAQ_PROBLEM_EXCEPTION}`,
            )
            .replace("Because of this,", "Because it reads the address,"),
        }
      : f,
  );
}

/** Everything shown while problem tracking is live (the full text). */
export const FAQ = faqEntries(true);

/**
 * "How many hours should you study" explainer (LAND-03, #140): no target numbers, no studies.
 * The week view exists (DASH-04, weeks start on Monday, so Sunday ends the week).
 */
export const STUDY_HOURS = {
  heading: "How many hours should you study for coding interviews?",
  lede: "There's no magic number. Steady, measured practice beats occasional marathons, and you can only steer what you measure.",
  points: [
    {
      t: "Measure a normal week first",
      d: "Let CareerOS count one ordinary week before you plan. A measured week can turn out smaller than the one you remember.",
    },
    {
      t: "Look for consistency",
      d: "Several steady days add up, and they're easier to keep than one marathon Sunday.",
    },
    {
      t: "Plan from the real week",
      d: "On Sunday, open the week view and plan the next week from what really happened.",
    },
  ],
} as const;

/**
 * Invented example of a week as someone might remember it (minutes per day, Monday first):
 * 10h 00m. Shown only next to SAMPLE_WEEK and labelled as an example; not data, not a study.
 */
export const REMEMBERED_WEEK = [90, 120, 60, 120, 90, 60, 60] as const;

/**
 * Sample week (minutes per day, Monday first): 6h 40m. Sample data, never a real user's. The
 * last day is "today" in the hero panel and the dashboard preview: 1h 12m.
 */
export const SAMPLE_WEEK = [60, 70, 45, 90, 63, 0, 72] as const;
/** Today's sample time by site (minutes); adds up to the last day of SAMPLE_WEEK. */
export const SAMPLE_TODAY_SPLIT = [
  { site: "LeetCode", min: 48 },
  { site: "NeetCode", min: 16 },
  { site: "YouTube", min: 8 },
] as const;
/** The sample week by site (minutes); adds up to SAMPLE_WEEK. */
export const SAMPLE_SITES = [
  { site: "LeetCode", min: 200 },
  { site: "NeetCode", min: 110 },
  { site: "YouTube", min: 90 },
] as const;

/** RDS-10: the three short callouts under the dashboard preview. New lines for the copy review. */
export const DASHBOARD = {
  heading: "Your week, at a glance",
  callouts: [
    { t: "Today comes first", d: "Your time today and your total for this week sit at the top." },
    { t: "One bar per day", d: "See which days you studied and which you did not." },
    { t: "Time by site", d: "See how the week splits across LeetCode, NeetCode and YouTube." },
  ],
} as const;

/** RDS-10: the short privacy section. The lists repeat approved copy (docs/landing/content.md 4.6); no cookie claim. */
export const PRIVACY = {
  heading: "Only what it needs",
  ignoredNote: "The rest of your browsing is ignored.",
  counted: ["Time on the study sites you choose", "The site name and the start and end times"],
  ignored: [
    "Sites you did not choose",
    "Page titles and page content",
    "Full web addresses and search terms",
    "Keystrokes and screenshots",
    "Incognito windows",
  ],
  /** Shown in "Counted" only while the store has problem tracking (same wording as the privacy page). */
  problemName: (neetCode: boolean) =>
    `The problem name, only if you turn on ${neetCode ? "Track coding problems" : "Track LeetCode problems"}`,
  link: "Read the privacy policy",
} as const;
