# Game Journey Types & X-Axis Anchoring (`T1`–`T7`)

Before fetching and scoring all critic reviews, classify the target game's journey structure and choose how its progression maps onto the `0–100` horizontal axis. Never force reviews of different depth (e.g., campaign-only vs. 100h endgame) to stretch onto the same `100%`.

---

## 1. Core Chart Constraints & Principles

1. **X-axis is strictly integers `0`–`100`**: All schemes map onto `0–100`.
2. **Interpolate only, never extrapolate**: Each outlet contributes to the median and IQR (25%–75% band) *only* within its covered `[min_progress, max_progress]`. Critics who stop after the main campaign naturally end at `70%` without polluting the `75–100%` endgame segment.
3. **Longitudinal progression vs. horizontal variety**: The X-axis measures experience over progression/time. Differences caused by picking different classes, factions, or leaders are *horizontal variance* (reflected in IQR spread and `note`), never stitched end-to-end to stretch the X-axis.
4. **Axis = Game Structure × How Critics Actually Narrate**: Do not anchor strictly by wiki act counts if critics rarely name acts (common in 100h+ or spoiler-embargoed roguelikes/strategy games). If calibration reviews consistently narrate by hours played, switch to **`scheme: "log-hours"`**.
5. **Opening milestone = `0` for all non-`log-hours` schemes**: Always anchor the opening/prologue/early-hours milestone at `0` (not `5` or `10`) so the non-extrapolating chart does not leave `0–10%` blank on the left.

### 1.1 Logarithmic Playtime Axis (`scheme: "log-hours"`)

Use when critics describe progression primarily in hours played rather than story percentage or chapters.

**Standard scale (for 100h+ critic depth ceiling):**

| `progress` | Disclosed Playtime | Typical Experience Phase |
| --- | --- | --- |
| `5`–`10` | First `1–5h` | Onboarding, rule friction, first impressions |
| `30`–`35` | `10–20h` | Core loop clicks / first repetition or fatigue fork |
| `50`–`55` | `25–35h` | Mid-game depth, buildcraft expansion, or difficulty wall |
| `65`–`70` | `40–60h` | Main critic coverage depth: systemic depth vs. upkeep fatigue |
| `80`–`85` | `70–85h` | Deep-play endurance and high-tier challenges |
| `95`–`100` | `100h+` | Long-haul review ceiling: sustained retention & content depth |

**Hard constraints for `log-hours`:**
- **Adaptive ceiling**: If calibration shows critics top out around `40–50h` rather than `100h+`, set `"log_hours_max": 50` in `config.json` and scale all milestones proportionally; all outlets for the game share the exact same scale.
- **Never stretch low-hour reviews to `100`**: A critic who played `40–50h` stops at `65–70`.
- **Never mistake total game content for personal playtime**: Claims like "boasts 200 hours of content" are marketing/scope statements, NOT reviewer playtime — do not map them to `100`.
- **Qualitative-only progression (no exact hours disclosed)**: Plot conservatively between `10` and `40–50` and note in `note` that exact hours were not disclosed; never plot at `100`.

---

## 2. Decision Flow Before Bulk Fetching

1. **Classify** the game into `T1`–`T7` (or Hybrid / Unlisted) based on its known structure.
2. **Confirm with the user**:
   - **T1**: State the classification briefly and confirm using the default `0%–100%` campaign flow.
   - **T2–T7 / Hybrid / Unlisted**: Present **2–3 concrete candidate schemes** (mark the recommended one, show the `0–100` interval split, and explain where partial-progress reviews terminate). Wait for user confirmation.
3. **Record in `config.json`**: Save `journey_type`, `scheme`, and `milestones` so both extraction and the final chart display the exact axis meaning.

---

## 3. Archetype Catalog (`T1`–`T7`)

### T1. Standard Campaign (标准单程型)
- **Traits**: Clear start and single main-story credits ending; most reviews follow this path. Includes games with pure numeric NG+.
- **Examples**: Visual novels, Metroidvanias, Soulslike first playthroughs (*Hollow Knight*, *Elden Ring*, *Queen's Domain*), standard RPGs and action-adventures.
- **Scheme**: `scheme: "default"` — `0%` opening/prologue → 3–5 shared milestones → `100%` credits/ending.

### T2. Campaign + Infinite Endgame (主线 + 终局刷宝型)
- **Traits**: Clear leveling campaign followed by a qualitatively different long-term endgame loop (maps, raids, gear grind, seasons). Critic opinion often splits sharply between campaign and endgame.
- **Examples**: *Path of Exile 2*, *Diablo IV*, *Monster Hunter*, *Nioh*, *Destiny 2*.
- **Distortion Risk**: Campaign-only reviews' ending collides at `100%` with 100h endgame burnout.
- **Candidate Schemes**:
  - **Option A (Recommended, `campaign-endgame`)**: `0–70%` main campaign (`0%` start → `35%` mid-campaign → `70%` campaign finale), `75–100%` endgame (`80%` endgame onset/builds → `100%` deep grind loop). Campaign-only reviews stop at `70%`.
  - **Option B (`campaign-only`)**: `0–100%` covers only the main campaign; useful for Early Access or launches where few critics reached endgame.
  - **Option C (`endgame-focused`)**: Short campaign compressed into `0–30%`; `35–100%` details endgame tiers.

### T3. Run-Based Progression / Roguelike (循环递进 / Roguelike 型)
- **Traits**: Short-to-medium repeated runs with meta-progression, story unlocks, multi-act climbs, or difficulty tiers.
- **Examples**: *Hades* I & II, *Slay the Spire*, *Dead Cells*, *Balatro*, *Returnal*, *Mewgenics*.
- **Distortion Risk**: Critics rarely cite "completion %"; first credits is often mid-game; in 100h+ or spoiler-embargoed roguelikes critics narrate purely in hours.
- **Candidate Schemes**:
  - **Option A (Recommended for medium-length roguelikes, `run-milestones`)**: `0%` first runs/onboarding → `35–40%` buildcraft & meta-unlocks click → `65–70%` first clear (credits) → `85%` true ending/major unlocks → `100%` high-heat/ascension long-term replayability.
  - **Option B (`first-clear`)**: For strongly linear-progression roguelikes (e.g., *Returnal*), map biomes up to first clear across `0–100%`.
  - **Option C (Recommended for 100h+ / spoiler-embargoed roguelikes, `log-hours`)**: Use Section 1.1 logarithmic playtime mapping.

### T4. Design-Driven Multi-Playthrough (设计驱动多周目型)
Distinguish the two sub-types before extraction:

#### T4a. Sequential Multi-Ending (强串联多周目)
- **Traits**: Fixed route order; subsequent playthroughs are consecutive acts of one true narrative (e.g., *NieR: Automata* A→B→C→D/E).
- **Recommended (`sequential-routes`)**: Anchor true ending at `100%` and allocate fixed spans per route (e.g., Route A `0–35%`, Route B `35–65%`, Routes C/D/E `65–100%`). Single-playthrough reviews stop at Route A's end.

#### T4b. Parallel Multi-Route (平行分支多周目)
- **Traits**: Multiple parallel routes in any order (e.g., *Fire Emblem: Three Houses*, *Triangle Strategy*).
- **Candidate Schemes**:
  - **Option A (Recommended, `route-plus-replay`)**: `0–75%` covers one complete first playthrough along shared structural beats; `85–100%` covers replay value vs. route repetition fatigue (naming routes in `note`).
  - **Option B (`single-campaign`)**: `0–100%` covers one full campaign when most critics only finish one route, OR when multiple routes converge within the same single save file (note branch impressions inside the corresponding early/mid points rather than stretching them to `85–100`).

### T5. Match-Based / Strategy / Soft-Goal Sandbox (单局循环 / 策略 / 模拟建造型)
- **Traits**: No single scripted ending, but strong early/mid/late pacing within one match or save; encourages replaying with different factions/leaders.
- **Examples**: *Civilization*, *Stellaris*, *Factorio*, *Stardew Valley*, *Oxygen Not Included*, *Cities: Skylines*.
- **Candidate Schemes**:
  - **Option A (Recommended, `match-pacing`)**: `0–100%` tracks one standard match/save (e.g., *Civ*: `0–25%` early expansion → `50%` mid-game snowballs → `75–100%` late-game victory & turn slog). Leader/faction variance stays in IQR and `note`.
  - **Option B (`log-hours`)**: When critics talk mostly in hours played (onboarding → hook → 100h longevity).
  - **Option C (`soft-goal-endgame`)**: `0–75%` to first soft goal (first rocket / Community Center), `80–100%` megabase / perfection.

### T6. Free-Order Open World / Stage Anthology (强非线性开放世界 / 关卡合集型)
- **T6a (Free-Order Open World)** — e.g., *Breath of the Wild*, *Tears of the Kingdom*:
  - Anchor by **player cognitive/experience phase**, not map names: `0%` tutorial/plateau → `30–55%` systemic discovery golden age → `75–85%` late-game repetition/cleanup → `100%` finale & wrap-up.
- **T6b (Stage Anthology / Party Collection)** — e.g., *Mario Party*, standalone mission sandboxes:
  - Sample 3–5 reviews first. If critics describe "fresh early hours → repetitive later", use `log-hours`. If reviews only compare isolated modes with no temporal arc, recommend skipping the curve or accepting many `points: []` outlets.

### T7. Live-Service / PvP / Pure Endless (持续运营 / 多人竞技 / 纯沙盒无终点型)
- **Examples**: *Overwatch*, *Helldivers 2*, *Minecraft*, *Animal Crossing*.
- **Candidate Schemes**:
  - **Option A (`log-hours`)**: Onboarding (`10%`) → core loop hook (`35%`) → progression depth (`70%`) → long-term retention & live-ops health (`100%`).
  - **Option B (Decline to Plot)**: If reviews focus almost exclusively on servers, monetization, and balance with no stage progression, advise the user against forcing a distorted journey curve.
