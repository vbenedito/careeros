import { readFileSync } from "node:fs";
import { ENTITLEMENTS } from "@careeros/shared";
import { describe, expect, it } from "vitest";
import {
  DASHBOARD,
  DESCRIPTION,
  FAQ,
  PRIVACY,
  REMEMBERED_WEEK,
  SAMPLE_SITES,
  SAMPLE_TODAY_SPLIT,
  SAMPLE_WEEK,
  STEPS,
  STUDY_HOURS,
  TITLE,
} from "./content";
import { buildLandingCsp, LANDING_STYLE_HASH } from "./csp";
import { LANDING_CSS, REVEAL, renderLanding } from "./page";

const html = renderLanding({
  siteUrl: "https://careeros.example/",
  installUrl: "https://chromewebstore.google.com/detail/x",
  repositoryUrl: "https://github.com/vbenedito/careeros",
  problemTracking: true,
});

describe("landing page (LAND)", () => {
  it("LAND-09 the Search Console meta tag appears only when configured", () => {
    expect(html).not.toContain("google-site-verification");
    const verified = renderLanding({
      siteUrl: "https://careeros.example/",
      installUrl: "https://chromewebstore.google.com/detail/x",
      repositoryUrl: "https://github.com/vbenedito/careeros",
      googleSiteVerification: "abcDEF123_-abcDEF123_-xyz",
    });
    expect(verified).toContain(
      '<meta name="google-site-verification" content="abcDEF123_-abcDEF123_-xyz">',
    );
  });

  it("LAND-04 SEO basics: title ≤ 60, description ≤ 155, one h1, canonical, lang", () => {
    expect(TITLE.length).toBeLessThanOrEqual(60);
    expect(DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect(html).toContain(`<title>${TITLE}</title>`);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('<link rel="canonical" href="https://careeros.example/">');
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<link rel="icon" href="/icon.svg" type="image/svg+xml">');
    expect(html).toMatch(
      /<a class="brand" href="\/"><svg class="mark" aria-hidden="true"[^>]*>.*<\/svg><span>Career<span class="os">OS<\/span><\/span><\/a>/,
    );
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-icon.png">');
    expect(html.toLowerCase()).toContain("study time tracker");
  });

  it("LAND-04 JSON-LD is valid JSON, BrowserApplication, free, no ratings", () => {
    const raw = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] ?? "";
    const data = JSON.parse(raw) as Array<Record<string, unknown>>;
    const app = data.find((d) => d["@type"] === "SoftwareApplication");
    expect(app?.applicationCategory).toBe("BrowserApplication");
    expect(app).not.toHaveProperty("aggregateRating");
    expect(JSON.stringify(app?.offers)).toContain('"price":"0"');
  });

  it("LAND-06 no executable script, no event handlers, only the JSON-LD data block", () => {
    expect(html.match(/<script\b[^>]*>/g)).toEqual(['<script type="application/ld+json">']);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html).not.toContain("javascript:");
  });

  it("LAND-06 SEC-15 the analytics script appears only when enabled, and no inline script", () => {
    const withAnalytics = renderLanding({
      siteUrl: "https://careeros.example/",
      installUrl: "https://chromewebstore.google.com/detail/x",
      repositoryUrl: "https://github.com/vbenedito/careeros",
      analytics: true,
    });
    expect(withAnalytics.match(/<script\b[^>]*>/g)).toEqual([
      '<script type="application/ld+json">',
      '<script defer src="/_vercel/insights/script.js">',
    ]);
    expect(withAnalytics).toContain('<script defer src="/_vercel/insights/script.js"></script>');
    expect(html).not.toContain("_vercel");
  });

  it("RDS-10 page order: nav, hero, proof strip, how it works, dashboard, study hours, privacy, FAQ, footer", () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const h2s = [...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]);
    expect(h2s).toEqual([
      "How the study time tracker works",
      "Your week, at a glance",
      "How many hours should you study for coding interviews?",
      "Only what it needs",
      "Questions",
    ]);
    const order = [
      '<header class="top">',
      "<h1>",
      'class="proof"',
      'id="how"',
      'id="dashboard"',
      'id="study-hours"',
      'id="privacy"',
      'id="faq"',
      '<footer class="foot">',
    ].map((needle) => html.indexOf(needle));
    expect(order.every((i) => i > -1)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
    // The belt, the problem section, the bento cards and the rules in numbers are gone.
    for (const gone of [
      "belt",
      "How many hours did you study last week?",
      "Stop starting timers",
      "Stop counting the scroll as study",
      "See the week you really had",
      "The rules, exactly",
      "Start measuring this week",
      'class="final"',
    ]) {
      expect(html).not.toContain(gone);
    }
  });

  it("RDS-10 the navigation is a floating pill: logo, How it works, Privacy, FAQ, Sign in", () => {
    expect(html).toContain(
      '<nav class="nav" aria-label="Main"><a href="#how">How it works</a><a href="#privacy">Privacy</a><a href="#faq">FAQ</a><a class="btn btn-light" href="/sign-in">Sign in</a></nav>',
    );
    expect(html).toContain('<div class="pill">');
    expect(LANDING_CSS).toMatch(/\.top\{position:sticky/);
  });

  it("RDS-10 how it works has three numbered steps", () => {
    expect(STEPS).toHaveLength(3);
    expect(html.match(/<li><span class="n">\d<\/span><h3>/g)).toHaveLength(3);
    for (const s of STEPS) expect(html).toContain(`<h3>${s.t}</h3>`);
  });

  it("RDS-10 the dashboard preview has three short callouts and says it is sample data", () => {
    expect(DASHBOARD.callouts).toHaveLength(3);
    for (const c of DASHBOARD.callouts) expect(html).toContain(`<h3>${c.t}</h3><p>${c.d}</p>`);
    const section = /<section id="dashboard"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    expect(section).toContain("Sample data");
    expect(section).toContain("Focus time by day");
    expect(section).toContain("Time by site");
  });

  it("RDS-10 the privacy section lists what is counted and what is ignored, links to /privacy, no cookie claim", () => {
    const section = /<section id="privacy"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    for (const line of [...PRIVACY.counted, ...PRIVACY.ignored]) expect(section).toContain(line);
    expect(section).toContain('<a href="/privacy">Read the privacy policy</a>');
    expect(html.toLowerCase()).not.toContain("cookie");
  });

  it("RDS-10 RDS-07 a skip link comes first, anchors clear the sticky pill, the pause control hides under reduced motion", () => {
    expect(html).toContain('<body>\n<a class="skip" href="#main">Skip to content</a>');
    expect(html).toContain('<main id="main">');
    expect(LANDING_CSS).toContain("[id]{scroll-margin-top:96px}");
    expect(html).toContain('<label for="pause" class="pausebtn" title="Pause animations">');
  });

  it("RDS-10 the privacy section adds the problem name to Counted only while problem tracking is live", () => {
    expect(html).toContain("The problem name, only if you turn on Track LeetCode problems");
    const neet = renderLanding({
      siteUrl: "https://careeros.example/",
      installUrl: "https://chromewebstore.google.com/detail/x",
      repositoryUrl: "https://github.com/vbenedito/careeros",
      problemTracking: true,
      problemTrackingNeetCode: true,
    });
    expect(neet).toContain("The problem name, only if you turn on Track coding problems");
    const none = renderLanding({
      siteUrl: "https://careeros.example/",
      installUrl: "https://chromewebstore.google.com/detail/x",
      repositoryUrl: "https://github.com/vbenedito/careeros",
    });
    expect(none).not.toContain("The problem name");
  });

  it("RDS-10 the header Privacy link goes to the section, the footer one to /privacy", () => {
    expect(html).toContain('<a href="#privacy">Privacy</a>');
    expect(html.match(/<a href="\/privacy">Privacy<\/a>/g)).toHaveLength(1); // footer
  });

  it("LAND-03 #196 no privacy badge row; FAQ names the opt-in LeetCode problem name; no cookie claim", () => {
    expect(html).not.toContain('class="wrap badges"');
    expect(html).not.toContain("No URLs stored");
    expect(html).toContain(
      "if you turn on Track LeetCode problems, it also keeps the problem name",
    );
    expect(html).toContain(
      "By default, only the site name and the start and end times are saved about your browsing.",
    );
    expect(html.toLowerCase()).not.toContain("cookie");
  });

  it("PRB-23 LAND-03 without problem tracking in the store, FAQ 1 and the demo label read as before #226", () => {
    const before = renderLanding({
      siteUrl: "https://careeros.example/",
      installUrl: "https://chromewebstore.google.com/detail/x",
      repositoryUrl: "https://github.com/vbenedito/careeros",
    });
    expect(before).not.toContain("Track LeetCode problems");
    expect(before).not.toContain("One exception");
    expect(before).not.toContain("By default, only");
    expect(before).toContain(
      "Only the site name and the start and end times are saved about your browsing.",
    );
    expect(before).toContain("never reads page titles or content. Because of this, Chrome");
  });

  it("PRB-22 LAND-03 store 0.3.1: FAQ 1 names Track coding problems and both sites; 0.3.0 stays LeetCode-only", () => {
    const base = {
      siteUrl: "https://careeros.example/",
      installUrl: "https://chromewebstore.google.com/detail/x",
      repositoryUrl: "https://github.com/vbenedito/careeros",
      problemTracking: true,
    };
    const v030 = renderLanding(base);
    const v031 = renderLanding({ ...base, problemTrackingNeetCode: true });
    expect(v031).toContain(
      "if you turn on Track coding problems, it also keeps the problem name from a LeetCode or NeetCode address (for example two-sum).",
    );
    expect(v031).not.toContain("Track LeetCode problems");
    expect(v031).toContain(
      "By default, only the site name and the start and end times are saved about your browsing.",
    );
    expect(v030).toContain(
      "if you turn on Track LeetCode problems, it also keeps the problem name from a LeetCode address",
    );
    expect(v030).not.toContain("Track coding problems");
    // The NeetCode flag alone, without problem tracking, changes nothing (unset store).
    const unset = renderLanding({ ...base, problemTracking: false, problemTrackingNeetCode: true });
    expect(unset).not.toContain("One exception");
  });

  it("PSR-18 PSR-21 LAND-03 store 0.4.0: FAQ 1 adds the sites the user adds; before it, the 0.3.1 text", () => {
    const base = {
      siteUrl: "https://careeros.example/",
      installUrl: "https://chromewebstore.google.com/detail/x",
      repositoryUrl: "https://github.com/vbenedito/careeros",
      problemTracking: true,
      problemTrackingNeetCode: true,
    };
    const v040 = renderLanding({ ...base, problemRules: true });
    expect(v040).toContain("and the problem id from the problem sites you add.");
    expect(renderLanding(base)).not.toContain("problem sites you add");
    expect(renderLanding({ ...base, problemTracking: false, problemRules: true })).not.toContain(
      "One exception",
    );
  });

  it("LAND-03 #140 the study-hours section: honest copy, example data clearly labelled", () => {
    for (const p of STUDY_HOURS.points) expect(html).toContain(`<h3>${p.t}</h3>`);
    expect(html).toContain("There&#39;s no magic number.");
    expect(html).toContain("Example data, not from real users.");
    const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
    expect(total(REMEMBERED_WEEK)).toBe(600); // 10h 00m
    expect(total(REMEMBERED_WEEK)).toBeGreaterThan(total(SAMPLE_WEEK));
    expect(html).toContain("an invented guess at the week, 10h&#160;00m");
    expect(html).toContain("the same sample week as counted, 6h&#160;40m");
    expect(html).not.toMatch(/goal|target|last week&#39;s|vs\. last/i);
  });

  it("LAND-06 the CSP allows exactly the inline stylesheet, by hash, and no scripts", () => {
    const csp = buildLandingCsp(true);
    expect(csp).toContain("script-src 'none'");
    expect(csp).not.toContain("connect-src");
    expect(csp).toContain(`style-src '${LANDING_STYLE_HASH}'`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(buildLandingCsp(false)).not.toContain("upgrade-insecure-requests");
  });

  it("LAND-06 the CSP hash matches the <style> actually served", async () => {
    const { createHash } = await import("node:crypto");
    const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1] ?? "");
    expect(styles).toHaveLength(1);
    const hash = `sha256-${createHash("sha256")
      .update(styles[0] ?? "")
      .digest("base64")}`;
    expect(hash).toBe(LANDING_STYLE_HASH);
  });

  it("RDS-11 hero: badge, two-line h1, sentence, both buttons, sign-in line, horizon arc", () => {
    expect(html).toContain('<span class="badge in">Study time tracker for interview prep</span>');
    expect(html).toContain(
      '<h1><span class="l1 in" style="--d:1">See where your study</span> <span class="in" style="--d:2">time really goes</span></h1>',
    );
    expect(html).toContain("Sign in with Google or GitHub. Chrome on desktop.");
    expect(html).toContain('<a class="btn btn-light" href="/sign-in">Get started — it\'s free</a>');
    expect(html).toContain(
      '<a class="btn btn-line" href="https://chromewebstore.google.com/detail/x">Add to Chrome</a>',
    );
    expect(html).toContain('<span class="arc" aria-hidden="true"></span>');
  });

  it("RDS-11 the live panel: tabs, counting line, CSS-only timer, totals add up, labelled sample data", () => {
    expect(html).toContain(
      '<span class="tabs" aria-hidden="true"><span class="on">leetcode.com</span><span>neetcode.io</span><span>youtube.com</span></span>',
    );
    expect(html).toContain("Counting on leetcode.com");
    expect(html).toContain('<span class="timer" aria-hidden="true"></span>');
    expect(html).toContain("Sample data");
    expect(html).not.toMatch(/goal/i);
    const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
    expect(SAMPLE_WEEK[6]).toBe(72); // Today 1h 12m
    expect(total(SAMPLE_WEEK)).toBe(400); // This week 6h 40m
    expect(total(SAMPLE_TODAY_SPLIT.map((x) => x.min))).toBe(SAMPLE_WEEK[6]);
    expect(total(SAMPLE_SITES.map((x) => x.min))).toBe(total(SAMPLE_WEEK));
    expect(html).toContain("<b>1h 12m</b>");
    expect(html).toContain("<b>6h 40m</b>");
    expect(html).toContain("Today: LeetCode 48m, NeetCode 16m, YouTube 8m");
    expect(LANDING_CSS).toContain('@property --tm{syntax:"<integer>"');
    expect(LANDING_CSS).toContain("counter(tm,decimal-leading-zero)");
    expect(html.match(/<script\b/g)).toHaveLength(1); // JSON-LD only
  });

  it("RDS-11 RDS-04 the timer moves only without reduced motion and has a fixed value otherwise", () => {
    const [base, motion] = LANDING_CSS.split("@media (prefers-reduced-motion:no-preference){");
    expect(base).toContain(".timer{--tm:26;--ts:8;");
    expect(motion).toContain(".timer{animation:");
    expect(base).not.toContain("animation:");
    expect(LANDING_CSS).toContain(
      "@media (prefers-reduced-motion:reduce){.pausebtn{display:none}}",
    );
  });

  it("RDS-15 every animation and transition sits inside the reduced-motion guard", () => {
    const top = blocks(LANDING_CSS);
    const guards = top.filter((x) => x.prelude === "@media (prefers-reduced-motion:no-preference)");
    expect(guards).toHaveLength(1);
    const MOTION = /(?:^|[;{])\s*(?:animation|transition)(?:-[a-z-]+)?\s*:\s*([^;}]*)/g;
    for (const { prelude, body } of top) {
      if (guards.some((g) => g.prelude === prelude)) continue;
      for (const m of body.matchAll(MOTION)) {
        const decl = m[0].replace(/^[;{\s]+/, "");
        // Outside the guard, motion may only be stopped: by the pause rules or for print.
        const allowed =
          (prelude.startsWith("#pause:checked") &&
            /^(animation-play-state:paused!important|animation-delay:-3s!important|animation:none!important|animation-name:pop,none!important)$/.test(
              decl,
            )) ||
          (prelude === "@media print" && /^(animation|transition):none!important$/.test(decl));
        expect(allowed, `${prelude} { ${decl} }`).toBe(true);
      }
    }
    for (const name of ["rise", "lift", "arc", "grow", "pop", "fill", "pulse", "sweep"]) {
      expect(guards[0]?.body).toContain(`@keyframes ${name}{`);
    }
  });

  it("RDS-15 print shows the final state of every moment", () => {
    expect(LANDING_CSS).toContain(
      "@media print{*,*::before,*::after{animation:none!important;transition:none!important}}",
    );
  });

  it("RDS-15 content is visible without animation support: keyframes only start from hidden", () => {
    // Every keyframe sets only its `from` state, so the resting (and unsupported) state is
    // the normal layout; scroll reveals exist only under @supports (animation-timeline:view()).
    const keyframes =
      LANDING_CSS.match(/@keyframes (rise|lift|arc|grow|pop|fill)\{[^}]*\}\}/g) ?? [];
    expect(keyframes).toHaveLength(6);
    for (const k of keyframes) expect(k).not.toContain("to{");
    const supports = LANDING_CSS.indexOf("@supports (animation-timeline:view()){");
    expect(supports).toBeGreaterThan(0);
    expect(LANDING_CSS.indexOf("animation-timeline:view()")).toBeGreaterThan(supports);
  });

  it("RDS-15 transform and opacity only; no glow, blur or parallax", () => {
    const keyframes =
      LANDING_CSS.match(/@keyframes (rise|lift|arc|grow|pop|fill|pulse|sweep)\{.*?\}\}/g) ?? [];
    expect(keyframes).toHaveLength(8);
    for (const k of keyframes) {
      const props = [...k.matchAll(/([a-z-]+):/g)].map((m) => m[1]);
      expect(props.every((p) => p === "opacity" || p === "transform" || p === "scale")).toBe(true);
    }
    expect(LANDING_CSS).not.toMatch(/blur\(|box-shadow|background-attachment:fixed/);
  });

  it("RDS-15 Pause animations stops every moment and shows its final state", () => {
    // Time-based entrances jump to their end (no replay when unpaused); scroll-driven ones and
    // the bars are removed (final state); the loops freeze and their rings are hidden.
    expect(LANDING_CSS).toContain(
      "#pause:checked~main *,#pause:checked~main *::after{animation-play-state:paused!important}",
    );
    expect(LANDING_CSS).toContain(
      "#pause:checked~main :is(.in,.arc,.live){animation-delay:-3s!important}",
    );
    expect(LANDING_CSS).toContain(
      `#pause:checked~main :is(.bars i,.track i,${REVEAL}){animation:none!important}`,
    );
    expect(LANDING_CSS).toContain("#pause:checked~main :is(.dot,.bars i)::after{display:none}");
    // The hidden checkbox stays in the viewport, so clicking the label does not scroll to the top.
    expect(LANDING_CSS).toContain("#pause{position:fixed;top:0;left:0}");
    // The live bars keep `pop` (so unpausing does not replay it) and drop the scroll grow.
    expect(LANDING_CSS).toContain(
      "#pause:checked~main .live .bars .col i{animation-name:pop,none!important;animation-delay:-3s!important}",
    );
    // Bars fully on screen are at full height: the scroll range ends inside `entry`.
    expect(LANDING_CSS).toContain("entry calc(10% + var(--i)*8%) entry calc(52% + var(--i)*8%)");
    // Every animated selector in the guard is covered by one of those rules.
    const guard = blocks(LANDING_CSS).find(
      (x) => x.prelude === "@media (prefers-reduced-motion:no-preference)",
    );
    const animated = flatten(guard?.body ?? "")
      .filter(
        (r) => /(?:^|;)animation(?:-name)?:/.test(r.body) && !r.prelude.startsWith("@keyframes"),
      )
      .flatMap((r) => r.prelude.split(","));
    expect(animated.length).toBeGreaterThan(5);
    const reveal = REVEAL.split(",");
    for (const sel of animated) {
      const covered =
        sel === ".timer" ||
        [".in", ".arc", ".live"].includes(sel) ||
        reveal.includes(sel) ||
        /(\.bars .*|\.track )i$/.test(sel) ||
        /(\.dot|\.bars .*i)::after$/.test(sel);
      expect(covered, sel).toBe(true);
    }
  });

  it("RDS-15 the hero enters in order and the bars know their place in the week", () => {
    const order = [...html.matchAll(/class="[^"]*\bin\b[^"]*"(?: style="--d:(\d)")?/g)].map((m) =>
      Number(m[1] ?? 0),
    );
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(html).toContain(';--i:6"></i>');
    expect(LANDING_CSS).toContain(".dash{view-timeline:--dash}");
  });

  it("RDS-15 bars: spring growth one after another, a live sweep on today, staggered switch", () => {
    expect(LANDING_CSS).toContain("animation:pop .7s var(--spring) calc(.6s + var(--i)*70ms) both");
    // A view timeline follows the nearest scroll container; overflow:hidden on the hero stage or
    // panel would make that the panel itself, and the bars would never grow (review of #359).
    expect(LANDING_CSS).toMatch(/\.stage\{[^}]*overflow:clip/);
    expect(LANDING_CSS).toMatch(/\.live\{position[^}]*overflow:clip/);
    expect(LANDING_CSS).not.toMatch(/\.(stage|live)\{[^}]*overflow:hidden/);
    expect(LANDING_CSS).toContain(".live .bars .col.today i::after{");
    // Where scroll timelines exist, the hero bars grow as they come into view (often below the fold).
    const supports = LANDING_CSS.slice(
      LANDING_CSS.indexOf("@supports (animation-timeline:view()){"),
    );
    expect(supports).toContain(".live .bars{view-timeline:--live}");
    // On load they grow with `scale` (seen on tall screens), on scroll with `transform`.
    expect(supports).toContain("animation-timeline:auto,--live");
    expect(LANDING_CSS).toContain("animation:sweep 2.4s ease-in-out 1.6s infinite");
    expect(LANDING_CSS).toContain("transition:height .55s var(--spring) calc(var(--i)*50ms)");
    expect(html).toMatch(/--hm:\d+px;--i:6"><\/i>/);
    // Hover colour only on hover devices.
    const hover = LANDING_CSS.slice(LANDING_CSS.indexOf("@media (hover:hover){"));
    expect(hover).toContain(".bars .col:hover i{background:");
  });

  it("RDS-12 the proof strip: text, no third-party logos, a link to the public repository", () => {
    const strip = /<section class="proof"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    expect(strip).toContain(
      "Counts time on the sites you add, like LeetCode, NeetCode or YouTube.",
    );
    expect(strip).toContain(
      '<a href="https://github.com/vbenedito/careeros">Public code on GitHub</a>',
    );
    expect(html.toLowerCase()).not.toContain("open source");
    expect(strip).not.toContain("<img");
  });

  it("RDS-13 no goal, target or week-over-week claim on the page", () => {
    expect(html).not.toMatch(/\bgoals?\b|week-over-week|vs\.? last week|than last week/i);
  });

  it("RDS-14 SEO and files unchanged: title, description, one h1, canonical, Open Graph image", () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(`<title>${TITLE}</title>`);
    expect(html).toContain(`<meta name="description" content="${DESCRIPTION}">`);
    expect(html).toContain('<link rel="canonical" href="https://careeros.example/">');
    expect(html).toContain(
      '<meta property="og:image" content="https://careeros.example/opengraph-image">',
    );
  });

  it("RDS-02 the page uses self-hosted IBM Plex Sans (400, 500, 600) and no Mona Sans", () => {
    expect(LANDING_CSS).toContain('font-family:"IBM Plex Sans"');
    for (const w of ["400", "500", "600"]) {
      expect(LANDING_CSS).toContain(`url(/fonts/ibm-plex-sans-latin-${w}-normal.woff2)`);
      expect(() =>
        readFileSync(
          new URL(`../../public/fonts/ibm-plex-sans-latin-${w}-normal.woff2`, import.meta.url),
        ),
      ).not.toThrow();
    }
    expect(LANDING_CSS.match(/font-display:swap/g)).toHaveLength(3);
    expect(html).not.toMatch(/mona/i);
    expect(html).toContain(
      '<link rel="preload" href="/fonts/ibm-plex-sans-latin-400-normal.woff2"',
    );
    expect(LANDING_CSS).not.toMatch(/https?:\/\//);
  });

  it("RDS-02 durations and counters use tabular figures", () => {
    for (const sel of [
      ".timer{",
      ".stat b{",
      ".total{",
      ".bars .col b{",
      ".sites .row span:last-child{",
    ]) {
      const rule = LANDING_CSS.split("\n").find((l) => l.startsWith(sel)) ?? "";
      expect(rule, sel).toContain("tabular-nums");
    }
  });

  it("RDS-01 the palette repeats the dark tokens of tokens.css; no raw colour or glow elsewhere", () => {
    const tokens = readFileSync(
      new URL("../../../../packages/shared/theme/tokens.css", import.meta.url),
      "utf8",
    );
    const dark = /\.dark \{([\s\S]*?)\n\}/.exec(tokens)?.[1] ?? "";
    const tokenValue = (name: string) =>
      new RegExp(`--${name}:\\s*(oklch\\([^)]*\\))`).exec(dark)?.[1];
    const root = /:root\{([^\n]*)\}/.exec(LANDING_CSS)?.[1] ?? "";
    for (const name of [
      "background",
      "foreground",
      "card",
      "muted",
      "muted-foreground",
      "border",
      "input",
      "ring",
      "primary",
      "primary-foreground",
      "success",
      "warning",
    ]) {
      const mine = new RegExp(`--${name}:(oklch\\([^)]*\\))`).exec(root)?.[1];
      expect(mine, `--${name}`).toBeDefined();
      expect(mine, `--${name} equals the dark token`).toBe(tokenValue(name));
    }
    const rest = LANDING_CSS.replace(/:root\{[^\n]*\}/, "");
    expect(rest).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/i);
    expect(rest).not.toMatch(/box-shadow|text-shadow|gradient\(|blur\(/);
  });

  it("RDS-03 two levels of shape: sections without border, panels with a 1px token border", () => {
    expect(LANDING_CSS).toMatch(/\.live\{[^}]*border:1px solid var\(--border\)/);
    expect(LANDING_CSS).toMatch(/\.dash\{[^}]*border:1px solid var\(--border\)/);
    expect(LANDING_CSS).not.toMatch(/\.sect\{[^}]*border/);
  });

  it("LAND-08 RDS-15 visitors can pause all motion with a small icon that keeps its name", () => {
    const label = /<label for="pause"[\s\S]*?<\/label>/.exec(html)?.[0] ?? "";
    // Icon only on screen; the checkbox keeps the accessible name "Pause animations" (WCAG 2.2.2).
    expect(label).toContain('<span class="sr-only">Pause animations</span>');
    expect(label).toContain('title="Pause animations"');
    expect(label.match(/<svg [^>]*aria-hidden="true"/g)).toHaveLength(2);
    expect(LANDING_CSS).toContain("#pause:checked~main .pausebtn .i-play{display:block}");
    // 44 px touch target up to 768 px (RDS-06).
    expect(LANDING_CSS).toContain("@media (max-width:768px){.pausebtn{width:44px;height:44px}}");
    expect(LANDING_CSS).toContain("#pause:checked~main *");
  });

  it("LAND-05 CTAs: sign-in and the configured store link", () => {
    expect(html).toContain('href="/sign-in">Get started — it\'s free</a>');
    expect(html).toContain('href="https://chromewebstore.google.com/detail/x">Add to Chrome</a>');
  });

  it("LAND-03 the FAQ on the page is the FAQ content; sample totals add up", () => {
    for (const f of FAQ) expect(html).toContain(f.q.replaceAll("'", "&#39;"));
    const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
    expect(total(SAMPLE_WEEK)).toBe(400); // 6h 40m
    expect(html).toContain("6h 40m");
  });

  it("LAND-08 interactions are native controls with labels; motion respects reduced motion", () => {
    const ids = [...html.matchAll(/<input type="(?:checkbox|radio)"[^>]*\bid="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(ids).toEqual(["pause", "r-remembered", "r-measured"]);
    for (const id of ids) expect(html).toContain(`<label for="${id}"`);
    expect(html).toContain('<label for="r-remembered" class="chip">Remembered</label>');
    expect(html).toContain('<label for="r-measured" class="chip">Measured</label>');
    expect(html).toContain("@media (prefers-reduced-motion:no-preference)");
  });

  it("LAND-06 SEC-15 with analytics: exactly the script URL and the insights endpoint", () => {
    const csp = buildLandingCsp(true, "https://careeros.example/any/path");
    const directives = csp.split("; ");
    expect(directives).toContain("script-src https://careeros.example/_vercel/insights/script.js");
    expect(directives).toContain("connect-src https://careeros.example/_vercel/insights/");
    expect(directives).toContain("default-src 'none'");
    expect(directives).toContain(`style-src '${LANDING_STYLE_HASH}'`);
    const scriptSrc = directives.find((d) => d.startsWith("script-src")) ?? "";
    expect(scriptSrc).not.toContain("unsafe");
    expect(scriptSrc).not.toContain("'self'");
    // Same policy otherwise.
    expect(directives.filter((d) => !/^(script|connect)-src/.test(d))).toEqual(
      buildLandingCsp(true)
        .split("; ")
        .filter((d) => !d.startsWith("script-src")),
    );
  });
});

describe("landing limit numbers (ENT-10)", () => {
  const limit = ENTITLEMENTS.FREE_MAX_TRACKED_DOMAINS;
  const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
  /** The source without comments and without CSS numbers like `0.12`. */
  const code = (file: string) =>
    source(file)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("ENT-10 the landing content file has no literal 12 for the site limit", () => {
    expect(code("./content.ts")).not.toMatch(/(?<![\d.])12(?![\d.])/);
  });

  it("ENT-10 the landing page file does not type the site limit either", () => {
    expect(code("./page.ts")).not.toMatch(/up to \d+ sites/);
  });

  it("ENT-10 the steps and the FAQ show the number from ENTITLEMENTS", () => {
    expect(html).toContain(`Pick up to ${limit} sites, like LeetCode or NeetCode.`);
    expect(html).toContain(`Any site you add, up to ${limit}.`);
  });
});

/** Top-level CSS blocks (`prelude { body }`), found by brace depth. */
function blocks(css: string): Array<{ prelude: string; body: string }> {
  const out: Array<{ prelude: string; body: string }> = [];
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      if (depth === 0) open = i;
      depth++;
    } else if (css[i] === "}") {
      depth--;
      if (depth === 0) {
        out.push({ prelude: css.slice(start, open).trim(), body: css.slice(open + 1, i) });
        start = i + 1;
      }
    }
  }
  return out;
}

/** Every plain rule inside nested at-rules (`@media`, `@supports`). */
function flatten(css: string): Array<{ prelude: string; body: string }> {
  return blocks(css).flatMap((b) =>
    b.prelude.startsWith("@media") || b.prelude.startsWith("@supports") ? flatten(b.body) : [b],
  );
}
