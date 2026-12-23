# Game Journey Score (`game-journey-score`)

An Agent Skill that turns critic reviews of any video game into an interactive **Game Journey Score (游戏旅程评分)** curve — showing how the play experience actually rises and falls from opening hours to credits or endgame, rather than collapsing a 40-hour journey into one flat number.

Public repository: [https://github.com/fenxer/game-journey-score](https://github.com/fenxer/game-journey-score)

## What It Produces

- **Interactive standalone HTML report (default)** — zero external CDN dependencies, offline-ready, light & dark themes, hover/click-to-pin per-stage critic commentary, median curve + 25%–75% IQR consensus band, overall score dashed baseline (`(overallScore - 50) / 5`), outlet toggles, and empty-outlet explanations.
- **Flexible fallbacks** — also works inside Agent HTML Artifacts / Canvas / Generative UI, or degrades cleanly to a structured Markdown report + validated JSON when requested or in text-only environments.
- **Anti-distortion methodology** — 7 game journey archetypes (`T1`–`T7`, including `log-hours` for 100h+ roguelikes/sandboxes), shared milestone calibration, overall-score de-anchoring, verbatim evidence grounding (stripped from final public output), and deterministic QA checks.

## Directory Structure

```text
game-journey-score/
├── SKILL.md                         # Main agent runbook
├── README.md                        # Human guide & installation
├── references/
│   ├── game-types.md                # T1–T7 journey archetypes & log-hours scale
│   ├── extraction-rules.md          # Scoring rubric (-10..+10), QA rules & JSON schema
│   └── output-formats.md            # HTML (default), Artifact/Canvas, Markdown & JSON specs
├── scripts/
│   ├── parse_reviews.mjs            # Zero-dep Node.js (>=18): CSV/JSON parse, HTML/MD clean, calibration & batch packing
│   ├── validate_and_qa.mjs          # Zero-dep Node.js (>=18): merge, strip quotes, schema validation & deterministic QA
│   └── render_html.mjs              # Zero-dep Node.js (>=18): inject JSON into standalone interactive HTML viewer
└── templates/
    └── stage-score-viewer.html      # Self-contained HTML/CSS/JS viewer template
```

## Installation

```bash
npx skills add fenxer/game-journey-score
```

Or copy this directory into your agent's skills folder:

- **Antigravity / Codex / Universal `.agents`**: `.agents/skills/game-journey-score/` or `~/.agents/skills/game-journey-score/`
- **Claude Code**: `.claude/skills/game-journey-score/` or `~/.claude/skills/game-journey-score/`
- **Cursor**: `.cursor/skills/game-journey-score/`

## Quick Usage Examples

- *"帮我生成《Hollow Knight: Silksong》的游戏旅程评分"*
- *"用这份 OpenCritic CSV 生成《Esoteric Ebb》的旅程评分 HTML 图表"*
- *"Generate a Game Journey Score chart for Hades II and render it in Canvas"*

If your agent cannot automatically download reviews from OpenCritic, open `https://opencritic.com/game/<game_id>/<game_slug>/export`, click the purple **CSV** button, and upload the downloaded CSV to your agent.

> When publishing or sharing charts built from OpenCritic exports, please **credit OpenCritic**.
