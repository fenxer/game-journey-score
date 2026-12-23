---
name: game-journey-score
description: >-
  Generate an interactive Game Journey Score (游戏旅程评分) chart from game critic
  reviews, mapping how players' experience rises and falls across 0%–100% of a
  game (or log-hours playtime) with median curve, IQR consensus band, overall
  score baseline, and per-stage critic commentary. Use when the user asks for a
  game journey score, stage score, critic pacing curve, review progression
  chart, or uploads an OpenCritic CSV / review links to visualize how a game
  plays from start to finish.
---

# Game Journey Score (游戏旅程评分)

Turn critic reviews of any video game into a calibrated, evidence-grounded **Game Journey Score** chart (`progress: 0–100` vs. `score: -10..+10`) with interactive per-point commentary.

This skill works across any agent environment. Bundled zero-dependency Node.js scripts (`scripts/*.mjs`) accelerate CSV parsing, cleaning, QA, and HTML rendering when shell + Node.js (≥ 18) are available; in shell-less environments, follow the same steps directly and embed the standalone template in `templates/stage-score-viewer.html`.

---

## Workflow Overview

```text
[1] Acquire Review Sources (CSV / OpenCritic / Metacritic / user upload fallback)
 ↓
[2] Classify Journey Type (T1–T7) & Confirm Scope / X-Axis Anchoring
 ↓
[3] Fetch & Clean Review Bodies (respect paywalls & anti-bot; never guess from snippets)
 ↓
[4] Calibrate Shared Milestones (read 3–5 long reviews first → lock 3–5 anchors)
 ↓
[5] Extract Stage Scores in Batches (verbatim evidence quotes, hide overallScore)
 ↓
[6] Merge, Strip Quotes & Run Deterministic QA (fix flagged outliers only)
 ↓
[7] Render Output (Default: standalone HTML; or user-requested Artifact/Canvas/Markdown/JSON)
```

---

## Step 1: Acquire Review Sources (Fallback Chain)

Follow this fallback order until you have a usable review list (`Outlet`, `Review URL`, optional `Score` / `Rating` / `Language` / `Top Critic`):

1. **User-Provided Source First**: If the user already uploaded an OpenCritic CSV, JSON, list of review URLs, or pasted review texts, use that directly.
2. **OpenCritic Export (Default for Game Name Requests)**:
   - Find the game's OpenCritic page (`https://opencritic.com/game/<game_id>/<game_slug>`).
   - Construct its export page URL: `https://opencritic.com/game/<game_id>/<game_slug>/export`.
   - If you have browser/web tooling and no anti-bot block, open the export page and download via the **CSV** button (never bypass CAPTCHAs or anti-bot challenges).
3. **Agent-Collected Review List (Fallback A)**:
   - If OpenCritic export is unavailable, gather written critic review URLs, outlet names, and overall scores from OpenCritic review listings, Metacritic critic reviews, or web search.
   - Aim for **15–40 written reviews** for major releases (prioritizing Top Critics / long-form written outlets), or **8–15** for smaller indies. Save them as a CSV (`Outlet,Review URL,Score,Rating,Language,Top Critic`) or `reviews.json`.
4. **Guided User CSV Upload (Fallback B — when web access is unavailable or blocked)**:
   - Stop and ask the user to export and upload the CSV with an exact actionable instruction (fill in `<game_id>` and `<game_slug>` if known):
     > 请打开 `https://opencritic.com/game/<game_id>/<game_slug>/export`（若未知链接，可在 OpenCritic 搜索该游戏后在网址末尾加上 `/export`），点击页面左下角的紫色 **CSV** 按钮下载评测列表，然后把 CSV 文件发给我（也可以直接粘贴多篇媒体评测链接或正文）。
   - Remind the user that OpenCritic asks users to **credit OpenCritic** when sharing exported data.

If Node.js is available, normalize the input into `<work-dir>/reviews.json`:

```bash
node scripts/parse_reviews.mjs parse <input.csv> --out-dir <work-dir>
# For large releases (80+ reviews), optionally prioritize Top Critics first:
node scripts/parse_reviews.mjs parse <input.csv> --out-dir <work-dir> --sort top-first --limit 60
```

---

## Step 2: Classify Journey Type & Confirm Scope

Before fetching all review bodies, read [references/game-types.md](./references/game-types.md) and classify the game into `T1`–`T7`:

- **T1 (Standard Campaign)**: Clearly linear or single-campaign with a clear opening and credits ending. Briefly state the classification and default `0%–100%` plan; proceed unless sample scope needs confirmation.
- **T2–T7, Hybrid, or Unlisted Structure** (Endgame ARPG, Roguelike, Multi-Playthrough, Strategy/Sandbox, Free-Order Open World, Live-Service): Present **2–3 concrete X-axis anchoring options** (marking the recommended option, `0–100` span allocation, and how partial-progress reviews terminate without extrapolating). **Wait for user confirmation** before bulk fetching.
- **Large Review Sets (80+ reviews)**: Recommend starting with Top Critics or the first 40–60 reviews to balance coverage and cost, unless the user asked for the full set.

---

## Step 3: Fetch & Clean Review Bodies

Fetch the full written body of each review URL using whatever fetch/reader/browser tools exist in your environment:

- **Never score from headlines, OpenCritic blurbs, or search snippets.**
- **Never bypass CAPTCHAs, anti-bot challenges, or paywalls.** Skip 404s, paywalls, video-only reviews, and blocked sites honestly; log the reason in `fetch-meta.json` and report them in the final summary.
- **Multi-language support**: Reviews in any language (EN, JP, DE, FR, ES, IT, PT, KR, ZH, etc.) are welcome. Write `note` and `gap` in the user's conversation language (default Chinese when chatting in Chinese; English when chatting in English).
- **Clean & Check Pagination**: If Node.js is available, clean raw HTML/Markdown and detect page 2+ links (`seite-2.html`, `/page/2/`):

```bash
node scripts/parse_reviews.mjs clean <work-dir>/raw/<id>.txt \
  --out <work-dir>/clean/<id>.txt --url "<review-url>" --meta <work-dir>/fetch-meta.json --id <id>
```

---

## Step 4: Calibrate Shared Milestones First

Never let each review guess its own arbitrary percentage scale.

1. Build and read **only 3–5 representative long reviews** (`calibration-pack.md`):
   ```bash
   node scripts/parse_reviews.mjs calibration <work-dir>
   ```
2. Verify how critics *actually* narrate progression (chapters/acts, run unlocks, or hours played). If reality conflicts with the Step 2 assumption (e.g., a 100h+ roguelike where critics talk purely in hours rather than acts), pause and propose switching to `scheme: "log-hours"`.
3. Lock **3–5 shared milestones** into `<work-dir>/config.json`:
   - **Hard opening rule**: For every non-`log-hours` scheme, anchor the first opening/prologue milestone at **`0`** (not `5` or `10`), because the chart interpolates strictly within `[min, max]` and never extrapolates left to `0%`.
   - For `scheme: "log-hours"`, use the logarithmic hour scale in [references/game-types.md](./references/game-types.md) (`5–10` for first 1–5h up to `95–100` for `100h+`, or scaled to the game's critic playtime ceiling).
4. Pack cleaned reviews into balanced batches with a compact rule card:
   ```bash
   node scripts/parse_reviews.mjs pack <work-dir> --lang zh   # or --lang en
   ```

---

## Step 5: Extract Stage Scores (Strict Anti-Distortion Rules)

Read [references/extraction-rules.md](./references/extraction-rules.md) for the full scoring rubric (`-10..+10`), anti-distortion principles, and JSON schema. Key non-negotiables:

- **Hide `overallScore` during extraction** to avoid overall-score anchoring bias; isolate each review in `<review id="...">...</review>` so quotes never bleed across outlets.
- **Score = craft & play experience quality**, NOT plot mood (a devastatingly well-crafted tragedy scores `+8..+10`). Combine pros and cons of the same stage into one composite score rather than splitting one stage into fake adjacent negative→positive points.
- **No topic-to-timeline fabrication**: Never map global pillars ("Story → 10%, Combat → 30%, Graphics → 60%, Bugs → 80%, Verdict → 100%"). Many reviews honestly yield 0–2 points.
- **Distinguish global verdict vs. ending review**: Global wrap-ups are never `100%`; explicit ending / final boss / credits evaluations in T1 belong at `95–100`.
- **Prevent positive early exit & slope pollution**: Capture explicit turning points ("clicked after first boss") and explicit sustained carry-throughs ("stayed thrilling until credits") only when supported by the text.
- **Mandatory verbatim `evidence`**: Every extracted point must include a verbatim 15–140 character quote from that review containing an explicit time, hour, chapter, prologue/ending, or progression cue. No anchor quote → drop the point; no anchored stages anywhere → `points: []` with a concise `gap` explanation.
- **Batch execution**: Process `<work-dir>/batches/batch-XX.md` → `<work-dir>/out/batch-XX.json` (in parallel via minimal subagents if supported, or sequentially batch-by-batch).

---

## Step 6: Merge, Strip Quotes & Targeted QA

Run deterministic validation and QA (which also backfills `name`/`reviewUrl`/`overallScore` and **strips verbatim `evidence` quotes** so final outputs respect copyright):

```bash
node scripts/validate_and_qa.mjs <work-dir>
```

Inspect `<work-dir>/qa-report.json` and `<work-dir>/qa-pack.md` (which contains **only** flagged outlets). Fix real issues (`ungrounded_evidence`, `possible_topic_mapping`, `ending_misplaced`, `score_verdict_tension`, `score_sentiment_mismatch`, `playtime_overshoot`, `content_length_stretch`, etc.) in `<work-dir>/overrides.json`, then re-run `validate_and_qa.mjs` until `valid: true` and no `error`-level issues remain.

---

## Step 7: Render Output (Output Format Fallback Chain)

Consult [references/output-formats.md](./references/output-formats.md) for format details.

1. **Respect Explicit User Preference First**: If the user requested a specific output (e.g., Agent Artifact / Canvas, Markdown report, JSON, static SVG), deliver that format.
2. **Default Output — Standalone Interactive HTML**:
   - Generate a single-file, offline-ready HTML page matching the editorial monochrome + cobalt-blue (`#0935E5`) website style with Light/Dark mode toggle, hover & click-to-pin commentary popovers, outlet checkboxes, IQR band (`n >= 6`), single-outlet toggle, overall-score dashed baseline, and OpenCritic attribution:
   ```bash
   node scripts/render_html.mjs <work-dir>/<slug>-stage-score.json \
     --title "<Game Title>" \
     --out <slug>-journey-score.html \
     --source "OpenCritic" \
     --lang zh
   ```
   - Without Node.js: read [templates/stage-score-viewer.html](./templates/stage-score-viewer.html) and replace the JSON inside `<script id="stage-score-data" type="application/json">` with your validated payload.
3. **Agent Artifact / Canvas Fallback**: When running inside an agent UI with interactive HTML Artifact / Canvas / Generative UI support (and the user prefers inline preview or didn't ask for a saved file), render the exact same self-contained HTML directly as an interactive artifact (zero external CDN dependencies).
4. **Text-Only Environment Fallback**: When neither HTML file export nor interactive HTML canvas is available, output the structured Markdown journey summary + milestone table + per-stage curated commentary + downloadable JSON block defined in [references/output-formats.md](./references/output-formats.md).

---

## Final Response Checklist

Always include a concise wrap-up alongside the generated chart/file:

1. **Output location / link** (e.g., clickable path to `<slug>-journey-score.html`) and data source credit (credit **OpenCritic** when OpenCritic export/data was used).
2. **Journey Type & Shared Milestones**: Type (`T1`–`T7`), `scheme`, and the 3–5 locked progress anchors.
3. **Sample Coverage**: Total reviews processed, outlets with stage curves (`A` outlets, `P` points), global-only outlets (`B` with `points: []`), overall-score baseline (`XX/100` → `+X.X` on `-10..+10`), and skipped/failed URLs with exact reasons.
4. **Curve Highlights & Caveats**: Key turning points, dips, consensus spread, and explicit callouts for low-sample segments (`n <= 2`).
