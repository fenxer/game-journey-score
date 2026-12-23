# Output Formats & Fallback Guide

Always honor the user's explicitly requested format first. If the user does not specify one, follow this priority order:

---

## 1. Default: Standalone Interactive HTML (`<slug>-journey-score.html`)

The primary experience replicates the website's editorial minimalist chart:
- **Design System**: Centered `640px` editorial column (`#f7f7f7` page, `#ffffff` surface, `1px` `#ebebeb` borders, `#0935E5` cobalt primary curve, vermilion `oklch(0.58 0.22 25)` active crosshair & coordinate pills), with a built-in **Light / Dark** toggle (`#111111` / `#171717` / `#3874F6`).
- **Statistical Rendering**:
  - Primary curve: **Median** across selected outlets covering each progress vertex (robust against outliers), strictly interpolated within each outlet's `[min, max]` span without extrapolation.
  - Consensus band: **25%–75% IQR shaded ribbon** automatically enabled when `>= 6` outlets are selected.
  - Overall score baseline: Dashed horizontal reference line mapped via `(overallScore - 50) / 5`, labeled `总评 XX` / `Overall XX`.
  - Low-sample markers: Hollow square vertices when `selected >= 5` and covering sample count `n <= 2`.
- **Interactive Controls**:
  - Hover/focus any vertex → live crosshair + coordinate pills + in-flow commentary panel below the chart (pushes the footer down instead of overlapping it) showing milestone tag, median/mean/IQR/coverage count, and every outlet's explicit score, note, and outbound review link.
  - Click any vertex → pin the panel so users can read notes and click links (`×` or `Esc` to dismiss).
  - Left 2-column full-height outlet list (no internal scrollbox) → toggle individual outlets on/off; click hollow-square global-only outlets (`points: []`) to read their `gap` explanation and open the original review.
  - Header controls: `已选 X/Y 家`, `全选`, `清空`, `显示单家线 / 隐藏单家线`, and Light/Dark theme switch.
- **Zero External Dependencies**: All CSS, SVG rendering, curve math, and interaction JS are inlined into a single offline-ready HTML file.

**Render command (with Node.js ≥ 18):**

```bash
node scripts/render_html.mjs <work-dir>/<slug>-stage-score.json \
  --title "<Game Title>" \
  --source "OpenCritic" \
  --lang zh \
  --out <slug>-journey-score.html
# Optional: pass --subtitle "<Custom subtitle>" to override the auto-generated summary line.
```

**Without Node.js**: Read `templates/stage-score-viewer.html`, replace the placeholder JSON inside `<script id="stage-score-data" type="application/json">` and update `<title>`, then save as `<slug>-journey-score.html`.

---

## 2. Agent Built-in Artifact / Canvas / Generative UI

When the user asks for an inline preview/artifact/canvas — or when running in a chat UI with native HTML Artifact / Canvas rendering (such as Claude Artifacts, ChatGPT Canvas, Gemini Canvas, or Antigravity Generative UI):

- Render the **exact same self-contained HTML** produced from `templates/stage-score-viewer.html` directly inside the Artifact / Canvas pane.
- Because the template has zero external `<script src>`, `<link href>`, or CDN font dependencies, it renders reliably under strict CSP sandboxes and supports full hover/pin interaction inside the pane.
- If the chat platform only supports React/JSX artifacts instead of raw HTML, preserve the exact same visual tokens (`#f7f7f7`, `#ebebeb`, `#0935E5`, `oklch(0.58 0.22 25)`), curve math (median + R-7 quantile IQR + no extrapolation), and interactive hover/pin commentary list.

---

## 3. Text-Only / Markdown Fallback (When HTML & Canvas Are Unavailable or Markdown Is Requested)

Provide a clean structured Markdown report so the user still gets the full analytical value:

1. **Header & Axis Spec**: Game title, journey type (`T1`–`T7`), scheme, overall baseline (`XX/100 → +X.X`), and source credit (e.g., OpenCritic).
2. **Milestone Curve Table**:

   | Progress | Milestone | Median | Mean | IQR (Q1–Q3) | Coverage (`n`) | Key Takeaway |
   | --- | --- | --- | --- | --- | --- | --- |
   | `0%` | Opening | `+1.0` | `+0.6` | `-2.0 ~ +3.5` | `18` | Strong atmosphere, tough early onboarding |
   | `20%` | First Boss & Dash | `+8.0` | `+7.4` | `+7.0 ~ +9.0` | `21` | Clear takeoff point across most reviews |

3. **Stage-by-Stage Critic Commentary**: Group notable quotes/summaries under each milestone with outlet name, score (`+8`), concise rationale, and `[Original Review](url)`.
4. **Global-Only Outlets (`points: []`)**: Brief list of outlets that reviewed globally without stage-level splits + their `overallScore` and `gap`.
5. **Reusable JSON Block**: Optionally include or save `<slug>-stage-score.json` so the user can render the interactive HTML chart later.

---

## 4. JSON-Only / Custom Data Export

If the user asks for raw JSON (for their own website, D1 database, or custom visualization), output the schema-validated `stage-score.json` (with verbatim `evidence` quotes already stripped).
