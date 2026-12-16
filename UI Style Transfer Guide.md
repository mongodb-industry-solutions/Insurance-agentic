# UI Style Transfer Guide

Purpose: restyle an existing Next.js/React app so it looks and behaves like the Leafy Health Insurance demo. Everything below is domain-agnostic. Replace the content, keep the look. All values were taken from the source (`frontend/app/globals.css`, `components/about/About.module.css`, `components/dataLayerView/*`, etc.).

Stack of the reference: Next.js (App Router), React, plain **CSS Modules** (one `.module.css` per component), design tokens as CSS variables in `globals.css`, `@leafygreen-ui/*` only for icons/modals. No Tailwind utility classes in practice. Inline SVG for diagrams, no chart or diagram libraries. Motion is CSS-only plus tiny hooks.

---

## 1. Design principles (the "feel")

1. **Editorial serif for content, quiet sans for chrome.** Headings and narrative are serif; labels, buttons, captions, body paragraphs in cards are sans.
2. **MongoDB green as the only brand colour**, on a mostly white/near-white canvas. Dark forest green is used for emphasis bands (header, "why" section, CTA).
3. **Two surface personalities:**
   - **"Tell me more" (About page): expressive marketing style.** Soft shadows, gradients, scroll-reveal, pill buttons, big serif headlines, alternating section backgrounds.
   - **"Data layer" (Behind the scenes): flat technical style.** No gradients, no shadows, no glow. 1px borders, 8-12px radii, tinted fills for state, monospace for identifiers/JSON.
4. **Everything interactive is explained by motion**: arrows animate when active, content blur-swaps on change, progress bars fill, cards lift on hover.
5. **Colour carries meaning**, never decoration: green = active/insurance/success, purple = clinical/care, orange = human decision, amber = shared record/trace, ink-navy = database. A legend always explains the colours.
6. Accessibility baked in: `:focus-visible` outlines, `aria-pressed`/`aria-selected`/`aria-current`, `role=tablist`, `prefers-reduced-motion` disables every animation.

---

## 2. Design tokens

### 2.1 Global tokens (`:root`)

```css
:root {
  --font-serif: var(--font-pt-serif), Georgia, "Times New Roman", serif;
  --font-sans:  var(--font-inter), Helvetica, Arial, sans-serif;
  /* code font: --font-code = Source Code Pro (400, 600) */

  --color-green: #00684a;          /* primary brand / CTAs / active */
  --color-green-dark: #00453a;     /* app header bg, dark sections, hover */
  --color-green-soft: #1a7a5e;     /* "done" states, gradient start */
  --color-green-tint: #e3fcf7;     /* selected/active backgrounds, tags */
  --color-charcoal: #1a1a1a;       /* body text */
  --color-muted: #666666;          /* secondary text */
  --color-border: #e0e0e0;
  --color-fill: #f0f0f0;           /* subtle button / hover fill */
  --color-danger: #db3030;
  --color-orange: #d9650a;         /* human decision / denial */
  --color-orange-dark: #8a3b00;
  --color-orange-tint: #fff0e0;

  --page-max-width: 1280px;
  --page-padding-x: 64px;          /* marketing pages */
  --app-padding-x: 44px;           /* app shell */
}
@media (max-width: 640px) { :root { --page-padding-x: 24px; --app-padding-x: 20px; } }

html, body { margin: 0; background: #fff; color: var(--color-charcoal);
  font-family: var(--font-serif); -webkit-font-smoothing: antialiased; }
```

Note: body default font is the **serif**; sans is opted into per component.

### 2.2 Fonts (via `next/font/google`)

| Role | Font | Weights |
|---|---|---|
| Content, headings, narrative | **PT Serif** | 400, 700, italic |
| UI chrome, labels, buttons, card body, captions | **Inter** | variable |
| Identifiers, JSON, code chips, operations | **Source Code Pro** (`--font-code`) | 400, 600 |
| Elapsed timers/IDs on dashboard (fallback) | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | |

Expose them as CSS variables on `<html className={...variable}>` and `display: "swap"`.

### 2.3 Data-layer local palette (LeafyGreen values, scoped on the view root)

```css
--green-dark3:#023430; --green-dark2:#00684a; --green-light2:#c0fae6; --green-light3:#e3fcf7;
--gray-base:#889397; --gray-light1:#c1c7c6; --gray-light2:#e8edeb; --gray-light3:#f9fbfa;
--gray-dark1:#5c6c75; --gray-dark2:#3d4f58; --ink:#001e2b;   /* MongoDB navy, text + dark blocks */
```
Page background is `--gray-light3` (#f9fbfa), cards are white.

### 2.4 Semantic category colours

Reuse this "N categories, each with colour + tint + strong tint" pattern for any taxonomy in the new demo:

```js
MEMORY_TYPES = {
  episodic:   { color:"#1254B7", tint:"#E1F7FF", tintStrong:"#C3E7FE" },  // blue
  procedural: { color:"#5E0C9E", tint:"#F9EBFF", tintStrong:"#F1D4FD" },  // purple
  semantic:   { color:"#00684A", tint:"#E3FCF7", tintStrong:"#C0FAE6" },  // green
  taxonomic:  { color:"#944F01", tint:"#FEF7DB", tintStrong:"#FFEC9E" },  // amber/brown
}
```
- `color` = text on chip + 8x8 swatch square (radius 2px).
- `tint` = chip background.
- `tintStrong` = highlighted lines inside JSON.

Actor/role colours on the About page: Insurance = green (#00684a on #e3fcf7), Care/clinical = purple (#7c4dff, tint #efe9ff, text #4a2bb0), Human = orange (#d9650a, tint #fff0e0, text #8a3b00), Shared trace = amber (#d9a000, fill #fff7e6 / #ffefc2, text #6b4d00), Database = navy `#001e2b` fill with `#9fc5b8` subtext and `#9fe8c6` mono text.

JSON syntax colours: key `#083c90`, string `#1c6b3a`, number `#944f01`, literal `#5e0c9e`, punctuation `--gray-dark1`.

---

## 3. Shared chrome

### 3.1 Marketing header (`Header`)
- Flex, space-between, `max-width:1280px`, padding `28px 64px`. MongoDB logo 32px high left.
- Nav links: Inter 15px/500, `--color-muted`, hover charcoal, 150ms.
- Action button: **pill** (`border-radius:999px`), Inter 17/600, white on `--color-green`, padding `14px 28px`, shadow `0 6px 18px rgba(0,104,74,.28)`, hover: `--color-green-dark`, `translateY(-1px)`, shadow `0 10px 24px rgba(0,104,74,.35)`. Optional leading `←`/trailing `→`.
- **Subtle variant**: 14px, padding `9px 20px`, charcoal on `--color-fill`, no shadow, hover `#e2e2e2`.

### 3.2 App header (`AppHeader`)
- Full-width dark-green band: `background-color:#00453a` + a dark-green artwork image `background-size:cover; position:center right` (any subtle dark-green abstract texture works). Padding `24px 44px`.
- Left: white leaf glyph (30px) + wordmark PT Serif 21px/700 white.
- Right: **icon-over-label actions**. 40px circle icon (white outline icon, or *filled* white circle with dark-green icon for primary), 12px Inter/500 white label beneath. Hover: translucent white `rgba(255,255,255,.18)`, filled variant goes `#e3fcf7`. Focus ring white 2px.
- The "Data layer" / "Dashboard" toggle lives here (swaps the page; the data view stays mounted but `hidden`).

### 3.3 Buttons (global conventions)
- Marketing: pill, 15px/600, padding `13px 24px`. Primary = solid green + soft green shadow; Secondary = transparent with `1.5px solid green` text green, hover `green-tint`; Ghost = same as secondary at 14px, padding `8px 20px`.
- Data-layer: **rectangular 8px radius**, height 44px, 14px/500, 1px `--gray-base` border, white; primary = filled `#00684a`, 600 weight; disabled `opacity:.45`.
- Hover feedback: `translateY(-1px)` + shadow on marketing buttons; tint swap on flat ones. Transitions 150ms ease.

### 3.4 Modals / overlays
- Story carousel / generic veil: `rgba(0,0,0,.6)` + `backdrop-filter: blur(4px)`, fade in 300ms; card scales from .95 (`cardIn` 280ms). Floating white circular arrow buttons (56px, green icon, shadow `0 6px 18px rgba(0,0,0,.25)`, hover scale 1.06) outside the card; dot pager 10px circles; outlined translucent "exit" pill under dots.
- Process overlay panel: backdrop `rgba(16,24,20,.42)` + `blur(7px) saturate(.9)`; panel 18px radius, white, border `rgba(255,255,255,.6)`, shadow `0 1px 2px rgba(10,20,15,.2), 0 24px 60px rgba(10,20,15,.3)`, enters with `translateY(14px) scale(.985)` over 280ms `cubic-bezier(.22,.61,.36,1)`. Header pinned (title PT Serif 22/700 green, mono elapsed timer), thin 6px green gradient progress bar, two-column body `268px | 1fr` with independent scrollers (`scrollbar-width: thin`).
- Document dialog (data layer): backdrop `rgba(0,30,43,.55)` (navy), 12px radius, header with serif 28px title, chip meta row, **red circular close button** (32px, `#b1362e`, hover `#8f2a24`), Esc and backdrop click close, body scroll locked, focus returns to opener.
- Info tooltip ("i" button): 20px circle, grey `#8a948f`, hover/open → green on green-tint; popup white, 1px border, 10px radius, shadow `0 8px 22px rgba(0,0,0,.14)`, Inter 12px/1.5, `max-width:270px`, 140ms pop-in (`translateY(-3px)`), auto-flips above and slides to stay inside its dialog, opens on hover/focus, pins on click, closes on Esc/outside click.

---

## 4. "Tell me more" = the About page (marketing style)

Page structure, top to bottom. Each section is `padding: 88px 0` (64px on mobile) with a `.container` (max 1280, side padding 64).

1. **Hero ("top")** - header and hero share one background so they read as one surface:
   `radial-gradient(900px 380px at 85% -10%, rgba(0,237,100,.14), transparent 70%), linear-gradient(180deg,#f4fbf8 0%,#fff 100%)`, `overflow:hidden`.
   - Eyebrow: Inter 12px/600, uppercase, letter-spacing `.12em`, green.
   - H1: PT Serif 700, `clamp(34px,5vw,56px)`, line-height 1.1, max-width 880.
   - Lead: Inter 19px/1.65, muted, max-width 760.
   - Two CTAs: primary pill + secondary outline pill (gap 14).
   - **Stats row**: 4-column grid (2 on tablet), gap 16. Each stat: white card, 1px border, 16px radius, padding `22px 20px`, big number PT Serif 40/700 green, label Inter 14 muted; hover lifts `-3px` + `0 12px 28px rgba(0,69,58,.1)`.
2. **Problem cards** (white section): 3-column grid, gap 20. Card: white, 1px border, **4px green top border**, 14px radius, padding 26; title PT Serif 22, text Inter 15/1.6 muted.
3. **Interactive architecture diagram** (section bg `#f7fbf9`, "tinted"): see 4.1.
4. **Auto-playing stage walkthrough**: see 4.2.
5. **"Why X" feature explorer** on a **dark-green band** (`#00453a`, white text, eyebrow `#71f6ba`, lead `#c5e4d8`): see 4.3.
6. **Data model**: two cards joined by an animated dashed bridge: see 4.4.
7. **Governance list** (tinted bg): 2-column grid of white cards, each a 34px solid green numbered circle + 15.5px text; staggered reveal (80ms per item).
8. **Tech stack chips + CTA**: pill chips (Inter 14/500, 1px border, padding `9px 18px`, hover → green-tint + green border). CTA block: radius 22, `linear-gradient(135deg,#00453a,#00684a)`, white serif title `clamp(24px,3vw,32px)`, white pill button with dark-green text.

**Section header pattern (`SectionHead`)**: eyebrow (uppercase tracked green) -> H2 (PT Serif 700, `clamp(26px,3.4vw,38px)`) -> lead (Inter 17px muted), `max-width:720`, margin-bottom 40.

**Scroll reveal (`Reveal`)**: IntersectionObserver, threshold .12, fires once. Hidden state `opacity:0; translateY(18px)`, `transition: opacity 600ms, transform 600ms`, optional `transitionDelay` (stagger 80-120ms). Only hidden after JS confirms it can reveal (`data-ready`/`data-visible` attributes), so no-JS and reduced-motion show everything.

**Shared card surface** (`diagramCard`, `detailCard`, `flowCard`): white, 1px `#e0e0e0`, **18px radius**, padding 24, shadow `0 10px 30px rgba(0,69,58,.06)` (a very soft green-tinted shadow).

### 4.1 Architecture diagram (interactive SVG)
- One `<svg viewBox="0 0 900 440">` scaled to width. Left column (diagram card) and right column (detail card): `grid-template-columns: minmax(0,1.7fr) minmax(280px,1fr)`, gap 24.
- Nodes = `<g role="button" tabIndex=0>` with `<rect>` (rx 12, rx 14 for DB) + centred title (Inter 15/600) and subtitle (11.5px muted). Four node kinds:
  - app: white fill, green 2px stroke
  - agent: `#e3fcf7` fill, green stroke
  - db: `#001e2b` fill, white title, `#9fc5b8` subtitle
  - trace: `#fff7e6` fill, `#d9a000` stroke
- **Selection happens on hover, click and Enter/Space.** The active node gets a drop-shadow `drop-shadow(0 6px 10px rgba(0,69,58,.25))`, thicker stroke (3) and a deeper fill (`#c9f5e8`, `#0b3a4e`, `#ffefc2`).
- Edges = `<path>` straight lines or cubic curves, grey `#b8c4c2`, 2px, `stroke-dasharray: 6 6`. Each node lists its connected edges; those edges turn **green, 3px, and animate marching ants**: `animation: flow 1.1s linear infinite` with `to { stroke-dashoffset: -24 }`.
- Detail card re-mounts via `key={active}` and plays a 280ms fade-up (`swap`: `opacity 0 -> 1`, `translateY(8px) -> 0`). It contains a small pill tag (uppercase 11px/600, `.08em` tracking, colour matched to node kind), a serif 22px title and Inter 15/1.7 muted body. Hint under the SVG: "Hover or select a component to see its role." (13px muted, centred).
- Data shape to copy: `NODES = { id: {x,y,w,h,kind,title,sub,edges:[...],detail:{heading,body}} }` and `EDGES = { id: "SVG path d" }`. Adding a node = adding data, no JSX.

### 4.2 Stage walkthrough (auto-playing stepper)
- Flow card padding 32. Stepper: `grid-template-columns: repeat(6,1fr)`, gap 10 (3 columns on tablet).
- Step button: `#f7f7f7` bg, 2px transparent border, 12px radius, padding `14px 6px`, 30px numbered circle (grey `#dcdcdc`), 11px/600 name. Hover `translateY(-2px)`.
- States: **done** = circle `#1a7a5e`; **active** = bg `#e3fcf7`, border green, circle green, label dark green. Active colour follows the actor: purple (`#efe9ff`/`#7c4dff`) and orange (`#fff0e0`/`#d9650a`).
- Body: actor pill (uppercase 12px/600, `.06em`), then a **PT Serif 20px / 1.55** sentence, 280ms `swap` animation on change, `min-height:96`.
- Autoplay: `setInterval(3200ms)` cycling; clicking any step pauses. Footer row: top border, 13.5px muted note + ghost **Pause/Play** pill.

### 4.3 Feature explorer ("Where X shines", on dark green)
- 2-column grid `minmax(280px,1fr) | minmax(0,1.5fr)`, gap 24.
- Left: vertical `role=tablist` of cards. Each: `rgba(255,255,255,.06)` bg, `1px solid rgba(255,255,255,.14)`, 14px radius, padding `14px 18px`, 42px rounded-square icon (`rgba(113,246,186,.18)` bg, `#71f6ba` glyph), title Inter 15.5/600 + 13px summary at 75% opacity. Hover: lighter bg and **`translateX(4px)`**. Active: **solid white card, charcoal text, `translateX(6px)`**, icon becomes green-tint/green.
- Right panel: white, 18px radius, padding 36, `overflow:hidden`. Giant faint glyph (110px, `#e3fcf7`) pinned top-right as decoration; serif 28px title, Inter 16 body, then an **"In this demo" row**: uppercase 12px label + dark-navy `code` chip (`#001e2b` bg, `#9fe8c6` text, 8px radius, padding `5px 12px`).

### 4.4 Data model card pair
- Grid `1fr auto 1fr`. Two cards (18px radius, 28 padding, 1px border) with a **5px coloured top border** (green and purple `#7c4dff`), serif 22px title, 13px muted "who accesses", collection names as mono chips (`#f0f4f3`, 8px radius, 13px). Hover lifts `-4px` with `0 16px 34px rgba(0,69,58,.12)`.
- Centre "bridge": vertical dashed amber line (`repeating-linear-gradient` `#d9a000` 6px/6px) animated by `background-position-y` (`bridgeFlow 1s linear infinite`), plus an amber pill label in mono. Rotates horizontal on tablet.
- Highlighted shared-collection chip: `#ffefc2` bg, `#6b4d00` text, bold.

---

## 5. Data layer ("Behind the scenes") - flat technical style

Rules for the whole page: LeafyGreen palette values only, **flat surfaces: no gradients, no shadows, no glow.** Page bg `#f9fbfa`, `min-height: calc(100vh - 90px)`, content `max-width:1280; padding:40px 24px 64px; gap:24px` column. Focus ring on every button: `3px solid #9dd0e7; offset 2px`.

### 5.1 Page header row
- H1: PT Serif **400** (regular, not bold), 40/48. Subtitle Inter 16/24 `#5c6c75`.
- Right side: **segmented pill control** ("Guided" / "Live run"): container white, 1px `#c1c7c6`, radius 999, padding 4, gap 4; items 36px high, 14px/500; active = solid `#00684a`, white, 600.
- Under it: **underline tab bar** (border-bottom 1px `#e8edeb`, gap 32). Tab 44px high, 15px/500 grey; active has a 2px green bottom border (overlapping the bar via `margin-bottom:-1px`), green text, 600.

### 5.2 Cards
- `.card`: white, `1px solid #e8edeb`, **12px radius**. Step card padding 24, gap 28. Detail card: 2-column `1fr | 1.2fr`, gap 48, padding 32 (single column <1100px).

### 5.3 Step bar (the stepper with progress track)
- Left: overline (12px/600 uppercase, `.08em`, grey) "Step 3 of 8" + serif 24px step title.
- Centre: 28px **numbered circles** joined by a 2px line. Circle states: upcoming = white fill, 2px `#889397` border, grey number; done = green border + green number; **active = solid green fill, white number, `box-shadow: 0 0 0 4px #c0fae6` halo**. Track: grey base line, green `trackDone` line whose width is `calc((100% - 28px) * index / (n-1))` with `transition: width 400ms`, plus a 45%-opacity green **"trackNext"** segment that fills (`scaleX 0->1`, `transform-origin:left`, duration = autoplay delay) toward the next circle while Play runs. Left/Right arrow keys move between steps.
- Right: Back / **Play (primary)** / Next / Replay buttons (rectangular 44px). In live mode it is replaced by a status pill (`idle` grey, `running` green-tint/green, `error` `#fde3e1`/`#8f1a14`).
- Autoplay hold per step: 4000ms; manual navigation pauses Play.

### 5.4 Architecture diagram (CSS grid + small SVG arrows, not one big SVG)
- Grid `300px | 166px | 300px | 166px | 300px`, rows `64px 56px auto`; min-width 1140, scrolls horizontally in its card on narrow screens.
- Top row: Agent block - arrow - shared-record block - arrow - Agent block. Row 2: vertical arrows. Row 3: database blocks under each agent and a centred 14px note under the shared block.
- Block: 8px radius, `1px #c1c7c6`, white, centred title 16/600 + 13px grey subtitle. **Active block**: `2px solid #00684a` + `#e3fcf7` fill (150ms transition).
- Database block: header row (mono bold name left, "isolated database" 12px grey right), then **24px rows**: `swatch + mono collection name` left, memory-type label right. **Lit row** = `#e3fcf7` bg, green 600 text.
- Arrows are tiny `<svg>` lines with a triangle marker: **inactive** grey `#889397` 1.5px, **active** green `#00684A` 2.5px, round caps; label above (13px/500 grey -> 600 green when active). Which things light up comes entirely from each step's `touches: { agents, collections, arrows, labels }` data, so no component change per step.
- Legend row below: 8px swatches + labels for each category and a muted "Green marks what this step touches."

### 5.5 Blur-swap transition (signature effect)
When the step changes, the explanation and document panels **blur out then blur in**; the diagram highlights animate on their own and update instantly.
```css
.swapOut { opacity:0; filter:blur(8px); transform:translateY(4px);
  transition: opacity 260ms ease-in, filter 260ms ease-in, transform 260ms ease-in; }
.swapIn  { animation: blurIn 260ms ease-out both; }
@keyframes blurIn { from { opacity:0; filter:blur(8px); transform:translateY(-4px);} to { opacity:1; filter:blur(0); transform:none; } }
```
Implemented by `useBlurSwap(value)`: keeps the old value mounted, sets phase `"out"`, after 260ms swaps the value and sets phase `"in"`. Skips straight to the new value under `prefers-reduced-motion`.

### 5.6 Detail card content
- Serif **32/40** weight 400 title; paragraphs Inter 16/26 `#3d4f58`.
- "Memory recorded in this step": overline + list of `swatch + mono name + muted type`.
- **Operation block**: `<pre>` navy `#001e2b`, white text, `12px/20px` Source Code Pro, 8px radius, padding `14px 18px`, `white-space:pre`, horizontal scroll. Shows the actual DB operation/query.
- Right column "document panel": mono bold collection name + muted ` · DB name`; **Before/After toggle** (small segmented control: 1px `#c1c7c6`, radius 6, 28px buttons, active = green-tint/green/600); document tabs as 28px mono chips (active = green border + green-tint); caption 13px grey ("Lines marked + are new or changed in this step.") with a memory-type tag.
- Empty/loading messages: `panelNote` = dashed 1px `#c1c7c6` border, 8px radius, `#f9fbfa` fill, 14px grey.

### 5.7 JSON viewer (reusable)
- `<pre>`: `#f9fbfa` bg, 1px `#e8edeb`, 8px radius, `12px/22px` Source Code Pro, max-height 460 with scroll. Large mode (dialog): 15px/26px, wraps, no height cap.
- Line-based render: each line is a flex row, indentation 16px per level, optional 28px **gutter** showing a green bold `+`.
- Diff mode (`before` given): added/changed lines get `#c0fae6` background and `+`. Highlight mode (`highlight` paths): lines tinted with the memory type's `tintStrong`.

### 5.8 Memory tab
- Intro: serif 32/40 title + 16px sub (max-width 760).
- `grid-template-columns: repeat(auto-fit, minmax(280px,1fr))`, gap 24, `align-items: stretch`. Card: white, 1px border, 12px radius, padding 28, column gap 16: category **chip** (pill, 12px/600, tint bg + colour text) -> serif 28/36 heading -> 15/24 body -> mono 12px grey collection list -> example block pinned to the bottom (`margin-top:auto`).
- **Hover-to-reveal preview**: the example JSON sits inside a button; on hover/focus it gets `filter: blur(4px)` (200ms) and a centred green label "Click to view full document" fades in over it. Click opens the full-document dialog (section 3.4).

---

## 6. Dashboard patterns worth copying

- Shell: two columns `40fr 60fr`, gap 36, padding `36px 44px 60px` (single column <960px).
- Member picker cards: 146x170, 18px radius, 1px border; hover = grey fill; **selected = green-tint fill + green border + inset 1px green ring**; avatar illustration over serif 16/700 name.
- Process stepper list (live progress): each stage a 12px-radius bordered card; running = green-tinted border + soft shadow `0 2px 10px rgba(0,104,74,.07)`; 20px numbered badge with **pulsing ring** (`box-shadow` 0 -> 8px fade, 1.9s infinite); 3px progress track with a green fill (`width` transition 450ms `cubic-bezier(.22,.61,.36,1)`); **indeterminate sweep** (38% bar translating -100% -> 265%, 1.4s) when the step count is unknown; blinking 6px dot; tiny uppercase state label `.08em`.
- Reasoning stream (live transcript): bordered 14px-radius panel with `#fcfdfc` header (10.5px uppercase `.11em` grey title + serif 13.5 "now" line), entries with a 2px left border (`#e4e9e6`, goes green on hover), each fading in (`arrive`: opacity + `translateY(6px)`, 320ms), stage dividers made of a 18px green number circle + serif bold title + green-tint agent pill + hairline rule + mono timestamp. Numbers use `font-variant-numeric: tabular-nums`.
- Alert/notice strip: `#fef7e3` bg, 12px radius, `#4c3a00` serif text.

---

## 7. Spacing, radius, shadow, motion cheat sheet

**Radius:** 6 (small toggles) - 8 (flat blocks, code, buttons) - 10-12 (cards, step items) - 14 (feature tabs, info cards, stream) - 16 (stat cards) - 18 (marketing cards, panels) - 22-24 (CTA, carousel) - 999 (pills, chips, segmented controls, round buttons).

**Shadows** (marketing only): soft card `0 10px 30px rgba(0,69,58,.06)`; hover lift `0 12px 28px rgba(0,69,58,.1)` / `0 16px 34px rgba(0,69,58,.12)`; button `0 6px 18px rgba(0,104,74,.25)`; floating panel `0 24px 60px rgba(10,20,15,.3)`. Shadows are always **green-black tinted, never pure black**, except modal veils.

**Spacing scale:** 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40, 48, 64, 88. Section gaps 24; card padding 24-36; section padding 88.

**Type scale:** eyebrow/overline 11-12px uppercase tracked (`.08-.12em`) 600; captions 13px; body 15-16px / 24-26 line-height; leads 17-19px; card titles 22-28 serif; section titles `clamp(26,3.4vw,38)`; hero `clamp(34,5vw,56)` / 1.1; data-layer page title 40/48 weight 400.

**Motion:** hover/focus transitions 150ms ease; state changes 200-250ms; content swap 260-280ms; progress fills 400-450ms (`cubic-bezier(.22,.61,.36,1)`); reveal 600ms; infinite loops: marching-ants dash 1.1s linear, bridge 1s linear, pulse 1.9s, sweep 1.4s, blink 1.5s. **Always** wrap in `@media (prefers-reduced-motion: reduce)` to disable animation/transition.

**Responsive breakpoints:** 980px (collapse 2-col grids, stats to 2 cols, stepper to 3 cols), 960px (dashboard single col), 900px (overlay single col), 720px (header shrinks), 640px (padding tokens shrink, section padding 64), 1100px (data detail card single column).

---

## 8. Implementation recipe for the code agent

1. **Add tokens + fonts**: copy 2.1-2.4 into `globals.css`; load PT Serif, Inter, Source Code Pro with `next/font/google` and attach `.variable` classes to `<html>`.
2. **Adopt CSS Modules per component**; keep global CSS to tokens only.
3. **Replace the app header and marketing header** with 3.1/3.2. Swap in the new demo's logo/wordmark and a dark-green background artwork.
4. **Build the "Tell me more" page** with the section order in section 4. Reusable pieces to create first: `Reveal`, `SectionHead`, `StatCard`, `InfoCard`, `PillButton` (primary/secondary/ghost), `Chip`.
5. **Re-express the new demo's architecture as data** (`NODES`, `EDGES`, node `kind`s) and render it with the interactive SVG in 4.1. Map the new demo's actors to the colour roles (primary actor = green, second actor = purple, human/approval = orange, shared store = amber, databases = navy).
6. **Build the "Data layer"/"Behind the scenes" view** as a separate page toggled from the app header (kept mounted, `hidden` when off): title row + Guided/Live segmented control, underline tabs, step bar, grid diagram, detail card with operation block, JSON viewer with Before/After and highlights, category cards with hover-blur preview and a document dialog.
7. **Define `STEPS` as data**: `{ id, name, title, body[], operation, touches:{agents,collections,arrows,labels}, documents[] }` so the diagram, text and documents all derive from one step object. Create `useDataLayerTimeline` (guided index, playing, autoplay 4000ms, jump/next/prev/replay) and `useBlurSwap`.
8. **Apply the colour semantics consistently** and always show a legend.
9. **Verify**: keyboard navigation (tabs, arrow keys on stepper, Esc on dialogs), focus rings, reduced-motion, 640px and 980px layouts.

### Non-negotiables (what makes it look like this)
- Serif headlines on white/near-white, Inter for everything small.
- One green; semantic secondary colours; navy for databases and code.
- Pill buttons and chips on the marketing side, 8px-radius rectangles on the technical side.
- Soft green-tinted shadows on the marketing side, **zero shadows** on the technical side.
- Animated dashed lines for "data is flowing", numbered circles with a halo for "you are here", blur-swap when content changes, hover-lift on cards, scroll-reveal on sections.

### Out of scope / caveats
- `components/infoWizard/InfoWizard.js` (a LeafyGreen modal with a literal "Tell me more!" button) is an unused template placeholder. This guide treats the **About page** (reached from "About this demo") as the "tell me more" experience.
- I did not inspect the chatbot, tool drawer or claim/cost tool styling in detail. They follow the same tokens (green/white, 12-18px radii, serif + Inter).
