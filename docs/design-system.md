# Design system

Small and deliberate: one set of tokens, a handful of primitives, and a fixed way to compose
screens. Same rules in the popup and the dashboard.

## 1. Tokens — `packages/shared/theme/tokens.css`

The only place colors, radius and the font stack are defined. Names follow shadcn/ui, so the
dashboard's shadcn components use them as they are.

| Token | Use |
|---|---|
| `background` / `foreground` | Page surface and default text |
| `card` / `card-foreground` | Raised surfaces (the "Today" card, dashboard cards) |
| `muted` / `muted-foreground` | Secondary surfaces (bar tracks) and secondary text |
| `border`, `input`, `ring` | Dividers, field borders, focus outline |
| `primary` / `primary-foreground` | Main actions, links, bars |
| `brand` / `brand-foreground` | The logo mark only (#225): tile and glyph. Light: navy tile, pale-blue glyph. Dark: `primary` tile, navy glyph. Not for buttons or text |
| `destructive` | Deleting or discarding data (Delete account, Remove a site, Disconnect and delete unsynced time) |
| `success`, `warning` | Status only ("Tracking", "Not connected") |
| `chart-1` … `chart-6` | Categorical chart colours (donut slices; `chart-6` is "Other"); ≥ 3:1 against `card`, never a status colour (below) |
| `radius` | `rounded-sm` / `md` / `lg` derive from it |

### Chart colour contrast (#76)

Chart slices are graphical objects, so each colour must reach **3:1** against the card it is
drawn on (WCAG 1.4.11) and stay apart from the status colours, so data never reads as status.
`packages/shared/src/theme-contrast.test.ts` computes both from `tokens.css` (OKLCH → sRGB
luminance; distance in OKLab, minimum 0.08 to `--success`, `--warning`, `--destructive`) and
fails on drift. Values as of 2026-11-12:

| Token | Light value | vs `--card` (light) | Dark value | vs `--card` (dark) |
|---|---|---|---|---|
| `chart-1` | `oklch(0.5 0.17 265)` | 5.70:1 | `oklch(0.72 0.14 265)` | 6.72:1 |
| `chart-2` | `oklch(0.6 0.15 185)` | 3.16:1 | `oklch(0.75 0.12 185)` | 8.01:1 |
| `chart-3` | `oklch(0.65 0.16 60)` | 3.10:1 | `oklch(0.68 0.13 55)` (was `0.8 0.14 75` = `--warning`) | 5.64:1 |
| `chart-4` | `oklch(0.58 0.18 330)` | 4.32:1 | `oklch(0.72 0.16 330)` | 6.33:1 |
| `chart-5` | `oklch(0.6 0.15 145)` | 3.40:1 | `oklch(0.85 0.16 125)` (was `0.75 0.14 145`, ≈ `--success`) | 11.08:1 |
| `chart-6` ("Other") | `oklch(0.6 0.01 265)` (was `0.75`: 2.04:1) | 3.62:1 | `oklch(0.56 0.01 265)` (was `0.5`: 2.82:1) | 3.63:1 |

Smallest OKLab distance to a status colour: light `chart-3`↔`warning` 0.100, `chart-5`↔`success`
0.082; dark `chart-2`↔`success` 0.086, `chart-3`↔`destructive` 0.089, `chart-3`↔`warning` 0.129.
The legend repeats every slice as text, so colour is never the only signal.

### Type (RDS-02, #339)

The web app uses **IBM Plex Sans** (SIL OFL 1.1), self-hosted: Latin subset, weights 400, 500 and
600 as woff2 in `apps/web/public/fonts/` with its licence (`IBM-PLEX-SANS-LICENSE.txt`), declared
with `@font-face` and `font-display: swap` in `apps/web/app/globals.css`. The CSP stays
`font-src 'self'`; there is no font CDN. `globals.css` sets `--font-sans` for the web app to Plex
Sans followed by the system stack; `tokens.css` keeps the system stack for the extension popup.
Every number that can change (durations, counts, timers, dates in tables) uses `tabular-nums`.
Sentence case, no all-caps labels. The landing page uses it too (RDS-b, #340): Latin 400, 500 and 600, with `font-display: swap`, declared in its own inline stylesheet.

Light and dark values live side by side. The dashboard switches with a `.dark` / `.light` class
(next-themes); the popup follows the OS.

The landing page (`/`, LAND) is the exception: it is dark only and defines its own small palette
as CSS variables inside its inline stylesheet (`apps/web/lib/landing/page.ts`), not from
`tokens.css`. Since RDS-b the variables repeat the `.dark` token values with the token names, and a unit test (`RDS-01`) fails when they drift or when a raw colour appears below `:root`. The type is IBM Plex Sans.

**Rule:** components use token utilities (`bg-card`, `text-muted-foreground`, `border-border`)
— never raw colors (`#fff`, `text-gray-500`, `oklch(...)`).

## 2. Primitives

| App | Where | What |
|---|---|---|
| Popup | `apps/extension/src/popup/ui/` | `Button` (primary · outline · ghost · subtle · link · link-xs · destructive · destructive-ghost; sm · md · icon), `Card`, `Meter`, `Switch`, `Input`, `cn` |
| Dashboard | `apps/web/components/ui/` | shadcn/ui-style components on Radix (`button`, `card`, `input`, `dialog`, `skeleton`, `tooltip`, `sheet`, `dropdown-menu`, `sidebar` (the drawer below 1024 px)), written into the repo, using the same tokens; app-level pieces (rail and drawer content, top bar, theme toggle) in `components/app/`; one folder per page for its blocks (`components/dashboard/`, `components/settings/`) |

Interaction defaults live in `packages/shared/theme/interaction.css`, imported by both apps after the tokens: every clickable control (buttons, `role="button"`/`switch`/`menuitem…`/`tab`, `summary`) shows the **pointer** cursor and disabled ones show **not-allowed** (#94; Tailwind v4 no longer gives buttons the pointer). Links get the pointer from the browser.

**Dangerous actions are red** (#95): every control that deletes or discards data uses `destructive` (filled, for the final confirmation and for "Delete account") or `destructive-ghost` (red text/icon, for inline actions such as removing a site). Disconnecting or signing out is not deletion and stays neutral; when disconnecting would discard unsynced time, the confirming button is `destructive`. The label always says what happens ("Remove leetcode.com"); colour is never the only signal.

### Redesign components (RDS-05, #339)

Built in `apps/web/components/ui/`, each with a pure view-model in `apps/web/lib/ui/` and a unit
test named after its RDS ID. The dashboard, Settings and Connect adopt them in RDS-c (#341): `SideRail` and the drawer, `TodayStrip`, `Panel` (focus chart, time by site, problems, study calendar) and `Heatmap`; the admin adopts the rest in RDS-d..f.

| Component | View-model | What it is |
|---|---|---|
| `SideRail` | `rail.ts` | Icon + label links, shown from 1024 px (`lg`). The active item has `aria-current="page"`, a bar and heavier text, so colour is not the only mark. Links are at least 44 px (`min-h-11`) |
| `TodayStrip`, `BigStat` | `today-strip.ts`, `stat.ts` | A bordered strip of big numbers (label, value, optional sub-line). Today, the period total, problems studied (hidden while tracking is off), extension status. `--primary` only on the one figure that matters |
| `StatusWord` | `status-word.ts` | An icon and a word; tones `success`, `warning`, `danger`, `pending`, `neutral`. Colour supports the word, never replaces it |
| `LaneCalendar` | `lane-calendar.ts` | One row per lane (network), one column per day, as a table that scrolls inside its own box. A day with no entry on any lane is said in words under it |
| `Heatmap` | `heatmap.ts` | 12 weeks (84 days, today last, weeks start Monday). Four steps of `--primary` at 35, 55, 75 and 100 % over the card, and an outlined `bg-muted` square for none (see below), legend "Less … More", each square named "Tue, Dec 1: 1h 12m", and the numbers in words and a table under "Details" |
| `Panel` | `panel.ts` | Title (an `h2`, or `h3` with `headingLevel={3}`), body, empty state, and error state that shows the HTTP status only. 1 px `--border`, no shadow. Two levels of shape only: sections without border, panels with one (RDS-03) |

Heatmap steps (RDS-24; `packages/shared/src/theme-contrast.test.ts` recomputes them from `tokens.css`
and fails on drift): step 1 (35 %) is 1.69:1 against `--card` in light and 1.96:1 in dark, and
1.59:1 / 1.75:1 against the empty step; each step is darker than the one before; the full step is
5.70:1 / 6.72:1. The floor for step 1 is 1.5:1 (it must show next to the empty step; the legend,
the "Details" table and each square's accessible name carry the numbers). Squares are not tab stops.

Why step 1 (35 %, about 1.7:1 in light and 2:1 in dark) is enough: a square never carries data by
colour alone. Every square has an accessible name ("Tue, Dec 1: 1h 12m") and a hover `title`, and
the same numbers are in the "Details" table, which is where keyboard and screen reader users read
them (the squares are not tab stops). The empty step has a 1 px `--border` ring, so it stays
visible next to step 1. The focus chart's non-today bars use `--primary` at 50 % (2.17:1 light,
2.68:1 dark, tested) against today's full `--primary`.

Frame (RDS-20): from 1024 px (`RDS_RAIL_MIN`) an icon rail (`SideRail`: logo, Dashboard, Diagnosis
(when released, DGN-56), Settings, user menu); below it a top bar with the menu button that opens the drawer (`Sidebar`, a `Sheet`
with the same links, at least 44 px each). The top bar holds the page title (`h1`), the page's
actions (the period selector) and the theme toggle.

Diagnosis (#325) adds no primitive. Its blocks are in `components/diagnosis/`. A topic status is a
`StatusWord` (Strength `success`, Gap `warning`, Steady `neutral`); "Not enough data" is text in a
dashed outline with no status colour (DGN-48). The topic table is a real `<table>` that wraps each row
to two columns below 768 px.

All use token utilities only (the unit test `RDS-01` scans them for raw colours and effects).
Controls are at least 44 px tall up to 768 px; wide content scrolls inside its own box (RDS-06).

A primitive owns its look (variants, sizes, focus, disabled state). Screens never restyle a
primitive beyond layout classes (margin, width, alignment).

## 3. Composition

```
App shell (data, clock, routing)
  └─ views/       one per screen: layout only (`MainView`, `SettingsView`)
       └─ components/  one per block of the spec (StatusSection, TodayCard, TopSites, SyncFooter)
            └─ ui/        primitives (Button, Card, Meter, …)
```

- **Logic stays out of components.** Values come from pure, unit-tested functions
  (`lib/popup-view.ts`; dashboard data transforms in #22). Components only render.
- **Data access goes through one adapter** per app (`popup/data.ts`), so components are tested
  with fixtures.

## 4. Conventions

- **Type:** `text-xs` (captions, footer) · `text-sm` (body) · `text-base` (titles) · `text-4xl` (the
  one headline number).
- **Headings (#78):** one `h1` per page (the header title); each card's `CardTitle` is an `h2`:
  `variant="label"` (default) is the quiet caption above a metric, `variant="section"` a page
  section title (Settings); a heading inside a card is an `h3` in `text-sm font-medium`, never
  larger than its `h2`. `tabular-nums` for every duration.
- **Spacing:** multiples of the Tailwind scale; sections in a view use `gap-3`, items inside a
  block `gap-1.5`/`gap-2`.
- **Durations:** always `formatDuration` from `@careeros/shared` (EXT-UI-02).
- **Accessibility (EXT-UI-09):** real `<button>`s with text (icon-only buttons need
  `aria-label`); status is text, never color alone; bars are decorative next to a text value;
  `:focus-visible` outline from `ring`; contrast ≥ WCAG AA in both themes.
- **Copy:** short, sentence case, no exclamation marks; errors say what to do next.
