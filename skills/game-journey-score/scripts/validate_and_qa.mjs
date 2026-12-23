#!/usr/bin/env node
/**
 * Zero-dependency schema validator, batch merger, evidence verifier/stripper,
 * and deterministic QA detector for the game-journey-score skill (Node.js >= 18).
 *
 * Usage:
 *   node scripts/validate_and_qa.mjs <work-dir> [--out <stage-score.json>]
 *   node scripts/validate_and_qa.mjs --validate-only <stage-score.json>
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { analyzeReviewText, STAGE_CUE_RE } from './parse_reviews.mjs';

const MAX_OUTLETS = 200;
const MAX_POINTS_PER_OUTLET = 40;
const MAX_MILESTONES = 16;
const OUTLET_ID_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const JOURNEY_TYPE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/;
const SCHEME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/;

const HOURS_RE = /\b(\d{1,4})(?:\s*[-–~to]+\s*(\d{1,4}))?\s*\+?\s*(?:hours?|hrs?|stunden|horas?|heures?|ore|godzin|uur|tuntia|saat|시간|時間|小时)\b/gi;
const CJK_HOURS_RE = /(\d{1,4})(?:\s*[-–~到至]+\s*(\d{1,4}))?\s*\+?\s*(?:个小时|小时|小時|時間|시간)/g;

const TEMPORAL_NOTE_RE = /小时|前期|初期|开局|新手|上手|教程|序章|前几|最初|中段|中期|中盘|后期|后段|终盘|终局|通关|结局|收尾|之后|随后|随着|玩久|多局|反复|数小时|几十|百小时|第\s*\d|起飞|转折|瓶颈|疲劳|倦怠|持续|贯穿|长时|长线|长期|越玩越|原文未给|前半|后半|初见|入门|进阶|深度|耐玩|首通|周目|阶段|流程|尾段|最终|首个|首领|Boss|关卡|章节|冲刺|解锁|\b(?:hour|hours|hrs|early|opening|prologue|tutorial|onboarding|first|initial|mid[- ]?game|halfway|middle|late[- ]?game|later|end[- ]?game|ending|finale|credits|final|boss|act|chapter|run|runs|playthrough|eventually|after|once|over time|fatigue|burnout|repetitive|loop|click|clicks|clicked|progression|pacing|stretch|throughout|unverified hours)\b/i;
const GENERIC_VERDICT_NOTE_RE = /^(?:通关总结|总评|总结|整体评价|整体总结|最终评价|overall verdict|final verdict|summary|overall impression)/i;
const EXPLICIT_ENDING_NOTE_RE = /结局|滚字幕|演职员表|片尾|最终序列|终局收尾|\b(?:ending|finale|final boss|credits|epilogue|climax)\b/i;
const STRONG_NEGATIVE_NOTE_RE = /打断|晦涩|挫败|枯燥|拖沓|烂尾|卡死|崩溃|劝退|失衡|折磨|乏味|硬伤|坐牢|崩坏|失望|粗糙|\b(?:tedious|frustrating|slog|broken|boring|drags|repetitive|terrible|miserable|disappointing|unfair|confusing|burnout|collapse)\b/i;
const POSITIVE_BALANCE_NOTE_RE = /但|不过|依然|仍|却|出色|惊艳|有趣|扎实|高光|令人满意|愉快|上头|好评|推荐|吸引|惊喜|动人|落泪|\b(?:but|however|still|yet|great|excellent|brilliant|fun|rewarding|strong|hooked|compelling|satisfying|thrilling|amazing|moves|moving)\b/i;

/* -------------------------------------------------------------------------- */
/*  Schema Validation                                                         */
/* -------------------------------------------------------------------------- */

function isRecord(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isHttpUrl(v) {
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateStageScorePayload(payload) {
  const errors = [];
  if (!isRecord(payload)) return { ok: false, errors: [{ path: '', message: 'must be an object' }] };

  const journeyType = typeof payload.journey_type === 'string' ? payload.journey_type.trim() : '';
  if (!JOURNEY_TYPE_RE.test(journeyType)) {
    errors.push({ path: 'journey_type', message: 'must be a short type code (e.g. T1, T2, T3)' });
  }
  const scheme = typeof payload.scheme === 'string' ? payload.scheme.trim() : '';
  if (!SCHEME_RE.test(scheme)) {
    errors.push({ path: 'scheme', message: 'must be a short scheme identifier (e.g. default, log-hours)' });
  }

  if (payload.milestones !== undefined) {
    if (!Array.isArray(payload.milestones)) {
      errors.push({ path: 'milestones', message: 'must be an array' });
    } else if (payload.milestones.length > MAX_MILESTONES) {
      errors.push({ path: 'milestones', message: `must contain at most ${MAX_MILESTONES} milestones` });
    } else {
      let prev = -1;
      for (const [idx, m] of payload.milestones.entries()) {
        const p = `milestones[${idx}]`;
        if (!isRecord(m)) {
          errors.push({ path: p, message: 'must be an object' });
          continue;
        }
        if (typeof m.progress !== 'number' || !Number.isInteger(m.progress) || m.progress < 0 || m.progress > 100) {
          errors.push({ path: `${p}.progress`, message: 'must be an integer between 0 and 100' });
        } else if (m.progress <= prev) {
          errors.push({ path: `${p}.progress`, message: 'must be strictly ascending' });
        } else {
          prev = m.progress;
        }
        const label = typeof m.label === 'string' ? m.label.trim() : '';
        if (!label || label.length > 80) {
          errors.push({ path: `${p}.label`, message: 'must be a string between 1 and 80 characters' });
        }
      }
    }
  }

  if (!Array.isArray(payload.outlets)) {
    errors.push({ path: 'outlets', message: 'must be an array' });
  } else if (payload.outlets.length > MAX_OUTLETS) {
    errors.push({ path: 'outlets', message: `must contain at most ${MAX_OUTLETS} outlets` });
  } else {
    const seenIds = new Set();
    for (const [idx, o] of payload.outlets.entries()) {
      const p = `outlets[${idx}]`;
      if (!isRecord(o)) {
        errors.push({ path: p, message: 'must be an object' });
        continue;
      }
      const id = typeof o.id === 'string' ? o.id.trim() : '';
      if (!OUTLET_ID_RE.test(id)) errors.push({ path: `${p}.id`, message: 'must be a lowercase slug (a-z, 0-9, -, _)' });
      else if (seenIds.has(id)) errors.push({ path: `${p}.id`, message: `duplicate outlet id "${id}"` });
      else seenIds.add(id);

      const name = typeof o.name === 'string' ? o.name.trim() : '';
      if (!name || name.length > 120) errors.push({ path: `${p}.name`, message: 'must be 1..120 characters' });

      const reviewUrl = typeof o.reviewUrl === 'string' ? o.reviewUrl.trim() : '';
      if (!reviewUrl || reviewUrl.length > 1000 || !isHttpUrl(reviewUrl)) {
        errors.push({ path: `${p}.reviewUrl`, message: 'must be a valid http(s) URL' });
      }

      if (o.overallScore !== undefined && o.overallScore !== null) {
        if (typeof o.overallScore !== 'number' || !Number.isInteger(o.overallScore) || o.overallScore < 0 || o.overallScore > 100) {
          errors.push({ path: `${p}.overallScore`, message: 'must be an integer 0..100 or null' });
        }
      }

      if (!Array.isArray(o.points)) {
        errors.push({ path: `${p}.points`, message: 'must be an array' });
      } else if (o.points.length > MAX_POINTS_PER_OUTLET) {
        errors.push({ path: `${p}.points`, message: `must contain at most ${MAX_POINTS_PER_OUTLET} points` });
      } else {
        let prev = -1;
        for (const [pIdx, pt] of o.points.entries()) {
          const pp = `${p}.points[${pIdx}]`;
          if (!isRecord(pt)) {
            errors.push({ path: pp, message: 'must be an object' });
            continue;
          }
          if (typeof pt.progress !== 'number' || !Number.isInteger(pt.progress) || pt.progress < 0 || pt.progress > 100) {
            errors.push({ path: `${pp}.progress`, message: 'must be an integer 0..100' });
          } else if (pt.progress <= prev) {
            errors.push({ path: `${pp}.progress`, message: 'must be strictly ascending without duplicates' });
          } else {
            prev = pt.progress;
          }
          if (typeof pt.score !== 'number' || !Number.isInteger(pt.score) || pt.score < -10 || pt.score > 10) {
            errors.push({ path: `${pp}.score`, message: 'must be an integer -10..10' });
          }
          if (pt.note !== undefined && pt.note !== null) {
            if (typeof pt.note !== 'string' || pt.note.trim().length > 300) {
              errors.push({ path: `${pp}.note`, message: 'must be a string <= 300 characters' });
            }
          }
        }
      }

      const gap = typeof o.gap === 'string' ? o.gap.trim() : '';
      if (typeof o.gap !== 'string') errors.push({ path: `${p}.gap`, message: 'must be a string' });
      else if (gap.length > 400) errors.push({ path: `${p}.gap`, message: 'must be <= 400 characters' });
      else if (Array.isArray(o.points) && o.points.length === 0 && gap.length === 0) {
        errors.push({ path: `${p}.gap`, message: 'is required when points is empty' });
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/* -------------------------------------------------------------------------- */
/*  Evidence Grounding & Progression Anchor Helpers                           */
/* -------------------------------------------------------------------------- */

function normalizeForQuoteMatch(text) {
  return text
    .toLowerCase()
    .replace(/[*_`~#>\[\]()]/g, ' ')
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u00c0-\u024f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isEvidenceGroundedInText(evidence, cleanText) {
  const normEv = normalizeForQuoteMatch(evidence);
  if (normEv.length < 8) return false;
  const normText = normalizeForQuoteMatch(cleanText);
  if (normText.includes(normEv)) return true;

  const segments = evidence
    .split(/\.{2,}|…/)
    .map((seg) => normalizeForQuoteMatch(seg))
    .filter((seg) => seg.length >= 12);
  if (segments.length >= 2 && segments.every((seg) => normText.includes(seg))) return true;

  const words = normEv.split(' ').filter((w) => w.length >= 3);
  if (words.length >= 5) {
    let matched = 0;
    for (const w of words) {
      if (normText.includes(w)) matched += 1;
    }
    if (matched / words.length >= 0.85) return true;
  }
  return false;
}

export function hasProgressionAnchor(text) {
  if (!text || !text.trim()) return false;
  STAGE_CUE_RE.lastIndex = 0;
  if (STAGE_CUE_RE.test(text)) return true;
  HOURS_RE.lastIndex = 0;
  if (HOURS_RE.test(text)) return true;
  CJK_HOURS_RE.lastIndex = 0;
  if (CJK_HOURS_RE.test(text)) return true;
  return /\b(?:at\s+first|initially|at\s+the\s+start|by\s+the\s+end|towards?\s+the\s+end|second\s+half|first\s+half|back\s+half|final\s+stretch|near\s+the\s+end|before\s+long|within\s+(?:an\s+)?hour|few\s+hours\s+in|hours?\s+later|all\s+the\s+way\s+through|from\s+start\s+to\s+finish|from\s+the\s+first\s+minute|after\s+this\s+point|never\s+(?:improves?|gets?\s+better)|gets?\s+(?:better|worse)\s+(?:later|after))\b/i.test(text);
}

/* -------------------------------------------------------------------------- */
/*  Curve Statistics & Deterministic QA                                       */
/* -------------------------------------------------------------------------- */

function expectedLogHoursProgressCap(hours, maxHours = 100) {
  const scaled = (hours / maxHours) * 100;
  if (scaled <= 5) return 15;
  if (scaled <= 12) return 35;
  if (scaled <= 22) return 45;
  if (scaled <= 38) return 60;
  if (scaled <= 65) return 75;
  if (scaled <= 88) return 88;
  return 100;
}

function interpolateOutletAt(points, progress) {
  if (!points || points.length === 0) return null;
  if (progress < points[0].progress || progress > points[points.length - 1].progress) return null;
  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i];
    if (pt.progress === progress) return pt.score;
    const next = points[i + 1];
    if (next && pt.progress < progress && progress < next.progress) {
      return pt.score + ((progress - pt.progress) / (next.progress - pt.progress)) * (next.score - pt.score);
    }
  }
  return null;
}

function median(values) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const v = s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return Math.round(v * 100) / 100;
}

function mean(values) {
  if (values.length === 0) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
}

function computeCurveOverview(outlets, milestones) {
  const probes = milestones?.length
    ? milestones.map((m) => ({ progress: m.progress, label: m.label }))
    : [0, 25, 50, 75, 100].map((progress) => ({ progress, label: undefined }));

  return probes.map((probe) => {
    const vals = [];
    for (const o of outlets) {
      const v = interpolateOutletAt(o.points, probe.progress);
      if (v !== null) vals.push(v);
    }
    return {
      progress: probe.progress,
      ...(probe.label ? { label: probe.label } : {}),
      sample_count: vals.length,
      mean_score: mean(vals),
      median_score: median(vals),
      low_sample: vals.length <= 2
    };
  });
}

function detectQaIssues({
  entries,
  outlets,
  fetchMeta,
  config,
  duplicateIds,
  missingExtractedIds,
  evidenceByOutletId,
  cleanTextByOutletId,
  overriddenIds
}) {
  const issues = [];
  const byEntryId = new Map(entries.map((e) => [e.id, e]));
  const milestones = config.milestones ?? [];
  const milestoneSet = new Set(milestones.map((m) => m.progress));
  const isLogHours = config.scheme === 'log-hours';
  const maxHours = config.log_hours_max ?? 100;

  if (!isLogHours && milestones.length > 0) {
    const minP = Math.min(...milestones.map((m) => m.progress));
    if (minP > 0) {
      issues.push({
        id: '__config__',
        name: config.game_title || 'Config',
        code: 'opening_milestone_not_zero',
        severity: 'warn',
        message: `First milestone starts at progress=${minP} for non-log-hours scheme "${config.scheme}"; anchor opening at 0 so 0-${minP}% is not blank.`
      });
    }
  }

  for (const dupId of duplicateIds) {
    issues.push({ id: dupId, name: byEntryId.get(dupId)?.name ?? dupId, code: 'duplicate_outlet', severity: 'error', message: `Duplicate outlet "${dupId}" in batch outputs.` });
  }
  for (const missId of missingExtractedIds) {
    issues.push({ id: missId, name: byEntryId.get(missId)?.name ?? missId, code: 'missing_outlet', severity: 'error', message: `Fetched review "${missId}" missing from out/*.json.` });
  }
  for (const entry of entries) {
    const rec = fetchMeta[entry.id];
    if (rec?.status === 'failed') {
      issues.push({ id: entry.id, name: entry.name, code: 'fetch_failed', severity: 'warn', message: `Fetch failed (${rec.error ?? 'unknown'}); excluded.` });
    }
  }

  for (const outlet of outlets) {
    const rec = fetchMeta[outlet.id];
    const sig = rec?.signals;
    const isOverridden = overriddenIds.has(outlet.id);

    if (rec?.status === 'ok' && sig) {
      if (sig.clean_chars < 1000) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'short_clean_text', severity: 'warn', message: `Cleaned text very short (${sig.clean_chars} chars).` });
      }
      if (sig.pagination_suspected && (rec.pages_fetched ?? 1) <= 1) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'possible_pagination', severity: 'warn', message: 'Pagination markers detected while only 1 page fetched.' });
      }
      if (outlet.points.length === 0 && sig.clean_chars >= 4000 && sig.stage_cue_count >= 5 && sig.playtime_mentions.some((m) => m.kind === 'reviewer')) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'suspicious_empty_points', severity: 'warn', message: `points: [] despite ${sig.stage_cue_count} stage cues and reviewer playtime mentions.` });
      }

      if (isLogHours && outlet.points.length > 0) {
        const maxProgress = outlet.points[outlet.points.length - 1].progress;
        const maxAmb = sig.playtime_mentions.filter((m) => m.kind === 'ambiguous' && m.hours <= 160).reduce((m, c) => Math.max(m, c.hours), 0);
        const bestHours = Math.max(sig.max_reviewer_hours ?? 0, maxAmb);
        if (maxProgress >= 90 && bestHours < Math.round(maxHours * 0.78)) {
          issues.push({
            id: outlet.id,
            name: outlet.name,
            code: 'content_length_stretch',
            severity: 'warn',
            message: `Plotted at progress=${maxProgress} on log-hours without >=${Math.round(maxHours * 0.78)}h reviewer playtime (content mention: ${sig.max_content_hours ?? 'none'}).`
          });
        }
        if (sig.max_reviewer_hours !== null && maxAmb <= sig.max_reviewer_hours && maxProgress > expectedLogHoursProgressCap(sig.max_reviewer_hours, maxHours) + 15) {
          issues.push({
            id: outlet.id,
            name: outlet.name,
            code: 'playtime_overshoot',
            severity: 'warn',
            message: `Reviewer playtime ~${sig.max_reviewer_hours}h (expected <=${expectedLogHoursProgressCap(sig.max_reviewer_hours, maxHours)}), but max progress is ${maxProgress}.`
          });
        }
      }
    }

    if (outlet.points.length > 0 && typeof outlet.overallScore === 'number') {
      if (outlet.overallScore >= 78 && outlet.points.every((p) => p.score < 0)) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'score_verdict_tension', severity: 'warn', message: `Overall ${outlet.overallScore}/100 yet all ${outlet.points.length} point(s) are negative; check if core gameplay praise was omitted.` });
      } else if (outlet.overallScore <= 55 && outlet.points.every((p) => p.score >= 5)) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'score_verdict_tension', severity: 'warn', message: `Overall ${outlet.overallScore}/100 yet all points are >= +5.` });
      }
    }

    for (let i = 1; i < outlet.points.length; i += 1) {
      const prev = outlet.points[i - 1];
      const curr = outlet.points[i];
      if (curr.progress - prev.progress <= 10 && prev.score < 0 && curr.score >= 4 && Math.abs(curr.score - prev.score) >= 6 && prev.progress >= 25) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'sharp_adjacent_swing', severity: 'warn', message: `Tight mid/late swing ${prev.progress}:${prev.score} -> ${curr.progress}:${curr.score}; check if concurrent pros/cons were split.` });
        break;
      }
    }

    const rawPoints = evidenceByOutletId.get(outlet.id);
    const cleanText = cleanTextByOutletId.get(outlet.id);
    let unanchoredCount = 0;

    if (!isOverridden && rawPoints && rawPoints.length > 0) {
      const missingEv = [];
      const ungrounded = [];
      const unanchored = [];
      for (const pt of rawPoints) {
        const ev = (pt.evidence ?? '').trim();
        if (!ev) {
          missingEv.push(pt.progress);
          continue;
        }
        if (cleanText && !isEvidenceGroundedInText(ev, cleanText)) ungrounded.push(pt.progress);
        if (!hasProgressionAnchor(ev)) {
          unanchoredCount += 1;
          unanchored.push(`${pt.progress}("${ev.slice(0, 50)}")`);
        }
      }
      if (ungrounded.length > 0) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'ungrounded_evidence', severity: 'error', message: `Verbatim evidence at progress [${ungrounded.join(', ')}] not found in review text.` });
      }
      if (unanchored.length > 0) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'unanchored_evidence', severity: 'warn', message: `Quote(s) lack explicit time/chapter/stage cue: ${unanchored.slice(0, 3).join('; ')}.` });
      }
      if (missingEv.length > 0 && missingEv.length === rawPoints.length && rawPoints.length >= 2) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'missing_evidence', severity: 'warn', message: `All ${missingEv.length} points lack verbatim evidence quotes.` });
      }
    }

    if (!isOverridden && rec?.status === 'ok' && sig && outlet.points.length > 0) {
      const allOnMilestones = milestoneSet.size > 0 && outlet.points.every((p) => milestoneSet.has(p.progress));
      const lowSourceProgression = sig.stage_cue_count <= 2 && sig.playtime_mentions.length === 0;
      const fewerCues = sig.stage_cue_count < outlet.points.length && sig.max_reviewer_hours === null;
      if ((outlet.points.length >= 3 && (lowSourceProgression || (allOnMilestones && fewerCues))) || (outlet.points.length >= 2 && unanchoredCount >= Math.ceil(outlet.points.length / 2))) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'possible_topic_mapping', severity: 'warn', message: `${outlet.points.length} stage points extracted while source text has only ${sig.stage_cue_count} stage cues.` });
      }
      const lastPt = outlet.points[outlet.points.length - 1];
      if (lastPt.progress >= 95 && lastPt.note && GENERIC_VERDICT_NOTE_RE.test(lastPt.note) && sig.stage_cue_count <= 3) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'possible_topic_mapping', severity: 'warn', message: `Point at ${lastPt.progress} reads like a generic verdict rather than an ending review.` });
      }
      if (!isLogHours && config.journey_type === 'T1' && milestones.some((m) => m.progress >= 95) && lastPt.progress <= 80 && lastPt.note && EXPLICIT_ENDING_NOTE_RE.test(lastPt.note)) {
        issues.push({ id: outlet.id, name: outlet.name, code: 'ending_misplaced', severity: 'warn', message: `T1 review discusses ending/credits at progress=${lastPt.progress}; move ending evaluation to 95–100.` });
      }
    }

    if (!isOverridden) {
      for (const pt of outlet.points) {
        if (pt.score >= 4 && pt.note && STRONG_NEGATIVE_NOTE_RE.test(pt.note) && !POSITIVE_BALANCE_NOTE_RE.test(pt.note)) {
          issues.push({ id: outlet.id, name: outlet.name, code: 'score_sentiment_mismatch', severity: 'warn', message: `Point (${pt.progress}:+${pt.score}) has a predominantly negative note ("${pt.note.slice(0, 60)}").` });
          break;
        }
      }
      for (const pt of outlet.points) {
        if (pt.progress >= 15 && pt.progress <= 85 && pt.note && !TEMPORAL_NOTE_RE.test(pt.note)) {
          issues.push({ id: outlet.id, name: outlet.name, code: 'unanchored_note', severity: 'warn', message: `Mid-game point (${pt.progress}:${pt.score}) note lacks temporal/stage cue ("${pt.note.slice(0, 60)}").` });
          break;
        }
      }
    }
  }

  return issues;
}

/* -------------------------------------------------------------------------- */
/*  Work-Dir Merge & CLI Runner                                               */
/* -------------------------------------------------------------------------- */

async function readOptionalJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

async function runWorkDirMerge(workDir, explicitOutPath) {
  const root = resolve(workDir);
  const reviews = JSON.parse(await readFile(resolve(root, 'reviews.json'), 'utf8'));
  const config = JSON.parse(await readFile(resolve(root, 'config.json'), 'utf8'));
  const fetchMeta = await readOptionalJson(resolve(root, 'fetch-meta.json'), {});
  const overrides = await readOptionalJson(resolve(root, 'overrides.json'), {});
  const cleanDir = resolve(root, 'clean');

  // Auto-populate fetchMeta for clean/*.txt files if fetch-meta.json was not written
  const cleanFiles = new Set(await readdir(cleanDir).catch(() => []));
  for (const entry of reviews) {
    if (!fetchMeta[entry.id] && cleanFiles.has(`${entry.id}.txt`)) {
      const txt = await readFile(resolve(cleanDir, `${entry.id}.txt`), 'utf8');
      fetchMeta[entry.id] = { status: 'ok', pages_fetched: 1, signals: analyzeReviewText(txt, txt, false) };
    }
  }

  const outDir = resolve(root, 'out');
  const outFiles = (await readdir(outDir).catch(() => []))
    .filter((n) => n.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const extractedById = new Map();
  const duplicateIds = new Set();

  const ingestFile = async (filePath) => {
    const raw = JSON.parse(await readFile(filePath, 'utf8'));
    const list = Array.isArray(raw?.outlets) ? raw.outlets : (Array.isArray(raw) ? raw : (raw?.id ? [raw] : []));
    for (const item of list) {
      if (!item || typeof item.id !== 'string') continue;
      if (extractedById.has(item.id)) {
        duplicateIds.add(item.id);
        continue;
      }
      extractedById.set(item.id, item);
    }
  };

  for (const f of outFiles) await ingestFile(resolve(outDir, f));
  if (outFiles.length === 0) {
    const fallbackSingle = await readOptionalJson(resolve(root, 'extracted.json'), null);
    if (fallbackSingle) await ingestFile(resolve(root, 'extracted.json'));
  }

  const missingExtractedIds = new Set();
  const mergedOutlets = [];
  const evidenceByOutletId = new Map();
  const cleanTextByOutletId = new Map();
  const overriddenIds = new Set();

  for (const entry of reviews) {
    const rec = fetchMeta[entry.id];
    const override = overrides[entry.id];
    if (override?.drop) continue;
    if (rec?.status === 'failed' && !override) continue;

    const extracted = extractedById.get(entry.id);
    if (!extracted && !override) {
      if (rec?.status === 'ok') missingExtractedIds.add(entry.id);
      continue;
    }

    if (override) overriddenIds.add(entry.id);
    if (extracted) evidenceByOutletId.set(entry.id, extracted.points ?? []);
    if (cleanFiles.has(`${entry.id}.txt`)) {
      cleanTextByOutletId.set(entry.id, await readFile(resolve(cleanDir, `${entry.id}.txt`), 'utf8'));
    }

    const rawPoints = override?.points ?? extracted?.points ?? [];
    // Strip internal `evidence` quotes before writing public output
    const points = rawPoints.map((pt) => ({
      progress: pt.progress,
      score: pt.score,
      ...(pt.note ? { note: pt.note } : {})
    }));

    mergedOutlets.push({
      id: entry.id,
      name: override?.name ?? entry.name,
      reviewUrl: entry.url,
      overallScore: entry.score ?? null,
      points,
      gap: override?.gap ?? extracted?.gap ?? ''
    });
  }

  const slug = (config.game_slug || config.game_title || 'game')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'game';
  const today = new Date().toISOString().slice(0, 10);
  const payload = {
    game_title: config.game_title || slug,
    journey_type: config.journey_type || 'T1',
    scheme: config.scheme || 'default',
    milestones: config.milestones || [],
    notes: config.notes || `Critic reviews for ${config.game_title || slug} (${mergedOutlets.length} reviews), read ${today}.`,
    outlets: mergedOutlets
  };

  const validation = validateStageScorePayload(payload);
  const issues = detectQaIssues({
    entries: reviews,
    outlets: mergedOutlets,
    fetchMeta,
    config,
    duplicateIds,
    missingExtractedIds,
    evidenceByOutletId,
    cleanTextByOutletId,
    overriddenIds
  });

  const scoredOutlets = mergedOutlets.filter((o) => o.points.length > 0);
  const overallScores = mergedOutlets.map((o) => o.overallScore).filter((s) => typeof s === 'number');
  const overallMean = mean(overallScores);
  const overallBaseline = overallMean !== null ? Math.round(((overallMean - 50) / 5) * 100) / 100 : null;
  const failedFetches = reviews
    .filter((r) => fetchMeta[r.id]?.status === 'failed')
    .map((r) => ({ id: r.id, name: r.name, url: r.url, reason: fetchMeta[r.id]?.error ?? 'unknown' }));

  const flaggedIds = [...new Set(issues.filter((i) => i.code !== 'fetch_failed' && i.code !== 'opening_milestone_not_zero').map((i) => i.id))];

  const report = {
    generated_at: new Date().toISOString(),
    valid: validation.ok,
    validation_errors: validation.errors,
    stats: {
      csv_total: reviews.length,
      included_outlets: mergedOutlets.length,
      scored_outlets: scoredOutlets.length,
      empty_outlets: mergedOutlets.length - scoredOutlets.length,
      total_points: mergedOutlets.reduce((s, o) => s + o.points.length, 0),
      overall_score_count: overallScores.length,
      overall_score_mean: overallMean,
      overall_baseline_10: overallBaseline,
      failed_fetches: failedFetches
    },
    curve_overview: computeCurveOverview(mergedOutlets, config.milestones),
    issue_count: issues.length,
    flagged_outlet_ids: flaggedIds,
    issues
  };

  const outputPath = resolve(explicitOutPath || resolve(root, `${slug}-stage-score.json`));
  const qaReportPath = resolve(root, 'qa-report.json');
  const qaPackPath = resolve(root, 'qa-pack.md');

  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await writeFile(qaReportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const qaLines = flaggedIds.length === 0
    ? ['# QA Review Pack', '', 'No flagged outlets require follow-up.']
    : [`# QA Review Pack (${flaggedIds.length} flagged outlets)`, 'Put fixes in `overrides.json` (keyed by outlet id) and re-run `validate_and_qa.mjs`.', ''];

  const byId = new Map(mergedOutlets.map((o) => [o.id, o]));
  const entryById = new Map(reviews.map((r) => [r.id, r]));
  for (const id of flaggedIds) {
    const o = byId.get(id);
    const e = entryById.get(id);
    const outletIssues = issues.filter((i) => i.id === id);
    qaLines.push(`## ${e?.name ?? id} (\`${id}\`) | overallScore=${e?.score ?? 'null'}`);
    if (e?.url) qaLines.push(`URL: ${e.url}`);
    qaLines.push('### Issues');
    for (const iss of outletIssues) qaLines.push(`- [${iss.severity.toUpperCase()} / ${iss.code}] ${iss.message}`);
    if (o) {
      const displayPts = overriddenIds.has(id) ? o.points : (evidenceByOutletId.get(id) ?? o.points);
      qaLines.push('### Extracted Points', '```json', JSON.stringify({ points: displayPts, gap: o.gap }, null, 2), '```');
    }
    qaLines.push('---', '');
  }
  await writeFile(qaPackPath, `${qaLines.join('\n')}\n`, 'utf8');

  console.log(JSON.stringify({
    ok: validation.ok && !issues.some((i) => i.severity === 'error'),
    output_path: outputPath,
    qa_report_path: qaReportPath,
    qa_pack_path: qaPackPath,
    valid: validation.ok,
    validation_error_count: validation.errors.length,
    error_issues: issues.filter((i) => i.severity === 'error').length,
    warn_issues: issues.filter((i) => i.severity === 'warn').length,
    flagged_outlets: flaggedIds.length,
    stats: report.stats
  }, null, 2));
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--validate-only') {
    const filePath = args[1];
    if (!filePath) throw new Error('Usage: node validate_and_qa.mjs --validate-only <stage-score.json>');
    const payload = JSON.parse(await readFile(resolve(filePath), 'utf8'));
    const res = validateStageScorePayload(payload);
    const outlets = Array.isArray(payload.outlets) ? payload.outlets : [];
    const scored = outlets.filter((o) => Array.isArray(o.points) && o.points.length > 0);
    const overallScores = outlets.map((o) => o.overallScore).filter((s) => typeof s === 'number');
    const overallMean = mean(overallScores);
    console.log(JSON.stringify({
      ok: res.ok,
      errors: res.errors,
      outlet_count: outlets.length,
      scored_outlets: scored.length,
      total_points: outlets.reduce((s, o) => s + (Array.isArray(o.points) ? o.points.length : 0), 0),
      overall_score_mean: overallMean,
      overall_baseline_10: overallMean !== null ? Math.round(((overallMean - 50) / 5) * 100) / 100 : null,
      curve_overview: computeCurveOverview(outlets, payload.milestones)
    }, null, 2));
    if (!res.ok) process.exit(1);
    return;
  }

  const workDir = args[0];
  if (!workDir || workDir.startsWith('--')) {
    console.error('Usage:\n  node validate_and_qa.mjs <work-dir> [--out <stage-score.json>]\n  node validate_and_qa.mjs --validate-only <stage-score.json>');
    process.exit(1);
  }
  const outIdx = args.indexOf('--out');
  const outPath = outIdx !== -1 ? args[outIdx + 1] : undefined;
  await runWorkDirMerge(workDir, outPath);
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isDirect) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
