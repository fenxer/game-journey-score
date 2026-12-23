#!/usr/bin/env node
/**
 * Zero-dependency HTML renderer for the game-journey-score skill (Node.js >= 18).
 *
 * Reads a validated stage-score.json file and injects it into the self-contained
 * website-styled HTML viewer template (zero CDN / external dependencies).
 *
 * Usage:
 *   node scripts/render_html.mjs <stage-score.json> [--out <output.html>] [--title "<Game Title>"] [--subtitle "<Subtitle>"] [--source "<Source Credit>"] [--lang zh|en]
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStageScorePayload } from './validate_and_qa.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = resolve(SCRIPT_DIR, '..', 'templates', 'stage-score-viewer.html');

function parseFlags(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) flags[key] = true;
      else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function escapeHtmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Escape sequences that could prematurely terminate an inline <script type="application/json"> tag. */
function safeInlineJson(value) {
  return JSON.stringify(value, null, 2)
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '<\\!--');
}

function defaultTitleFromPath(filePath) {
  const stem = basename(filePath)
    .replace(/-stage-score\.json$/i, '')
    .replace(/\.json$/i, '');
  return stem
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ') || 'Game Journey Score';
}

async function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  const inputPath = positional[0];
  if (!inputPath) {
    console.error('Usage: node render_html.mjs <stage-score.json> [--out <output.html>] [--title "<Game Title>"] [--subtitle "<Subtitle>"] [--source "<Source Credit>"] [--lang zh|en]');
    process.exit(1);
  }

  const rawPayload = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
  const validation = validateStageScorePayload(rawPayload);
  if (!validation.ok) {
    console.error('Validation failed for stage-score JSON:');
    for (const err of validation.errors) {
      console.error(`  - ${err.path || '<root>'}: ${err.message}`);
    }
    process.exit(1);
  }

  const lang = flags.lang === 'en' ? 'en' : 'zh';
  const gameTitle = flags.title || rawPayload.game_title || defaultTitleFromPath(inputPath);
  const subtitle = flags.subtitle || rawPayload.subtitle || '';
  const sourceCredit = flags.source || rawPayload.source_credit || 'OpenCritic';

  // Ensure internal evidence quotes are never leaked into HTML
  const cleanOutlets = rawPayload.outlets.map((o) => ({
    id: o.id,
    name: o.name,
    reviewUrl: o.reviewUrl,
    overallScore: o.overallScore ?? null,
    points: (o.points || []).map((pt) => ({
      progress: pt.progress,
      score: pt.score,
      ...(pt.note ? { note: pt.note } : {})
    })),
    gap: o.gap || ''
  }));

  const viewerPayload = {
    lang,
    game_title: gameTitle,
    ...(subtitle ? { subtitle } : {}),
    source_credit: sourceCredit,
    journey_type: rawPayload.journey_type || 'T1',
    scheme: rawPayload.scheme || 'default',
    milestones: rawPayload.milestones || [],
    outlets: cleanOutlets
  };

  const template = await readFile(TEMPLATE_PATH, 'utf8');
  const suffix = lang === 'en' ? 'Game Journey Score' : '游戏旅程评分';
  const pageTitle = `${gameTitle} — ${suffix}`;

  const html = template
    .replace('__PAGE_TITLE__', escapeHtmlText(pageTitle))
    .replace('__STAGE_SCORE_JSON__', safeInlineJson(viewerPayload));

  const defaultOut = resolve(
    dirname(resolve(inputPath)),
    `${basename(inputPath).replace(/-stage-score\.json$/i, '').replace(/\.json$/i, '')}-journey-score.html`
  );
  const outPath = resolve(flags.out || defaultOut);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, html, 'utf8');

  console.log(JSON.stringify({
    ok: true,
    html_path: outPath,
    title: gameTitle,
    lang,
    outlets: cleanOutlets.length,
    scored_outlets: cleanOutlets.filter((o) => o.points.length > 0).length
  }, null, 2));
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
