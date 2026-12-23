# Game Journey Score Skill

<p align="center">
  <a href="#english">English</a> ·
  <a href="#中文">中文</a>
</p>

An **Agent Skill** that turns critic reviews of any video game into an interactive **Game Journey Score (游戏旅程评分)** curve — showing how the play experience actually rises and falls from opening hours to credits or endgame, rather than collapsing a 40-hour journey into one flat number.

---

## English

### Features

- **Interactive standalone HTML report** — zero CDN dependencies, offline-ready, light & dark themes, hover/click-to-pin per-stage critic commentary, median curve + 25%–75% IQR consensus band, and an overall-score dashed baseline.
- **Zero-dependency Node.js scripts** — `scripts/*.mjs` parse OpenCritic CSVs, clean review bodies, pack extraction batches, run deterministic QA, and render the HTML viewer. Node.js ≥ 18 only; no `npm install`.
- **Anti-distortion methodology** — 7 journey archetypes (`T1`–`T7`, including `log-hours` for 100h+ games), shared milestone calibration, overall-score de-anchoring, verbatim evidence grounding (stripped from public output), and QA checks.
- **Format fallbacks** — Agent Artifact / Canvas, structured Markdown, or validated JSON when HTML export is unavailable or the user asks for another format.

### Compatible Agents

Works with **Claude Code**, **Codex**, **Antigravity**, **Cursor**, and any other tool supporting the Agent Skills standard.

### Installation

#### 1. Install via CLI (Recommended)

```bash
npx skills add fenxer/game-journey-score
```

Preview the skill without installing:

```bash
npx skills add fenxer/game-journey-score --list
```

Install globally, or pin a release:

```bash
npx skills add fenxer/game-journey-score -g
npx skills add fenxer/game-journey-score@v1.0.0 --skill game-journey-score
```

#### 2. Ask your AI Agent

Paste this prompt directly into your agent:

```text
Install the game-journey-score skill from https://github.com/fenxer/game-journey-score (folder: skills/game-journey-score) into my skills directory.
```

#### 3. Manual Installation

Clone or download this repository and copy `skills/game-journey-score/` into your skills folder:

- **Project workspace**: `.agents/skills/game-journey-score/` or `.claude/skills/game-journey-score/` or `.cursor/skills/game-journey-score/`
- **Global (personal)**: `~/.agents/skills/game-journey-score/` or `~/.claude/skills/game-journey-score/`

### Quick Start Prompt

```text
Generate a Game Journey Score chart for Hollow Knight: Silksong.
```

If the agent cannot download reviews from OpenCritic, open `https://opencritic.com/game/<game_id>/<game_slug>/export`, click the purple **CSV** button, and upload the CSV.

> When publishing or sharing charts built from OpenCritic exports, please **credit OpenCritic**.

---

## 中文

### 特性介绍

- **可交互独立 HTML 报告**：无 CDN 依赖、可离线打开，支持浅色/深色主题、悬停或点击钉住各阶段媒体解说、中位数曲线 + 25%–75% IQR 共识带，以及总评虚线基准。
- **零依赖 Node.js 脚本**：`scripts/*.mjs` 负责解析 OpenCritic CSV、清洗评测正文、打包抽取批次、确定性 QA 和渲染 HTML。只需 Node.js ≥ 18，无需 `npm install`。
- **防失真方法**：7 种旅程原型（`T1`–`T7`，含 100 小时以上游戏的 `log-hours`）、共享里程碑校准、去掉总评锚定、原文证据落地（公开产物中会剥离原文引用），以及 QA 检查。
- **格式回退**：在无法导出 HTML，或用户指定其他格式时，可输出 Agent Artifact / Canvas、结构化 Markdown，或校验后的 JSON。

### 适配工具

适配 **Claude Code**、**Codex**、**Antigravity**、**Cursor** 等支持 Agent Skills 标准的 AI 工具。

### 安装方式

#### 1. 通过 CLI 一键安装（推荐）

```bash
npx skills add fenxer/game-journey-score
```

只预览、不安装：

```bash
npx skills add fenxer/game-journey-score --list
```

全局安装，或固定到某个版本：

```bash
npx skills add fenxer/game-journey-score -g
npx skills add fenxer/game-journey-score@v1.0.0 --skill game-journey-score
```

#### 2. 让你的 AI Agent 一句话安装

直接复制到你的 Agent 对话框发送：

```text
请帮我从 https://github.com/fenxer/game-journey-score 安装 game-journey-score skill（目录：skills/game-journey-score）到我的 skills 目录。
```

#### 3. 手动安装

克隆或下载本仓库，将 `skills/game-journey-score/` 文件夹复制到你的 skills 目录：

- **当前项目级**：`.agents/skills/game-journey-score/`、`.claude/skills/game-journey-score/` 或 `.cursor/skills/game-journey-score/`
- **本机全局**：`~/.agents/skills/game-journey-score/` 或 `~/.claude/skills/game-journey-score/`

### 安装后这样触发

```text
帮我生成《Hollow Knight: Silksong》的游戏旅程评分。
```

如果 Agent 无法自动从 OpenCritic 下载评测列表，请打开 `https://opencritic.com/game/<game_id>/<game_slug>/export`，点击紫色 **CSV** 按钮，再把 CSV 发给 Agent。

> 使用 OpenCritic 导出数据制作或分享图表时，请注明来源 **OpenCritic**。

---

## License

[MIT](./LICENSE) © 2026 fenx
