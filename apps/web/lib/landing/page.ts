/**
 * The public landing page (LAND-01..08, ADR-0009): one static HTML document with its CSS inline
 * and no JavaScript of its own; when enabled, the only script is Vercel Web Analytics (SEC-15).
 * Interactions are native checkboxes and radios styled with CSS; motion is CSS only (the hero
 * timer, the entrance, scroll reveals and transitions of RDS-15) and stops under
 * prefers-reduced-motion or "Pause animations" (RDS-04, RDS-11, RDS-15).
 * RDS-01, RDS-02: the palette repeats the dark values of packages/shared/theme/tokens.css (a unit
 * test compares them); the font is self-hosted IBM Plex Sans.
 */

import { ANALYTICS_SCRIPT_PATH } from "@/lib/analytics/config";
import {
  DASHBOARD,
  DEMO_SAVED_PLAIN,
  DEMO_SAVED_WITH_PROBLEMS,
  DESCRIPTION,
  faqEntries,
  PRIVACY,
  REMEMBERED_WEEK,
  SAMPLE_SITES,
  SAMPLE_TODAY_SPLIT,
  SAMPLE_WEEK,
  STEPS,
  STUDY_HOURS,
  TITLE,
} from "./content";

export interface LandingOptions {
  /** Origin of the site, e.g. https://careeros-taupe.vercel.app (canonical, OG, JSON-LD). */
  siteUrl: string;
  /** Chrome Web Store listing (LAND-05). */
  installUrl: string;
  repositoryUrl: string;
  /** Google Search Console meta-tag token (LAND-09); omitted when not configured. */
  googleSiteVerification?: string | undefined;
  /** Load the Vercel Web Analytics script (SEC-15, ADR-0010); the CSP must allow it. */
  analytics?: boolean | undefined;
  /**
   * ENV-05c, PRB-23: the store has an extension that tracks problems, so the FAQ and the demo
   * label mention the opt-in problem name. Without it the copy reads as before #226.
   */
  problemTracking?: boolean | undefined;
  /**
   * ENV-05c, PRB-22: the store also has the extension that tracks NeetCode (0.3.1); FAQ 1 then
   * names both sites. Only meaningful with `problemTracking`.
   */
  problemTrackingNeetCode?: boolean | undefined;
  /**
   * ENV-05c, PSR-18, PSR-21: the store also has the extension with problem rules (0.4.0); FAQ 1
   * then adds the sites the user adds. Only meaningful with `problemTrackingNeetCode`.
   */
  problemRules?: boolean | undefined;
}

const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const duration = (min: number) =>
  min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m` : `${min}m`;
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * RDS-15 (3): the elements that rise in on scroll. One list feeds the reveal rule and the pause
 * rule, so a new reveal cannot be left running under "Pause animations".
 */
export const REVEAL =
  ".sect>h2,.hours .copy>h2,.faq>h2,.steps li,.callouts li,.dash,.hours .card,.privacy-grid>div";

export const LANDING_CSS = `
@font-face{font-family:"IBM Plex Sans";font-style:normal;font-weight:400;font-display:swap;src:url(/fonts/ibm-plex-sans-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Sans";font-style:normal;font-weight:500;font-display:swap;src:url(/fonts/ibm-plex-sans-latin-500-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Sans";font-style:normal;font-weight:600;font-display:swap;src:url(/fonts/ibm-plex-sans-latin-600-normal.woff2) format("woff2")}
:root{--background:oklch(0.17 0.005 265);--foreground:oklch(0.97 0 0);--card:oklch(0.23 0.02 265);--muted:oklch(0.27 0.015 265);--muted-foreground:oklch(0.72 0 0);--border:oklch(0.32 0.02 265);--input:oklch(0.36 0.02 265);--ring:oklch(0.72 0.14 265);--primary:oklch(0.72 0.14 265);--primary-foreground:oklch(0.17 0 0);--success:oklch(0.75 0.15 150);--warning:oklch(0.8 0.14 75);--sel:color-mix(in oklab,var(--primary) 22%,var(--card));--font:"IBM Plex Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--background);color:var(--foreground);font-family:var(--font);line-height:1.5}
a{color:var(--primary)}a:hover{color:var(--foreground)}
a:focus-visible,summary:focus-visible,.sr:focus-visible+.chip{outline:2px solid var(--ring);outline-offset:3px;border-radius:8px}
h1,h2,h3{margin:0;font-weight:600}
.wrap{max-width:1080px;margin:0 auto;padding:0 24px}
[id]{scroll-margin-top:96px}
.skip{position:absolute;left:16px;top:-80px;z-index:10;display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:999px;background:var(--foreground);color:var(--background);font-weight:500;text-decoration:none}
.skip:focus{top:16px;color:var(--background)}
.sect{padding-top:96px;padding-bottom:96px;display:flex;flex-direction:column;gap:40px}
.num{font-variant-numeric:tabular-nums}
.top{position:sticky;top:0;z-index:5;padding:16px 16px 0;pointer-events:none}
.pill{pointer-events:auto;max-width:1080px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 6px 6px 20px;border:1px solid var(--border);border-radius:999px;background:color-mix(in oklab,var(--card) 94%,transparent)}
.brand{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:17px;color:var(--foreground);text-decoration:none;white-space:nowrap}
.brand .mark{flex:none}.brand .os{color:var(--primary)}
.nav{display:flex;align-items:center;gap:4px;font-size:14px}
.nav a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;color:var(--muted-foreground);text-decoration:none;border-radius:999px}
.nav a:hover{color:var(--foreground)}
.nav a.btn-light{color:var(--background);padding:0 20px;font-weight:500}
@media (max-width:640px){.nav a:not(.btn){display:none}}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 24px;border-radius:999px;font-size:15px;font-weight:500;text-decoration:none}
.btn-light{background:var(--foreground);color:var(--background)}.btn-light:hover{color:var(--background);background:var(--muted-foreground)}
.btn-line{border:1px solid var(--input);color:var(--foreground)}.btn-line:hover{border-color:var(--foreground)}
.chip{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid var(--input);cursor:pointer;font-size:14px;user-select:none}
.sr{position:absolute;opacity:0;width:1px;height:1px}
#pause{position:fixed;top:0;left:0}
.sr:checked+.chip{background:var(--sel);border-color:var(--primary)}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.pausebtn{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;width:36px;height:36px;border-radius:999px;border:1px solid var(--input);color:var(--muted-foreground);cursor:pointer}
.pausebtn:hover{color:var(--foreground)}
@media (max-width:768px){.pausebtn{width:44px;height:44px}}
.pausebtn .i-play,#pause:checked~main .pausebtn .i-pause{display:none}
#pause:checked~main .pausebtn .i-play{display:block}
.hero{display:flex;flex-direction:column;align-items:center;text-align:center;gap:24px;padding-top:88px;padding-bottom:56px}
.badge{font-size:13px;color:var(--muted-foreground);border:1px solid var(--border);background:var(--card);border-radius:999px;padding:6px 14px}
h1{font-size:clamp(40px,6.4vw,72px);line-height:1.05;letter-spacing:-.02em;text-wrap:balance}
h1 span{display:block}h1 .l1{color:var(--muted-foreground)}
.lede{margin:0;font-size:18px;color:var(--muted-foreground);max-width:34em;text-wrap:pretty}
.ctas{display:flex;flex-wrap:wrap;justify-content:center;gap:12px}
@media (max-width:480px){.ctas{width:100%}.ctas .btn{flex:1 1 100%}}
.small{margin:0;font-size:13px;color:var(--muted-foreground)}
.stage{position:relative;overflow:clip;padding:56px 24px 0}
.arc{position:absolute;left:50%;top:24px;width:2400px;height:2400px;margin-left:-1200px;border-radius:50%;border-top:1px solid color-mix(in oklab,var(--primary) 50%,transparent);pointer-events:none}
.live{position:relative;max-width:1080px;margin:0 auto;border:1px solid var(--border);border-radius:20px;background:var(--card);overflow:clip}
.live-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:10px 16px;border-bottom:1px solid var(--border)}
.tabs{display:flex;flex-wrap:wrap;gap:6px;font-size:13px}
.tabs span{padding:6px 12px;border-radius:8px;color:var(--muted-foreground)}.tabs .on{background:var(--muted);color:var(--foreground)}
.sample{margin-left:auto;font-size:13px;color:var(--muted-foreground)}
.live-body{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:1px;background:var(--border);text-align:left}
.live-body>div{background:var(--card);padding:32px;display:flex;flex-direction:column;gap:16px}
.status{display:flex;align-items:center;gap:8px;font-size:14px}
.dot{width:8px;height:8px;border-radius:4px;background:var(--success);flex:none}
.timer{font-size:clamp(56px,8vw,96px);line-height:1;font-weight:500;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.label{font-size:14px;color:var(--muted-foreground)}
.stats{display:flex;flex-wrap:wrap;gap:16px 40px}
.stat{display:flex;flex-direction:column;gap:2px}
.stat b{font-size:26px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.stat.key b{color:var(--primary)}
.bars{display:flex;align-items:flex-end;gap:10px;height:140px}
.bars .col{flex:1 1 0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:8px;height:100%}
.bars .col i{display:block;width:100%;max-width:36px;border-radius:6px 6px 2px 2px;background:var(--muted)}
.bars .col.today i{background:var(--primary);position:relative;overflow:hidden}
.bars .col span{font-size:12px;color:var(--muted-foreground)}
.bars .col b{white-space:nowrap;font-size:12px;font-weight:500;font-variant-numeric:tabular-nums}
.proof{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:8px 32px;padding:56px 24px;color:var(--muted-foreground);font-size:15px}
.proof a{display:inline-flex;align-items:center;min-height:44px;text-decoration:none}
.proof a:hover{text-decoration:underline}
h2{font-size:clamp(28px,3.4vw,40px);line-height:1.12;letter-spacing:-.02em;text-wrap:balance}
.steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:16px}
.steps li{border:1px solid var(--border);border-radius:16px;padding:28px;display:flex;flex-direction:column;gap:10px}
.steps .n{font-size:14px;color:var(--primary);font-variant-numeric:tabular-nums}
.steps h3{font-size:20px}.steps p{margin:0;font-size:15px;color:var(--muted-foreground)}
.dash{border:1px solid var(--border);border-radius:20px;background:var(--card);overflow:hidden}
.dash-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:12px 20px;border-bottom:1px solid var(--border);font-size:14px}
.dash-head b{font-weight:600}.dash-head .sample{margin-left:auto}
.dash-grid{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:1px;background:var(--border)}
@media (max-width:720px){.dash-grid{grid-template-columns:minmax(0,1fr)}}
.dash-grid>div{background:var(--card);padding:24px;display:flex;flex-direction:column;gap:16px}
.dash-grid .wide{grid-column:1/-1}
.dash h3{font-size:15px;color:var(--muted-foreground);font-weight:500}
.dash .bars{height:160px}.dash .bars .col i{max-width:48px}
.sites{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:14px;font-size:15px}
.sites li{display:grid;gap:6px}
.sites .row{display:flex;justify-content:space-between;gap:12px}
.sites .row span:last-child{font-variant-numeric:tabular-nums;color:var(--muted-foreground)}
.track{height:6px;border-radius:3px;background:var(--muted)}.track i{display:block;height:6px;border-radius:3px;background:var(--primary)}
.today-split{margin:0;font-size:14px;color:var(--muted-foreground)}
.callouts{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:24px}
.callouts h3{font-size:17px}.callouts p{margin:4px 0 0;font-size:15px;color:var(--muted-foreground)}
.hours{flex-direction:row;flex-wrap:wrap;align-items:center;gap:48px}
.hours .copy{flex:1 1 340px;display:flex;flex-direction:column;gap:20px}
.hours .copy p{margin:0;font-size:17px;color:var(--muted-foreground);max-width:34em}
.tips{margin:8px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:18px}
.tips li{display:grid;grid-template-columns:28px 1fr;gap:12px}
.tips .n{font-size:14px;color:var(--primary);font-variant-numeric:tabular-nums;padding-top:3px}
.tips h3{font-size:17px}.copy .tips p{margin:2px 0 0;font-size:15px}
.card{flex:1 1 440px;min-width:0;padding:28px;border-radius:16px;border:1px solid var(--border);background:var(--card);display:flex;flex-direction:column;gap:18px}
.card h3{font-size:15px;font-weight:500;color:var(--muted-foreground)}
.between{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.chips{display:flex;flex-wrap:wrap;gap:10px}
.total{font-size:26px;font-weight:600;font-variant-numeric:tabular-nums}.total .hm{display:none}
.hbars .col i{height:var(--hr);background:color-mix(in oklab,var(--primary) 12%,transparent);border:1px dashed var(--primary)}
.hchart{display:flex;flex-direction:column;gap:16px}
#r-measured:checked~.hchart .hbars .col i{height:var(--hm);background:var(--primary);border-style:solid}
#r-measured:checked~.hchart .hm{display:inline}#r-measured:checked~.hchart .hr{display:none}
#r-remembered:checked~.hchart label[for=r-remembered],#r-measured:checked~.hchart label[for=r-measured]{background:var(--sel);border-color:var(--primary)}
#r-remembered:focus-visible~.hchart label[for=r-remembered],#r-measured:focus-visible~.hchart label[for=r-measured],#pause:focus-visible~main label[for=pause]{outline:2px solid var(--ring);outline-offset:3px}
.privacy-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:16px}
.privacy-grid>div{border:1px solid var(--border);border-radius:16px;padding:28px;display:flex;flex-direction:column;gap:12px}
.privacy-grid h3{font-size:17px}
.privacy-grid ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px;font-size:15px;color:var(--muted-foreground)}
.privacy-grid li{display:flex;gap:10px}
.privacy-grid li::before{content:"";flex:none;width:6px;height:6px;margin-top:9px;border-radius:3px;background:var(--success)}
.privacy-grid .no li::before{background:var(--muted-foreground)}
.privacy p{margin:0;font-size:17px;color:var(--muted-foreground);max-width:36em}
.privacy a{display:inline-flex;align-items:center;min-height:44px}
.faq{max-width:760px;margin:0 auto;padding:0 24px 96px;display:flex;flex-direction:column;gap:16px}
.faq h2{margin-bottom:8px}
details{border-bottom:1px solid var(--border);padding-bottom:14px}
summary{cursor:pointer;font-size:17px;font-weight:500;padding:10px 0}
details p{margin:6px 0 0;font-size:15px;color:var(--muted-foreground)}
.foot{border-top:1px solid var(--border)}
.foot .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:8px 24px;justify-content:space-between;font-size:14px;color:var(--muted-foreground);padding-top:16px;padding-bottom:16px}
.foot nav{display:flex;gap:8px 24px;flex-wrap:wrap}.foot a{display:inline-flex;align-items:center;min-height:44px;color:inherit}
@property --tm{syntax:"<integer>";inherits:false;initial-value:0}
@property --ts{syntax:"<integer>";inherits:false;initial-value:0}
.timer{--tm:26;--ts:8;counter-reset:tm var(--tm) ts var(--ts)}
.timer::after{content:counter(tm,decimal-leading-zero) ":" counter(ts,decimal-leading-zero)}
.dot{position:relative}
@media (prefers-reduced-motion:no-preference){
html{--ease:cubic-bezier(.2,.7,.2,1);--spring:cubic-bezier(.34,1.3,.64,1)}
.timer{animation:ts 60s steps(60,end) -8s infinite,tm 3600s steps(60,end) -1568s infinite}
@keyframes ts{from{--ts:0}to{--ts:60}}
@keyframes tm{from{--tm:0}to{--tm:60}}
.in{animation:rise .6s var(--ease) calc(var(--d,0)*70ms) both}
.arc{animation:arc 1s var(--ease) .2s both}
.live{animation:lift .8s var(--ease) .35s both}
.live .bars .col i{transform-origin:bottom;animation:pop .7s var(--spring) calc(.6s + var(--i)*70ms) both}
.live .bars .col.today i::after{content:"";position:absolute;left:0;right:0;bottom:0;height:35%;border-radius:inherit;background:color-mix(in oklab,var(--foreground) 22%,transparent);opacity:0;transform:translateY(100%);animation:sweep 2.4s ease-in-out 1.6s infinite}
.dot::after{content:"";position:absolute;inset:0;border-radius:inherit;background:inherit;animation:pulse 2.4s ease-out 1.4s infinite both}
.hbars .col i{transition:height .55s var(--spring) calc(var(--i)*50ms),background-color .3s,border-color .3s}
@keyframes rise{from{opacity:.01;transform:translateY(14px)}}
@keyframes lift{from{opacity:.01;transform:translateY(32px)}}
@keyframes arc{from{opacity:0;transform:scaleX(.6)}}
@keyframes grow{from{transform:scaleY(0)}}
@keyframes pop{from{scale:1 0}}
@keyframes fill{from{transform:scaleX(0)}}
@keyframes sweep{from{opacity:0;transform:translateY(100%)}30%,70%{opacity:1}to{opacity:0;transform:translateY(-200%)}}
@keyframes pulse{from{opacity:.5;transform:scale(1)}to{opacity:0;transform:scale(2.6)}}
@media (hover:hover){
.btn{transition:transform .15s var(--ease),background-color .15s,border-color .15s}.btn:hover{transform:translateY(-1px)}
.steps li,.privacy-grid>div{transition:border-color .2s}
.steps li:hover,.privacy-grid>div:hover{border-color:color-mix(in oklab,var(--primary) 45%,var(--border))}
:is(.live,.dash) .bars .col i{transition:background-color .2s}:is(.live,.dash) .bars .col:hover i{background:color-mix(in oklab,var(--primary) 55%,var(--muted))}:is(.live,.dash) .bars .col.today:hover i{background:color-mix(in oklab,var(--primary) 80%,var(--foreground))}:is(.live,.dash) .bars .col:hover span{color:var(--foreground)}
}
@supports (animation-timeline:view()){
${REVEAL}{animation:rise var(--ease) both;animation-timeline:view();animation-range:entry calc(5% + var(--d,0)*12%) entry calc(70% + var(--d,0)*12%)}
.steps li:nth-child(2),.callouts li:nth-child(2),.privacy-grid>div:nth-child(2){--d:1}
.steps li:nth-child(3),.callouts li:nth-child(3){--d:2}
.live .bars{view-timeline:--live}
.live .bars .col i{animation:pop .7s var(--spring) calc(.6s + var(--i)*70ms) both,grow var(--spring) both;animation-timeline:auto,--live;animation-range:normal,entry calc(10% + var(--i)*8%) entry calc(52% + var(--i)*8%)}
.dash{view-timeline:--dash}
.dash .bars .col i{transform-origin:bottom;animation:grow var(--spring) both;animation-timeline:--dash;animation-range:entry calc(25% + var(--i)*7%) entry calc(65% + var(--i)*7%)}
.dash .track i{transform-origin:left;animation:fill var(--ease) both;animation-timeline:--dash;animation-range:entry calc(40% + var(--i,0)*8%) cover calc(45% + var(--i,0)*8%)}
.sites li:nth-child(2) .track i{--i:1}.sites li:nth-child(3) .track i{--i:2}
}
}
#pause:checked~main *,#pause:checked~main *::after{animation-play-state:paused!important}
#pause:checked~main :is(.in,.arc,.live){animation-delay:-3s!important}
#pause:checked~main :is(.bars i,.track i,${REVEAL}){animation:none!important}
#pause:checked~main :is(.dot,.bars i)::after{display:none}
#pause:checked~main .live .bars .col i{animation-name:pop,none!important;animation-delay:-3s!important}
@media (prefers-reduced-motion:reduce){.pausebtn{display:none}}
@media print{*,*::before,*::after{animation:none!important;transition:none!important}}
`;

export function renderLanding({
  siteUrl,
  installUrl,
  repositoryUrl,
  googleSiteVerification,
  analytics,
  problemTracking = false,
  problemTrackingNeetCode = false,
  problemRules = false,
}: LandingOptions): string {
  const site = new URL(siteUrl).origin;
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const todayIndex = SAMPLE_WEEK.length - 1;
  const max = Math.max(...SAMPLE_WEEK);
  const weekTotal = duration(sum(SAMPLE_WEEK));
  const today = duration(SAMPLE_WEEK[todayIndex] ?? 0);
  const topDay = days[(SAMPLE_WEEK as readonly number[]).indexOf(max)] ?? "";
  const topDayName =
    {
      Mon: "Monday",
      Tue: "Tuesday",
      Wed: "Wednesday",
      Thu: "Thursday",
      Fri: "Friday",
      Sat: "Saturday",
      Sun: "Sunday",
    }[topDay] ?? topDay;
  const saved = problemTracking ? DEMO_SAVED_WITH_PROBLEMS : DEMO_SAVED_PLAIN;
  const bars = (px: number, withTotal: boolean) =>
    SAMPLE_WEEK.map(
      (m, i) =>
        `<div class="col${i === todayIndex ? " today" : ""}">${withTotal && i === todayIndex ? `<b>${today}</b>` : ""}<i style="height:${Math.max(2, Math.round((m / max) * px))}px;--i:${i}"></i><span>${days[i]}</span></div>`,
    ).join("");
  const steps = STEPS.map(
    (s, i) => `<li><span class="n">${i + 1}</span><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></li>`,
  ).join("");
  const siteMax = Math.max(...SAMPLE_SITES.map((x) => x.min));
  const sites = SAMPLE_SITES.map(
    (x) =>
      `<li><div class="row"><span>${esc(x.site)}</span><span>${duration(x.min)}</span></div><div class="track"><i style="width:${Math.round((x.min / siteMax) * 100)}%"></i></div></li>`,
  ).join("");
  const split = SAMPLE_TODAY_SPLIT.map((x) => `${x.site} ${x.min}m`).join(", ");
  const callouts = DASHBOARD.callouts
    .map((c) => `<li><h3>${esc(c.t)}</h3><p>${esc(c.d)}</p></li>`)
    .join("");
  const hmax = Math.max(...REMEMBERED_WEEK, ...SAMPLE_WEEK);
  const px = (m: number) => `${Math.round((m / hmax) * 150)}px`;
  const hours = SAMPLE_WEEK.map(
    (m, i) =>
      `<div class="col"><i style="--hr:${px(REMEMBERED_WEEK[i] ?? 0)};--hm:${px(m)};--i:${i}"></i><span>${days[i]}</span></div>`,
  ).join("");
  const remembered = duration(sum(REMEMBERED_WEEK));
  const measured = duration(sum(SAMPLE_WEEK));
  const nb = (t: string) => t.replace(" ", "&#160;");
  const tips = STUDY_HOURS.points
    .map(
      (p, i) =>
        `<li><span class="n">${i + 1}</span><div><h3>${esc(p.t)}</h3><p>${esc(p.d)}</p></div></li>`,
    )
    .join("");
  const counted = problemTracking
    ? [...PRIVACY.counted, PRIVACY.problemName(problemTrackingNeetCode)]
    : PRIVACY.counted;
  const list = (xs: readonly string[]) => xs.map((x) => `<li>${esc(x)}</li>`).join("");
  const faq = faqEntries(
    problemTracking,
    problemTracking && problemTrackingNeetCode,
    problemTracking && problemTrackingNeetCode && problemRules,
  )
    .map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`)
    .join("");
  const jsonLd = JSON.stringify([
    { "@context": "https://schema.org", "@type": "WebSite", name: "CareerOS", url: `${site}/` },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "CareerOS",
      url: `${site}/`,
      sameAs: [repositoryUrl],
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "CareerOS",
      applicationCategory: "BrowserApplication",
      operatingSystem: "Chrome (desktop)",
      description: DESCRIPTION,
      url: `${site}/`,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
  ]).replaceAll("<", "\\u003c");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(TITLE)}</title>
<meta name="description" content="${esc(DESCRIPTION)}">
<link rel="canonical" href="${esc(site)}/">${googleSiteVerification ? `\n<meta name="google-site-verification" content="${esc(googleSiteVerification)}">` : ""}
<meta name="theme-color" content="#0c0d10">
<link rel="preload" href="/fonts/ibm-plex-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/ibm-plex-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-icon.png">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(TITLE)}">
<meta property="og:description" content="${esc(DESCRIPTION)}">
<meta property="og:url" content="${esc(site)}/">
<meta property="og:image" content="${esc(site)}/opengraph-image">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="CareerOS: see where your study time really goes">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${jsonLd}</script>${analytics ? `\n<script defer src="${ANALYTICS_SCRIPT_PATH}"></script>` : ""}
<style>${LANDING_CSS}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<input type="checkbox" id="pause" class="sr">
<header class="top"><div class="pill">
<!-- The mark uses the dark-variant hex values: this page is dark only and static, with no design tokens. -->
<a class="brand" href="/"><svg class="mark" aria-hidden="true" viewBox="0 0 512 512" width="28" height="28"><rect width="512" height="512" rx="80" fill="#79a1fc"/><path d="M306.9 339.2A112 112 0 1 1 306.9 172.8" fill="none" stroke="#102252" stroke-width="84" stroke-linecap="round"/><circle cx="396" cy="256" r="58" fill="#102252"/></svg><span>Career<span class="os">OS</span></span></a>
<nav class="nav" aria-label="Main"><a href="#how">How it works</a><a href="#privacy">Privacy</a><a href="#faq">FAQ</a><a class="btn btn-light" href="/sign-in">Sign in</a></nav>
</div></header>
<main id="main">
<section class="wrap hero">
<span class="badge in">Study time tracker for interview prep</span>
<h1><span class="l1 in" style="--d:1">See where your study</span> <span class="in" style="--d:2">time really goes</span></h1>
<p class="lede in" style="--d:3">CareerOS counts your time on the sites you choose, like LeetCode and NeetCode, pauses when you step away, and ignores everything else.</p>
<div class="ctas in" style="--d:4"><a class="btn btn-light" href="/sign-in">Get started — it's free</a><a class="btn btn-line" href="${esc(installUrl)}">Add to Chrome</a></div>
<p class="small in" style="--d:5">Sign in with Google or GitHub. Chrome on desktop.</p>
</section>

<div class="stage">
<span class="arc" aria-hidden="true"></span>
<section class="live" aria-label="Live study time panel">
<div class="live-head">
<span class="tabs" aria-hidden="true"><span class="on">leetcode.com</span><span>neetcode.io</span><span>youtube.com</span></span>
<span class="sample">Sample data</span>
<label for="pause" class="pausebtn" title="Pause animations"><svg class="i-pause" aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor"/><rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor"/></svg><svg class="i-play" aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 4 2.5z" fill="currentColor"/></svg><span class="sr-only">Pause animations</span></label>
</div>
<div class="live-body" role="img" aria-label="Sample data: counting on leetcode.com, session 26 minutes. Today ${today}. This week ${weekTotal}, most on ${topDayName}. ${saved}">
<div>
<span class="status"><i class="dot"></i>Counting on leetcode.com</span>
<span class="timer" aria-hidden="true"></span>
<span class="label">This session</span>
</div>
<div>
<div class="stats"><span class="stat key"><span class="label">Today</span><b>${today}</b></span><span class="stat"><span class="label">This week</span><b>${weekTotal}</b></span></div>
<div class="bars">${bars(100, false)}</div>
</div>
</div>
</section>
</div>

<section class="proof" aria-label="Where it counts"><span>Counts time on the sites you add, like LeetCode, NeetCode or YouTube.</span><a href="${esc(repositoryUrl)}">Public code on GitHub</a></section>

<section id="how" class="wrap sect"><h2>How the study time tracker works</h2><ol class="steps">${steps}</ol></section>

<section id="dashboard" class="wrap sect">
<h2>${esc(DASHBOARD.heading)}</h2>
<div class="dash" role="img" aria-label="Sample dashboard: today ${today}, this week ${weekTotal}, one bar per day, and time by site: ${SAMPLE_SITES.map((x) => `${x.site} ${duration(x.min)}`).join(", ")}.">
<div class="dash-head" aria-hidden="true"><b>Dashboard</b><span>This week</span><span class="sample">Sample data</span></div>
<div class="dash-grid" aria-hidden="true">
<div class="wide"><div class="stats"><span class="stat key"><span class="label">Today</span><b>${today}</b></span><span class="stat"><span class="label">This week</span><b>${weekTotal}</b></span></div></div>
<div><h3>Focus time by day</h3><div class="bars">${bars(110, true)}</div><p class="today-split">Today: ${esc(split)}</p></div>
<div><h3>Time by site</h3><ul class="sites">${sites}</ul></div>
</div>
</div>
<ul class="callouts">${callouts}</ul>
</section>

<section id="study-hours" class="wrap sect hours">
<div class="copy"><h2>${esc(STUDY_HOURS.heading)}</h2><p>${esc(STUDY_HOURS.lede)}</p><ol class="tips">${tips}</ol></div>
<div class="card">
<h3>An example week, remembered and measured</h3>
<input type="radio" name="recall" id="r-remembered" class="sr" checked><input type="radio" name="recall" id="r-measured" class="sr">
<div class="hchart">
<div class="between"><div class="chips"><label for="r-remembered" class="chip">Remembered</label><label for="r-measured" class="chip">Measured</label></div><span class="total"><span class="hr">${remembered}</span><span class="hm">${measured}</span></span></div>
<div class="bars hbars" aria-hidden="true">${hours}</div>
<p class="small">Example data, not from real users. Remembered: an invented guess at the week, ${nb(remembered)}. Measured: the same sample week as counted, ${nb(measured)}.</p>
</div>
</div>
</section>

<section id="privacy" class="wrap sect privacy">
<h2>${esc(PRIVACY.heading)}</h2>
<p>${esc(saved)} ${esc(PRIVACY.ignoredNote)}</p>
<div class="privacy-grid">
<div><h3>Counted</h3><ul>${list(counted)}</ul></div>
<div class="no"><h3>Ignored</h3><ul>${list(PRIVACY.ignored)}</ul></div>
</div>
<a href="/privacy">${esc(PRIVACY.link)}</a>
</section>

<section id="faq" class="faq"><h2>Questions</h2>${faq}</section>
</main>
<footer class="foot"><div class="wrap"><span>© 2026 CareerOS</span><nav aria-label="Footer"><a href="/privacy">Privacy</a><a href="${esc(repositoryUrl)}">GitHub</a><a href="/sign-in">Sign in</a></nav></div></footer>
</body>
</html>
`;
}
