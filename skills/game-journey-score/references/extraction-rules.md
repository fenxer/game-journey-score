# Extraction Rules, Scoring Rubric & QA Specification

Use this reference when calibrating milestones, extracting per-outlet points, and auditing QA warnings.

---

## 1. Score Rubric (`score`: integer `-10` to `+10`)

**Core Rule**: Score measures **how good the play/craft experience of that segment is**, NOT whether the story's mood is happy or sad.
- A devastatingly sad scene praised as deeply moving scores `+8` to `+10`.
- A lighthearted section criticized as padded, dull, or broken scores negative.
- **Composite Stage Experience**: If a review praises core gameplay (e.g., combat/crafting) in a segment while noting a local weakness (e.g., thin story) in that same segment, score the **composite experience** of that segment and mention both sides in `note`. Never isolate one minor complaint to assign a negative score on a glowing stage.
- **No Overall-Score Anchoring**: Hide `overallScore` during extraction. Even in a 95/100 masterpiece, a purely negative segment (with no positive counterbalance) must receive a negative score (e.g., `-2`), never a pulled-up positive score.

**Overall Baseline Mapping**: Numeric 0–100 overall critic scores map linearly onto the bipolar axis via `(overallScore - 50) / 5` (`100 → +10`, `90 → +8`, `80 → +6`, `75 → +5`, `50 → 0`, `0 → -10`).

| Range | Meaning | Typical Review Signals |
| --- | --- | --- |
| `8` ~ `10` | Rave / Peak highlight | Masterful, transcendent, unforgettable climax, totally hooked, GOTY-tier stretch |
| `4` ~ `7` | Clear praise / Solid | Quickly draws you in, well-paced, rewarding loop, satisfying payoff |
| `1` ~ `3` | Mild positive / Slightly more good than bad | Rough edges early but finds footing, modest fun despite flaws |
| `0` | Mixed / Neutral | Even trade-off of highs and lows, uneventful transition |
| `-1` ~ `-3` | Mild frustration / Dip / Confusion | Slightly repetitive, drags in the middle, unclear signposting, minor fatigue |
| `-4` ~ `-7` | Clear slump / Sharp drop | Heavy padding, tedious grind, level design collapses, narrative derails |
| `-8` ~ `-10` | Severe breakdown / Drop-inducing | Awful ending, punishingly miserable stretch, makes reviewer want to quit |

---

## 2. X-Axis Progress & Anti-Distortion Rules (`progress`: integer `0`–`100`)

1. **Strictly ascending, unique integers per outlet**: Sort `points` by `progress` ascending; never duplicate a `progress` value within one outlet.
2. **Use shared milestones first**: Snap events to the 3–5 shared milestones locked in `config.json`. Keep pre-turning-point friction at a strictly smaller coordinate than the turning point itself (never collide them on the same progress value).
3. **Never fabricate curves from review topics**:
   - FORBIDDEN pattern: mapping topical sections of a review ("Story → 10%, Combat → 30%, Exploration → 55%, Performance → 80%, Verdict → 100%") onto the timeline.
   - Do NOT try to fill all 4–5 milestones for every outlet. Honest reviews frequently yield only 0, 1, or 2 genuine stage points.
4. **Distinguish global wrap-up vs. actual ending review**:
   - Generic closing verdicts ("Overall it's a charming adventure") are NOT `100%`.
   - Explicit evaluations of the ending, finale, final boss, final sequence, or credits in a T1 game SHOULD land at `95–100` (and the penultimate gauntlet/final dungeon at `85–90`), not shrink back to `80`.
5. **Prevent "Positive Early Exit" & "Long-Span Slope Pollution"**:
   - Critics naturally praise good games globally while pinpointing negative friction spots ("The first 2 hours were brutal, then once I got the dash I was hooked until credits").
   - If you plot only `0: -2` and `20: +8`, that positive critic drops out of the median after `20%`. If you plot only `0: -2` and `85: +9`, linear interpolation creates a fake low-score slope across `20–50%`.
   - **Fix**:
     - Capture explicit **takeoff turning points** right where the text places them (`0: -2` → `20: +8`).
     - Capture explicit **sustained carry-through points** when the text clearly states that quality stayed high (or stayed flawed) through the back half / until credits.
     - **Never invent** carry-through points if the text truly only discusses early hours.
6. **Fallback spacing when progression is explicit but percentages aren't**:
   - Vague "mid-game": `50`.
   - Ordered multi-stage arc without percentages (e.g., 4 sequential phases): space evenly (`0 / 33 / 67 / 100` or `25 / 50 / 75 / 100`).
   - Explicit start + explicit ending only: `0` and `100`.
7. **When to leave `points: []` (Prefer empty over fake)**:
   - If a review only evaluates global pillars (art, music, UI, combat feel, verdict) with no stage-specific highs/lows and no before-vs-after evolution, emit `points: []` and write a 1-sentence `gap` explaining why.
   - Keep the outlet's `overallScore` so the overall baseline remains unbiased.

---

## 3. Verbatim Evidence Grounding & Copyright Boundary

- During batch extraction (`out/batch-XX.json`), **every extracted point must include `evidence`**: a verbatim 15–140 character substring copied directly from that review containing an explicit time, hour, chapter/act, prologue/ending, or progression cue.
- Cross-outlet bleed is forbidden: each `<review id="...">...</review>` block is strictly isolated.
- **Copyright strip**: Before producing the final `stage-score.json` or HTML chart, `validate_and_qa.mjs` verifies that every `evidence` quote actually exists in the cleaned review text and then **strips `evidence` from the final output**. Final public/shared artifacts store only derived scores, short original summaries (`note`/`gap`), and links to the original reviews (`reviewUrl`).

---

## 4. Schema Specification (`stage-score.json`)

```json
{
  "game_title": "Example Game",
  "journey_type": "T1",
  "scheme": "default",
  "milestones": [
    { "progress": 0, "label": "开场 / 序章：前期上手与初见节奏" },
    { "progress": 25, "label": "首 Boss 后起飞：核心机制展开" },
    { "progress": 60, "label": "中盘转折：内容深化或难度变化" },
    { "progress": 100, "label": "通关结局：最终战与收尾" }
  ],
  "notes": "OpenCritic export for Example Game (30 reviews), read 2026-12-19.",
  "outlets": [
    {
      "id": "pc-gamer",
      "name": "PC Gamer",
      "reviewUrl": "https://www.pcgamer.com/...",
      "overallScore": 91,
      "points": [
        {
          "progress": 0,
          "score": -2,
          "note": "前 1 小时氛围出色但引导极少，基础战斗节奏容易劝退。"
        },
        {
          "progress": 25,
          "score": 8,
          "note": "跨过首个 Boss 解锁核心冲刺后探索与成长循环迅速起飞。"
        },
        {
          "progress": 100,
          "score": 9,
          "note": "终局收尾有力，第 40 小时仍有令人屏息的新发现。"
        }
      ],
      "gap": ""
    },
    {
      "id": "nintendo-life",
      "name": "Nintendo Life",
      "reviewUrl": "https://www.nintendolife.com/...",
      "overallScore": 80,
      "points": [],
      "gap": "评测仅从战斗、探索、画面与音乐等整体维度评价，未按流程阶段展开优劣判断。"
    }
  ]
}
```

Validation rules:
- `journey_type`: short code (`T1`, `T2`, `T3`, `T4a`, `T4b`, `T5`, `T6a`, `T6b`, `T7`, etc.).
- `scheme`: short identifier (`default`, `log-hours`, `campaign-endgame`, `run-milestones`, `single-campaign`, etc.).
- `milestones`: `0–16` entries, `progress` strictly ascending integer `0–100`, `label` `1–80` chars.
- `outlets`: `1–200` entries, unique lowercase slug `id` (`^[a-z0-9][a-z0-9_-]{0,79}$`), valid `http(s)` `reviewUrl`, `overallScore` integer `0–100` or `null`.
- `points`: `0–40` entries per outlet, `progress` strictly ascending integer `0–100`, `score` integer `-10..10`, optional `note` (`<= 300` chars, ideally `<= 120` chars, Arabic numerals).
- `gap`: required non-empty string (`<= 400` chars) whenever `points` is empty.

---

## 5. Deterministic QA Issue Codes (`validate_and_qa.mjs`)

When QA flags outlets in `qa-pack.md`, resolve real issues via `<work-dir>/overrides.json` (`{ "<outlet-id>": { "points": [...], "gap": "...", "reason": "..." } }`, or `{ "drop": true }`):

- **`ungrounded_evidence` (ERROR)**: Quoted `evidence` does not appear in the review text (hallucination or cross-review bleed) → re-read that outlet and fix or drop.
- **`unanchored_evidence` (WARN)**: Quote lacks an explicit time/hour/chapter/stage cue → check if global feedback was forced onto a stage.
- **`possible_topic_mapping` (WARN)**: 3+ milestone points despite minimal stage cues in the source text, or generic verdict placed at `95–100`.
- **`ending_misplaced` (WARN)**: T1 review explicitly discusses ending/credits/finale at `<= 80` → move ending point to `95–100`.
- **`score_verdict_tension` (WARN)**: High `overallScore >= 78` yet all extracted points are negative (or `<= 55` yet all points `>= +5`) → check if positive gameplay praise at the same stage was omitted.
- **`score_sentiment_mismatch` (WARN)**: High positive score (`>= +4`) paired with a purely negative `note` → check for overall-score anchoring bias.
- **`sharp_adjacent_swing` (WARN)**: Tight mid/late swing (`Δprogress <= 10`, negative to `>= +4`) → check if concurrent pros/cons were falsely split.
- **`content_length_stretch` / `playtime_overshoot` (WARN, `log-hours`)**: Point plotted near `90–100` without matching personal playtime, or exceeding disclosed reviewer hours.
- **`unanchored_note` (WARN)**: Mid-game (`15–85`) note has no temporal/stage cue.
- **`opening_milestone_not_zero` (WARN)**: Non-`log-hours` scheme starts above `0`.
