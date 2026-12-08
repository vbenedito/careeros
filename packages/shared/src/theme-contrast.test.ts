/**
 * Chart colours (#76): every categorical chart colour reaches 3:1 (WCAG 1.4.11, non-text
 * contrast) against the card it is drawn on, in both themes, and no chart colour equals or sits
 * next to a status colour. Reads the real tokens, so a changed value fails here first.
 * The ratios are recorded in docs/design-system.md.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(import.meta.dirname, "../theme/tokens.css"), "utf8");

type Oklch = [number, number, number];

function block(selector: string): Record<string, Oklch> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("}", start));
  const tokens: Record<string, Oklch> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)) {
    tokens[m[1] as string] = [Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return tokens;
}

function toLab([l, c, h]: Oklch): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  return [l, c * Math.cos(rad), c * Math.sin(rad)];
}

/** OKLCH → relative luminance (sRGB, gamut-clipped). */
function luminance(color: Oklch): number {
  const [L, a, b] = toLab(color);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (x: number) => Math.min(1, Math.max(0, x));
  const r = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(a: Oklch, b: Oklch): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** Euclidean distance in OKLab (0.02 is about a just-noticeable difference). */
function distance(a: Oklch, b: Oklch): number {
  const [p, q] = [toLab(a), toLab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

const themes = { light: block(":root"), dark: block(".dark") };
const charts = [1, 2, 3, 4, 5, 6].map((n) => `chart-${n}`);

describe("chart colour contrast (#76)", () => {
  it("contrast math matches WCAG for black on white", () => {
    expect(contrast([1, 0, 0], [0, 0, 0])).toBeCloseTo(21, 1);
  });

  for (const [name, tokens] of Object.entries(themes)) {
    for (const chart of charts) {
      it(`${name}: --${chart} is at least 3:1 against --card`, () => {
        expect(contrast(tokens[chart] as Oklch, tokens.card as Oklch)).toBeGreaterThanOrEqual(3);
      });
    }

    it(`${name}: no chart colour is close to --warning, --success or --destructive`, () => {
      for (const chart of charts) {
        for (const status of ["warning", "success", "destructive"]) {
          expect(
            distance(tokens[chart] as Oklch, tokens[status] as Oklch),
            `--${chart} vs --${status}`,
          ).toBeGreaterThanOrEqual(0.08);
        }
      }
    });
  }

  it("the OS-dark fallback repeats the .dark chart values", () => {
    const media = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    for (const chart of charts) {
      const [l, c, h] = themes.dark[chart] as Oklch;
      expect(media).toContain(`--${chart}: oklch(${l} ${c} ${h});`);
    }
  });

  for (const [name, tokens] of Object.entries(themes)) {
    it(`${name}: the logo glyph (--brand-foreground) is at least 3:1 against its tile (--brand), #225`, () => {
      expect(
        contrast(tokens["brand-foreground"] as Oklch, tokens.brand as Oklch),
      ).toBeGreaterThanOrEqual(3);
    });
  }

  it("the OS-dark fallback repeats the .dark logo values", () => {
    const media = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    for (const t of ["brand", "brand-foreground"]) {
      const [l, c, h] = themes.dark[t] as Oklch;
      expect(media).toContain(`--${t}: oklch(${l} ${c} ${h});`);
    }
  });
});

/**
 * RDS-24 heatmap (#341): the steps are `--primary` at an alpha over `--card`, read from the
 * component's class names. Step 1, the lightest with study time, must stay visible against the
 * card and next to the empty step (`--muted`), in both themes; each step must be darker than the
 * one before. 1.5:1 is the floor for "visible next to its neighbour"; the legend, the numbers and
 * the accessible names carry the meaning, so colour is not the only signal.
 */
describe("heatmap step contrast (RDS-24)", () => {
  const source = readFileSync(
    resolve(import.meta.dirname, "../../../apps/web/lib/ui/heatmap.ts"),
    "utf8",
  );
  const alphas = [...source.matchAll(/\bbg-primary(?:\/(\d+))?(?=["\s])/g)].map((m) =>
    m[1] ? Number(m[1]) / 100 : 1,
  );

  /** OKLCH to gamma-encoded sRGB, gamut-clipped (how a browser composites an alpha colour). */
  function srgb([L, c, h]: Oklch): [number, number, number] {
    const [, a, b] = toLab([L, c, h]);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const lin = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((x) => Math.min(1, Math.max(0, x)));
    return lin.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)) as [
      number,
      number,
      number,
    ];
  }
  function lum(rgb: [number, number, number]): number {
    const [r, g, b] = rgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const ratio = (a: [number, number, number], b: [number, number, number]) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
    return (x + 0.05) / (y + 0.05);
  };
  const over = (fg: [number, number, number], bg: [number, number, number], alpha: number) =>
    fg.map((v, i) => v * alpha + (bg[i] as number) * (1 - alpha)) as [number, number, number];

  it("the component has four steps with study time, from light to full --primary", () => {
    expect(alphas).toEqual([0.35, 0.55, 0.75, 1]);
  });

  const chart = readFileSync(
    resolve(import.meta.dirname, "../../../apps/web/components/dashboard/activity-chart.tsx"),
    "utf8",
  );
  const otherDays = Number(/var\(--primary\) (\d+)%/.exec(chart)?.[1]) / 100;

  it("the focus chart draws the other days at 50 % --primary (today is full --primary)", () => {
    expect(otherDays).toBe(0.5);
    expect(chart).toMatch(/b\.isToday\s*\?\s*"var\(--primary\)"/);
  });

  for (const [name, tokens] of Object.entries(themes)) {
    it(`${name}: the focus chart's other-day bars are at least 2:1 against --card, today's bar stronger`, () => {
      const primary = srgb(tokens.primary as Oklch);
      const card = srgb(tokens.card as Oklch);
      const bar = ratio(over(primary, card, otherDays), card);
      expect(bar).toBeGreaterThanOrEqual(2);
      expect(ratio(primary, card)).toBeGreaterThan(bar * 1.8);
    });
  }

  for (const [name, tokens] of Object.entries(themes)) {
    const primary = srgb(tokens.primary as Oklch);
    const card = srgb(tokens.card as Oklch);
    const muted = srgb(tokens.muted as Oklch);
    const steps = alphas.map((a) => over(primary, card, a));

    it(`${name}: step 1 is at least 1.5:1 against --card and against the empty step`, () => {
      expect(ratio(steps[0] as [number, number, number], card)).toBeGreaterThanOrEqual(1.5);
      expect(ratio(steps[0] as [number, number, number], muted)).toBeGreaterThanOrEqual(1.5);
    });

    it(`${name}: each step is more visible than the one before`, () => {
      const against = steps.map((s) => ratio(s, card));
      for (let i = 1; i < against.length; i++) {
        expect(against[i] as number).toBeGreaterThan(against[i - 1] as number);
      }
    });

    it(`${name}: the full step keeps 3:1 against --card`, () => {
      expect(ratio(steps[3] as [number, number, number], card)).toBeGreaterThanOrEqual(3);
    });
  }
});
