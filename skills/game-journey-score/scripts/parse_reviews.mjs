#!/usr/bin/env node
/**
 * Zero-dependency helper CLI for the game-journey-score skill (Node.js >= 18).
 *
 * Subcommands:
 *   parse       <input.csv|reviews.json> --out-dir <dir> [--top-only] [--sort top-first|csv] [--from N] [--limit N]
 *   clean       <raw-file> --out <clean-file> [--format auto|html|md] [--max-chars 18000] [--url <url>] [--meta <fetch-meta.json> --id <id>]
 *   calibration <work-dir> [--count 4] [--max-chars 4500]
 *   pack        <work-dir> [--batch-size 5] [--max-chars 42000] [--lang zh|en]
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

const DEFAULT_MAX_CLEAN_CHARS = 18_000;
const DEFAULT_BATCH_SIZE = 5;
const DEFAULT_MAX_BATCH_CHARS = 42_000;

/* -------------------------------------------------------------------------- */
/*  CSV / JSON Parsing & Outlet Normalization                                 */
/* -------------------------------------------------------------------------- */

export function parseCsvRecords(input) {
  const text = input.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
}

const LETTER_GRADE_MAP = {
  'A+': 100, A: 95, 'A-': 90,
  'B+': 85, B: 80, 'B-': 75,
  'C+': 70, C: 65, 'C-': 60,
  'D+': 55, D: 50, 'D-': 45,
  F: 30
};

function clampInt(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function normalizeOverallScore(scoreText, ratingText = '') {
  const scoreRaw = (scoreText ?? '').trim();
  const ratingRaw = (ratingText ?? '').trim();

  if (scoreRaw && scoreRaw !== '-1' && !/^unscored|n\/a|none|null|-$/i.test(scoreRaw)) {
    const frac = scoreRaw.match(/^(\d+(?:\.\d+)?)\s*(?:\/|out\s+of)\s*(\d+(?:\.\d+)?)$/i);
    if (frac) {
      const num = Number.parseFloat(frac[1]);
      const den = Number.parseFloat(frac[2]);
      if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
        return clampInt((num / den) * 100, 0, 100);
      }
    }
    const pct = scoreRaw.match(/^(\d+(?:\.\d+)?)\s*%?$/);
    if (pct) {
      const num = Number.parseFloat(pct[1]);
      if (Number.isFinite(num) && num >= 0 && num <= 100) {
        if (num <= 10 && ratingRaw && /(?:\b10\b|\/10)/i.test(ratingRaw) && !/\b100\b/.test(ratingRaw)) {
          return clampInt(num * 10, 0, 100);
        }
        if (num <= 5 && ratingRaw && /(?:\b5\b|\/5)/i.test(ratingRaw) && !/\b10\b|\b100\b/.test(ratingRaw)) {
          return clampInt(num * 20, 0, 100);
        }
        return clampInt(num, 0, 100);
      }
    }
    const letter = LETTER_GRADE_MAP[scoreRaw.toUpperCase()];
    if (letter !== undefined) return letter;
  }

  if (ratingRaw && !/^unscored|n\/a|none|null|recommended|must[- ]play|wait|avoid|worth|buy|skip|-$/i.test(ratingRaw)) {
    const frac = ratingRaw.match(/(\d+(?:\.\d+)?)\s*(?:\/|out\s+of)\s*(\d+(?:\.\d+)?)/i);
    if (frac) {
      const num = Number.parseFloat(frac[1]);
      const den = Number.parseFloat(frac[2]);
      if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
        return clampInt((num / den) * 100, 0, 100);
      }
    }
    const stars = ratingRaw.match(/(\d+(?:\.\d+)?)\s*(?:stars?|★)/i);
    if (stars) {
      const num = Number.parseFloat(stars[1]);
      if (Number.isFinite(num) && num >= 0 && num <= 5) {
        return clampInt(num * 20, 0, 100);
      }
    }
    const letter = LETTER_GRADE_MAP[ratingRaw.toUpperCase()];
    if (letter !== undefined) return letter;
  }

  return null;
}

export function slugifyOutletId(name) {
  const ascii = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.com|\.net|\.org|\.co\.uk|\.eu|\.de|\.fr|\.es|\.it|\.jp/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (ascii || 'outlet').slice(0, 64);
}

const PLATFORM_PATTERNS = [
  { pattern: /\b(?:nintendo[-_ ]?)?switch[-_ ]?2\b/i, slug: 'switch-2', label: 'Switch 2' },
  { pattern: /\b(?:nintendo[-_ ]?)?switch\b/i, slug: 'switch', label: 'Switch' },
  { pattern: /\bps5\b|\bplaystation[-_ ]?5\b/i, slug: 'ps5', label: 'PS5' },
  { pattern: /\bps4\b|\bplaystation[-_ ]?4\b/i, slug: 'ps4', label: 'PS4' },
  { pattern: /\bxbox[-_ ]?series\b|\bxsx\b|\bxbox\b/i, slug: 'xbox', label: 'Xbox' },
  { pattern: /\bsteam[-_ ]?deck\b/i, slug: 'steam-deck', label: 'Steam Deck' },
  { pattern: /\bpc\b|\bsteam\b/i, slug: 'pc', label: 'PC' }
];

function detectPlatformFromUrl(url) {
  for (const candidate of PLATFORM_PATTERNS) {
    if (candidate.pattern.test(url)) return { slug: candidate.slug, label: candidate.label };
  }
  return null;
}

function detectNumericSuffixFromUrl(url) {
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/(\d{4,8})(?:\/|$|\.html?$)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function disambiguateDuplicateOutlets(entries) {
  const byBaseId = new Map();
  for (const entry of entries) {
    const list = byBaseId.get(entry.id) ?? [];
    list.push(entry);
    byBaseId.set(entry.id, list);
  }

  const usedIds = new Set();
  const result = entries.map((entry) => ({ ...entry }));

  for (const [baseId, group] of byBaseId.entries()) {
    if (group.length === 1) {
      usedIds.add(baseId);
      continue;
    }

    const indices = result
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.id === baseId);

    const detected = indices.map(({ item }) => detectPlatformFromUrl(item.url));
    const distinctPlatforms = new Set(detected.map((d) => d?.slug ?? 'default'));

    for (let i = 0; i < indices.length; i += 1) {
      const target = result[indices[i].idx];
      const plat = detected[i];
      let candidateId = baseId;
      let candidateName = target.name;

      if (distinctPlatforms.size === indices.length && plat) {
        candidateId = `${baseId}-${plat.slug}`.slice(0, 78);
        candidateName = `${target.name} (${plat.label})`;
      } else if (distinctPlatforms.size === indices.length && !plat) {
        candidateId = baseId;
        candidateName = `${target.name} (PC)`;
      } else {
        const num = detectNumericSuffixFromUrl(target.url);
        candidateId = num ? `${baseId}-${num}`.slice(0, 78) : `${baseId}-${i + 1}`.slice(0, 78);
        candidateName = plat ? `${target.name} (${plat.label})` : `${target.name} (#${i + 1})`;
      }

      let finalId = candidateId;
      let counter = 2;
      while (usedIds.has(finalId)) {
        finalId = `${candidateId.slice(0, 74)}-${counter}`;
        counter += 1;
      }
      usedIds.add(finalId);
      target.id = finalId;
      target.name = candidateName;
    }
  }

  return result;
}

function findColumnIndex(headers, candidates) {
  const normalized = headers.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, ''));
  for (const candidate of candidates) {
    const idx = normalized.indexOf(candidate);
    if (idx !== -1) return idx;
  }
  for (const candidate of candidates) {
    const idx = normalized.findIndex((h) => h.includes(candidate));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseOpenCriticCsv(csvText) {
  const rows = parseCsvRecords(csvText);
  if (rows.length < 2) {
    throw new Error('CSV must include a header row and at least one review row');
  }
  const headers = rows[0];
  const nameIdx = findColumnIndex(headers, ['outlet', 'publication', 'outletname', 'critic', 'media', 'source', 'name']);
  const urlIdx = findColumnIndex(headers, ['reviewurl', 'externalurl', 'url', 'link', 'articleurl']);
  const scoreIdx = findColumnIndex(headers, ['score', 'numericscore', 'overallscore', 'points']);
  const ratingIdx = findColumnIndex(headers, ['rating', 'grade', 'verdict', 'scoretext']);
  const langIdx = findColumnIndex(headers, ['language', 'lang']);
  const topIdx = findColumnIndex(headers, ['topcritic', 'istopcritic', 'top']);

  if (nameIdx === -1 || urlIdx === -1) {
    throw new Error(`CSV is missing required outlet/url columns; found headers: ${headers.join(', ')}`);
  }

  const parsed = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cells = rows[i];
    const name = (cells[nameIdx] ?? '').trim();
    const url = (cells[urlIdx] ?? '').trim();
    if (!name || !url || !/^https?:\/\//i.test(url)) continue;

    const scoreRaw = scoreIdx !== -1 ? (cells[scoreIdx] ?? '').trim() : '';
    const ratingRaw = ratingIdx !== -1 ? (cells[ratingIdx] ?? '').trim() : '';
    const language = langIdx !== -1 ? ((cells[langIdx] ?? '').trim() || null) : null;
    const topRaw = topIdx !== -1 ? (cells[topIdx] ?? '').trim().toLowerCase() : '';
    const top = topRaw === 'true' || topRaw === '1' || topRaw === 'yes';

    parsed.push({
      row: parsed.length + 1,
      id: slugifyOutletId(name),
      name,
      url,
      score: normalizeOverallScore(scoreRaw, ratingRaw),
      rating: ratingRaw || null,
      language,
      top
    });
  }

  return disambiguateDuplicateOutlets(parsed);
}

export function loadReviewEntriesFromText(rawText, filePath) {
  if (/\.json$/i.test(filePath) || rawText.trimStart().startsWith('[')) {
    const data = JSON.parse(rawText);
    if (!Array.isArray(data)) throw new Error('reviews JSON must be an array');
    const entries = [];
    for (const [index, item] of data.entries()) {
      if (!item || typeof item !== 'object') continue;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const url = typeof item.url === 'string'
        ? item.url.trim()
        : (typeof item.reviewUrl === 'string' ? item.reviewUrl.trim() : '');
      if (!name || !url) continue;
      const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : slugifyOutletId(name);
      const score = typeof item.score === 'number' && Number.isInteger(item.score)
        ? item.score
        : (typeof item.overallScore === 'number' && Number.isInteger(item.overallScore)
          ? item.overallScore
          : normalizeOverallScore(
              typeof item.score === 'string' ? item.score : null,
              typeof item.rating === 'string' ? item.rating : null
            ));
      const top = item.top === true || (typeof item.top === 'string' && item.top.trim().toLowerCase() === 'true');
      entries.push({
        row: typeof item.row === 'number' && Number.isInteger(item.row) ? item.row : index + 1,
        id,
        name,
        url,
        score,
        rating: typeof item.rating === 'string' ? item.rating : null,
        language: typeof item.language === 'string' ? item.language : null,
        top
      });
    }
    return disambiguateDuplicateOutlets(entries);
  }
  return parseOpenCriticCsv(rawText);
}

/* -------------------------------------------------------------------------- */
/*  Cleaning, Pagination Detection & Progression Signal Analysis              */
/* -------------------------------------------------------------------------- */

export function estimateTokens(text) {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0x3040 && code <= 0x30ff)
      || (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1;
    }
  }
  return Math.ceil(cjk / 1.5 + (text.length - cjk) / 3.8);
}

const HTML_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™'
};

function decodeHtmlEntities(input) {
  return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return HTML_ENTITIES[lower] ?? match;
  });
}

function resolveSameHostUrl(href, base) {
  if (!href || href.startsWith('javascript:') || href.startsWith('mailto:')) return null;
  try {
    const parsed = new URL(href, base);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) return null;
    parsed.hash = '';
    return parsed.href;
  } catch {
    return null;
  }
}

function extractPaginationPageNumber(candidateHref, basePath, label) {
  try {
    const parsed = new URL(candidateHref);
    const candPath = parsed.pathname.replace(/\/+$/, '');
    const baseStem = basePath.replace(/\.html?$/i, '');

    if (candPath === basePath) {
      const param = parsed.searchParams.get('page') ?? parsed.searchParams.get('p') ?? parsed.searchParams.get('seite');
      if (param && /^\d+$/.test(param)) return Number.parseInt(param, 10);
    }

    if (candPath.startsWith(baseStem)) {
      const tail = candPath.slice(baseStem.length);
      const tailMatch = tail.match(/^[-_/]?(?:seite|page|pagina|p)[-_ /]?(\d+)(?:\.html?)?$/i)
        ?? tail.match(/^\/(\d+)(?:\.html?)?$/);
      if (tailMatch) return Number.parseInt(tailMatch[1], 10);
    }

    const baseDir = basePath.slice(0, basePath.lastIndexOf('/') + 1);
    if (baseDir.length > 1 && candPath.startsWith(baseDir)) {
      const labelMatch = label.match(/^(?:page|seite|página|pagina|page\s*)?\s*([2-5])$/i);
      if (labelMatch && /(?:seite|page|pagina|review|test|-\d|\/\d)/i.test(candPath)) {
        return Number.parseInt(labelMatch[1], 10);
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function detectNextPageUrls(rawText, baseUrl, isHtml, maxPages = 4) {
  if (!baseUrl) return [];
  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const basePath = base.pathname.replace(/\/+$/, '');
  const found = new Map();

  if (isHtml) {
    const anchorRe = /<a\b[^>]*\bhref=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    for (const match of rawText.matchAll(anchorRe)) {
      const href = (match[1] ?? '').trim();
      const label = decodeHtmlEntities((match[2] ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      const resolved = resolveSameHostUrl(href, base);
      if (!resolved || resolved === base.href) continue;
      const pageNum = extractPaginationPageNumber(resolved, basePath, label);
      if (pageNum !== null && pageNum >= 2 && pageNum <= maxPages && !found.has(pageNum)) {
        found.set(pageNum, resolved);
      }
    }
  } else {
    const mdLinkRe = /\[([^\]]{0,60})\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    for (const match of rawText.matchAll(mdLinkRe)) {
      const label = (match[1] ?? '').trim();
      const href = (match[2] ?? '').trim();
      const resolved = resolveSameHostUrl(href, base);
      if (!resolved || resolved === base.href) continue;
      const pageNum = extractPaginationPageNumber(resolved, basePath, label);
      if (pageNum !== null && pageNum >= 2 && pageNum <= maxPages && !found.has(pageNum)) {
        found.set(pageNum, resolved);
      }
    }
  }

  return [...found.entries()].sort((a, b) => a[0] - b[0]).map(([, url]) => url);
}

const NOISE_CONTAINER_RE = /\b(?:comments?|comment-list|disqus|related[-_]?(?:posts|articles|stories|news|content|products)|sidebar|widget|share[-_]?(?:bar|buttons|links)?|social[-_]?(?:bar|links|share)?|newsletter|cookie[-_]?(?:banner|notice|consent|modal)?|consent|gdpr|breadcrumb|author[-_]?(?:bio|box|card)|trending|most[-_]?viewed|popular[-_]?posts|recommended|advert|ad[-_]?slot|promo|subscribe|paywall[-_]?banner|footer|navbar|menu|navigation|pagination|pager)\b/i;

function findMatchingTagEnd(html, openStart, tagName) {
  const openEnd = html.indexOf('>', openStart);
  if (openEnd === -1) return -1;
  const re = new RegExp(`<(\\/?)${tagName}\\b[^>]*>`, 'gi');
  re.lastIndex = openEnd + 1;
  let depth = 1;
  let steps = 0;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    steps += 1;
    if (steps > 4000) return -1;
    if (m[1] === '/') {
      depth -= 1;
      if (depth === 0) return m.index + m[0].length;
    } else if (!m[0].endsWith('/>')) {
      depth += 1;
    }
  }
  return -1;
}

function stripNoisyBlocks(html) {
  const tagRe = /<(div|section|ul|ol)\b[^>]*(?:class|id)=["']([^"']+)["'][^>]*>/gi;
  const removals = [];
  for (const match of html.matchAll(tagRe)) {
    const attrVal = match[2] ?? '';
    if (!NOISE_CONTAINER_RE.test(attrVal)) continue;
    if (/\b(?:article|review|entry|post|story|main)[-_]?(?:body|content|text|wrapper)\b/i.test(attrVal)) continue;
    const tagName = (match[1] ?? 'div').toLowerCase();
    const start = match.index ?? 0;
    const end = findMatchingTagEnd(html, start, tagName);
    if (end !== -1) removals.push([start, end]);
  }
  if (removals.length === 0) return html;
  removals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const span of removals) {
    const prev = merged[merged.length - 1];
    if (prev && span[0] <= prev[1]) prev[1] = Math.max(prev[1], span[1]);
    else merged.push([...span]);
  }
  let out = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    out += `${html.slice(cursor, start)}\n`;
    cursor = end;
  }
  return out + html.slice(cursor);
}

function htmlFragmentToText(fragment) {
  let text = fragment
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level, inner) => {
      const hashes = '#'.repeat(Number.parseInt(level, 10));
      const title = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return title ? `\n\n${hashes} ${title}\n\n` : '\n';
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|blockquote|section|article|tr|dd|dt)>/gi, '\n\n')
    .replace(/<(?:li)\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' ');
  text = decodeHtmlEntities(text);
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pickBestMainHtmlBlock(html) {
  const candidates = [];
  const blockRe = /<(article|main)\b[^>]*>/gi;
  for (const match of html.matchAll(blockRe)) {
    const tag = (match[1] ?? 'article').toLowerCase();
    const start = match.index ?? 0;
    const end = findMatchingTagEnd(html, start, tag);
    if (end === -1) continue;
    const block = html.slice(start, end);
    const plain = htmlFragmentToText(block);
    if (plain.length < 700) continue;
    const pCount = (block.match(/<p\b/gi) ?? []).length;
    const linkCount = (block.match(/<a\b/gi) ?? []).length;
    candidates.push({ block, score: plain.length + pCount * 120 - linkCount * 40 });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].block;
}

const HARD_TRAILING_CUTOFF_RE = new RegExp(
  [
    '^#{0,6}\\s*(?:Comments(?:\\s+\\d+|\\s*\\(\\d+\\))?|\\d+\\s+Comments|Leave a (?:Reply|Comment)|Add a [Cc]omment|Join the conversation|Kommentare|Commenti|Comentarios|Commentaires)\\s*$',
    '^#{0,6}\\s*(?:About the Authors?|Your Privacy|Selling, Sharing, Personal Info.*|Functional Cookies|Performance Cookies|Social Media Cookies|What score would you give.*|Support the Guardian|Editorial Policy|Affiliate Disclosure)\\s*$',
    '^(?:Hai notato errori\\?|Aggiungici come fonte preferita|Questo contenuto potrebbe includere link affiliati)',
    '^\\*{0,2}Related Products\\*{0,2}$'
  ].join('|'),
  'i'
);

const SOFT_WIDGET_CUTOFF_RE = /^#{0,6}\s*(?:Related (?:Articles|Stories|Posts|News|Content|Reviews)|Latest (?:Reviews|News)|More (?:Reviews(?:\s+by\b.*)?|from\b.*)|Most [Vv]iewed\b.*|Recommended (?:for you|Articles|Stories)|You [Mm]ay [Aa]lso [Ll]ike|Also [Rr]ead|Popular [Nn]ow|Trending(?:\s+Now)?)\s*$/i;
const LEADING_NOISE_LINE_RE = /^(?:Menu|Search|Share|Guest|Login|Sign Up|Keywords|Home|News|Reviews|Features|Games|Guides|Videos|Forums|Support Us|Skip to (?:main )?content|Autoplay setting:.*|Add .+ on Google|Search .+|Share:|Facebook|Twitter|Bluesky|Threads|Reddit|WhatsApp|HOME\s*[›>]\s*REVIEWS.*|Test|Video|getestet auf)$/i;
const TIME_STAMP_LINE_RE = /^(?:Yesterday|Today|Mon|Tue|Wed|Thu|Fri|Sat|Sun|\d{1,2}(?:am|pm)|(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4})|\d{4}-\d{2}-\d{2})(?:,\s*[\d:apm\s]+)?$/i;

function isMenuOrLinkLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (LEADING_NOISE_LINE_RE.test(trimmed)) return true;
  if (TIME_STAMP_LINE_RE.test(trimmed)) return true;
  if (/^\*\s+\[[^\]]*\]\([^)]+\)/.test(trimmed)) return true;
  if (/^\[!\[[^\]]*\]\([^)]+\)\]\([^)]+\)$/.test(trimmed)) return true;
  if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) return true;
  if (/^\[[^\]]{0,90}\]\([^)]+\)(?:\s*\|\s*\[[^\]]{0,90}\]\([^)]+\))*$/.test(trimmed)) return true;
  if (/^\[[^\]]{0,60}\]\([^)]+\)\s*$/.test(trimmed)) return true;
  if (/^(?:Image \d+)$/i.test(trimmed)) return true;
  return false;
}

function findInlineWidgetResumeIndex(lines, startIdx) {
  const maxScan = Math.min(lines.length, startIdx + 25);
  for (let j = startIdx; j < maxScan; j += 1) {
    const raw = lines[j].trim();
    if (!raw) continue;
    if (/^(?:\*|-|#{1,6}\s|\[|!\[|By\b|Showbiz\b|Sport\b|News\b|\d+\s+(?:hours?|mins?|days?)\s+ago)/i.test(raw)) continue;
    const stripped = raw.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
    if (stripped.length >= 220 && /[.!?。！？]/.test(stripped)) return j;
  }
  return -1;
}

function stripTrailingBilingualDuplicate(text) {
  const paragraphs = text.split(/\n{2,}/);
  if (paragraphs.length < 8) return text;
  const isMostlyCjkOrHangul = (p) => {
    let cjk = 0;
    let latin = 0;
    for (let i = 0; i < p.length; i += 1) {
      const c = p.charCodeAt(i);
      if ((c >= 0xac00 && c <= 0xd7af) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3040 && c <= 0x30ff)) cjk += 1;
      else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) latin += 1;
    }
    return cjk >= 20 && cjk > latin * 2;
  };
  let latinPrefixChars = 0;
  let splitIdx = -1;
  for (let i = 0; i < paragraphs.length; i += 1) {
    const p = paragraphs[i];
    if (isMostlyCjkOrHangul(p)) {
      if (latinPrefixChars >= 3000) {
        splitIdx = i;
        break;
      }
      return text;
    }
    latinPrefixChars += p.length;
  }
  if (splitIdx === -1) return text;
  const tailParagraphs = paragraphs.slice(splitIdx);
  const cjkTailCount = tailParagraphs.filter(isMostlyCjkOrHangul).length;
  const tailChars = tailParagraphs.reduce((s, p) => s + p.length, 0);
  if (tailChars >= 2500 && cjkTailCount / tailParagraphs.length >= 0.7) {
    return paragraphs.slice(0, splitIdx).join('\n\n').trim();
  }
  return text;
}

const HOURS_RE = /\b(\d{1,4})(?:\s*[-–~to]+\s*(\d{1,4}))?\s*\+?\s*(?:hours?|hrs?|stunden|horas?|heures?|ore|godzin|uur|tuntia|saat|시간|時間|小时)\b/gi;
const CJK_HOURS_RE = /(\d{1,4})(?:\s*[-–~到至]+\s*(\d{1,4}))?\s*\+?\s*(?:个小时|小时|小時|時間|시간)/g;
const CONTENT_LENGTH_CONTEXT_RE = /\b(?:of\s+content|of\s+gameplay|hours?\s+long|content\s+(?:alone|worth)|promises|advertised|boasts|campaign\s+(?:is|lasts|spans|could\s+last|can\s+last)|(?:could|can)\s+last\s+(?:over|up\s+to|more\s+than)|developers?\s+(?:say|claim|promise)|worth\s+of|total\s+(?:content|playtime|length)|de\s+contenido|de\s+duración|di\s+contenuti|inhalten|de\s+contenu|内容量|总时长|流程长达)\b/i;
const REVIEWER_PLAYTIME_CONTEXT_RE = /\b(?:i['’]?ve|i\s+(?:played|spent|put|clocked|logged|have|reached|hit|really\s+enjoyed|finished)|my\s+(?:playtime|playthrough|time|save|run|review|\d+\s*(?:[-–]\s*\d+\s*)?hours?)|during\s+my\s+\d+|after\s+(?:playing(?:\s+it)?\s+for\s+)?(?:well\s+over|about|nearly|around|over|roughly|my)?\s*\d|in\s+(?:my|the\s+first|about|around)|over\s+my|for\s+this\s+review|at\s+(?:the\s+)?\d+\s*-?\s*hour|hours?\s+(?:in|into|later|of\s+play(?:ing)?|under\s+my\s+belt)|first\s+(?:few|\d+)|ho\s+giocato|ho\s+trascorso|nach\s+(?:etwa|rund|knapp)?\s*\d+|después\s+de|tras\s+\d+|après\s+\d+|玩了|游玩了|体验了|前\s*\d+)\b/i;
export const STAGE_CUE_RE = /\b(?:first\s+(?:few\s+|couple\s+of\s+|\d+\s*)?hours?|first\s+(?:major\s+)?boss|opening\s+(?:hours?|chapter|act|section|area)?|early\s+(?:on|game|hours?|runs?|chapters?)|mid[- ]?game|halfway|late[- ]?game|later\s+(?:portions?|sections?|chapters?|stages?|areas?|hours?)|end[- ]?game|after\s+(?:a\s+while|several|a\s+few|\d+)\s+(?:hours?|runs?|chapters?|acts?)|over\s+time|eventually|gradually|as\s+(?:the\s+game|you|it|players?)\s+progress(?:es)?|learning\s+curve|tutorial|prologue|onboarding|begins?\s+as|click(?:s|ed)\s+(?:after|around)|quickly\s+becomes?|soon\s+becomes?|starts?\s+(?:off|out)\s+(?:strong|slow|rough|well)|becomes?\s+(?:repetitive|tedious|stale|addictive|better|worse)|fatigue|burnout|credits|final\s+(?:boss|act|chapter|hours?|stage|stretch|level|sequences?)|ending|finale|act\s+[1-5]|chapter\s+\d+|anfang|später|stunden|kapitel|prolog|inizio|prime\s+ore|capitolo\s+\d+|prologo|a\s+metà|seconda\s+metà|sequenze\s+finali|parte\s+conclusiva|verso\s+la\s+fine|dopo\s+(?:alcune|\d+)\s+ore|después\s+de\s+(?:unas|\d+)\s+horas|capítulo\s+\d+|prólogo|al\s+principio|más\s+adelante|début|premières\s+heures|chapitre\s+\d+|au\s+fil|ensuite|fin\s+du\s+jeu)\b|초반부|초반|중반부|중반|후반부|후반|엔딩|결말|序盤|中盤|終盤|エンディング|クリア|开局|序章|前期|初期|中段|中期|中盘|后期|终盘|结局|通关|上手|越玩越|第\s*\d+\s*章/gi;
const RAW_PAGINATION_HINT_RE = /(?:^|\n)(?:1\n2\n|Seite\s+2\b|Page\s+2\s+of\b|Next\s+Page\b|Weiter\s+zu\s+Seite\s+2|Página\s+2\b)/i;

function scoreParagraphProgressionSignal(paragraph) {
  let score = 0;
  const hourMatches = paragraph.match(HOURS_RE);
  if (hourMatches) score += hourMatches.length * 4;
  const cjkMatches = paragraph.match(CJK_HOURS_RE);
  if (cjkMatches) score += cjkMatches.length * 4;
  const stageMatches = paragraph.match(STAGE_CUE_RE);
  if (stageMatches) score += Math.min(stageMatches.length, 5) * 2;
  if (/^#{1,4}\s+(?:verdict|conclusion|the\s+good|the\s+bad|pros|cons|fazit|conclusioni|conclusión|总结)/i.test(paragraph)) {
    score += 10;
  }
  return score;
}

function smartTruncateReview(text, maxChars) {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length <= 3) {
    const half = Math.floor((maxChars - 40) / 2);
    return `${text.slice(0, half).trim()}\n\n[... middle omitted for length ...]\n\n${text.slice(-half).trim()}`;
  }

  const headBudget = Math.floor(maxChars * 0.35);
  const tailBudget = Math.floor(maxChars * 0.35);
  const midBudget = maxChars - headBudget - tailBudget - 80;

  const headIndices = new Set();
  let used = 0;
  for (let i = 0; i < paragraphs.length; i += 1) {
    const p = paragraphs[i];
    if (used + p.length > headBudget && headIndices.size > 0) break;
    headIndices.add(i);
    used += p.length + 2;
  }

  const tailIndices = new Set();
  used = 0;
  for (let i = paragraphs.length - 1; i >= 0; i -= 1) {
    if (headIndices.has(i)) break;
    const p = paragraphs[i];
    if (used + p.length > tailBudget && tailIndices.size > 0) break;
    tailIndices.add(i);
    used += p.length + 2;
  }

  const midCandidates = [];
  for (let i = 0; i < paragraphs.length; i += 1) {
    if (headIndices.has(i) || tailIndices.has(i)) continue;
    const score = scoreParagraphProgressionSignal(paragraphs[i]);
    if (score > 0) midCandidates.push({ idx: i, score });
  }
  midCandidates.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const selected = new Set([...headIndices, ...tailIndices]);
  let midUsed = 0;
  for (const cand of midCandidates) {
    const p = paragraphs[cand.idx];
    if (midUsed + p.length > midBudget) continue;
    selected.add(cand.idx);
    midUsed += p.length + 2;
  }

  const ordered = [...selected].sort((a, b) => a - b);
  const chunks = [];
  let prevIdx = -1;
  for (const idx of ordered) {
    if (prevIdx !== -1 && idx > prevIdx + 1) {
      chunks.push('[... omitted middle paragraphs without progression/playtime cues ...]');
    }
    chunks.push(paragraphs[idx]);
    prevIdx = idx;
  }
  return chunks.join('\n\n').slice(0, maxChars).trim();
}

export function cleanReviewText(rawInput, maxChars = DEFAULT_MAX_CLEAN_CHARS) {
  let text = rawInput.replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ');
  text = text.replace(
    /^(?:Title:[^\n]*\n+)?(?:URL Source:[^\n]*\n+)?(?:Final URL:[^\n]*\n+)?(?:Published Time:[^\n]*\n+)?(?:Markdown Content:\s*\n+)?/i,
    ''
  );
  text = text.replace(/^```(?:json|json-ld)\s*\n[\s\S]*?^```\s*$/gim, (block) =>
    /"@(?:context|type)"\s*:/.test(block) ? '' : block
  );

  const rawLines = text.split('\n');
  let startIdx = 0;
  for (let i = 0; i < Math.min(rawLines.length, 450); i += 1) {
    const line = rawLines[i].trim();
    if (!/^#{1,2}\s+/.test(line)) continue;
    if (/^#{1,2}\s*(?:Support the|Menu|Navigation|Sign in|Subscribe|Latest|Most viewed|Related)/i.test(line)) continue;
    const beforeNonEmpty = rawLines.slice(0, i).map((l) => l.trim()).filter(Boolean);
    if (beforeNonEmpty.length >= 12) {
      const noiseCount = beforeNonEmpty.filter((l) => isMenuOrLinkLine(l) || l.length < 45).length;
      if (noiseCount / beforeNonEmpty.length >= 0.65) {
        startIdx = i;
        break;
      }
    }
  }

  let lines = rawLines.slice(startIdx);
  let leadingTrim = 0;
  while (leadingTrim < Math.min(lines.length, 40)) {
    const line = lines[leadingTrim].trim();
    if (!line || isMenuOrLinkLine(line)) {
      leadingTrim += 1;
      continue;
    }
    break;
  }
  lines = lines.slice(leadingTrim);

  const kept = [];
  let bodyChars = 0;
  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i];
    line = line.replace(/\[!\[[^\]]*\]\([^)]+\)\]\([^)]+\)/g, '');
    line = line.replace(/!\[[^\]]*\]\([^)]+\)/g, '');
    line = line.replace(/\[\s*\]\([^)]+\)/g, '');
    line = line.replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)\s]+(?:\s+"[^"]*")?\)/g, '$1');
    line = line.replace(/[ \t]+/g, ' ').trim();

    if (!line) {
      if (kept.length > 0 && kept[kept.length - 1] !== '') kept.push('');
      continue;
    }
    if (/^(?:Read article|Read more|Share:|Advertisement|Sponsored|Continue reading)$/i.test(line)) continue;
    if (/^[\*\-•|]+$/.test(line)) continue;
    if (bodyChars >= 1200 && HARD_TRAILING_CUTOFF_RE.test(line)) break;

    if (bodyChars >= 1200 && SOFT_WIDGET_CUTOFF_RE.test(line)) {
      const resumeOffset = findInlineWidgetResumeIndex(lines, i + 1);
      if (resumeOffset !== -1) {
        i = resumeOffset - 1;
        continue;
      }
      break;
    }

    if (bodyChars >= 1200 && /^(?:facebook|twitter|whatsapp|pinterest|reddit|kommentare)$/i.test(line)) {
      const rest = lines.slice(i, i + 6).map((l) => l.trim()).filter(Boolean);
      if (rest.every((l) => l.length < 40)) break;
    }

    kept.push(line);
    bodyChars += line.length;
  }

  while (kept.length > 0) {
    const last = kept[kept.length - 1];
    if (!last || TIME_STAMP_LINE_RE.test(last) || /^(?:Share:?|Comments?)$/i.test(last)) kept.pop();
    else break;
  }

  let result = stripTrailingBilingualDuplicate(kept.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  let truncated = false;
  if (result.length > maxChars) {
    result = smartTruncateReview(result, maxChars);
    truncated = true;
  }
  return { text: result, truncated };
}

export function extractCleanTextFromHtml(html, maxChars = DEFAULT_MAX_CLEAN_CHARS) {
  let cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|template|dialog|form|nav|header|footer|aside|select|textarea|button)\b[^>]*>[\s\S]*?<\/\1>/gi, '\n');
  cleaned = stripNoisyBlocks(cleaned);
  const candidate = pickBestMainHtmlBlock(cleaned);
  const text = htmlFragmentToText(candidate ?? cleaned);
  const fullText = htmlFragmentToText(cleaned);
  const rawText = text.length >= 800 ? text : fullText;
  return cleanReviewText(rawText, maxChars);
}

export function detectBlockedPage(text) {
  const sample = text.slice(0, 3500);
  if (text.length < 2200 && /\b(?:just a moment|attention required|verify you are human|checking your browser|enable javascript and cookies|cf-browser-verification|captcha|access denied|403 forbidden)\b/i.test(sample)) {
    return 'anti_bot_challenge';
  }
  if (text.length < 2800 && /\b(?:we value your privacy|manage consent|accept all cookies|cookie settings|datenschutzeinstellungen|zustimmen und weiter|tout accepter|accepter et continuer|accetta tutti i cookie|aceptar todas las cookies)\b/i.test(sample)) {
    return 'consent_wall';
  }
  if (text.trim().length < 300) return 'too_short';
  return null;
}

export function analyzeReviewText(rawText, cleanText, truncated = false) {
  const mentions = [];
  const seenExcerpts = new Set();
  const collect = (re) => {
    for (const match of cleanText.matchAll(re)) {
      const idx = match.index ?? 0;
      const n1 = Number.parseInt(match[1] ?? '', 10);
      const n2 = match[2] ? Number.parseInt(match[2], 10) : null;
      const hours = n2 && Number.isFinite(n2) ? Math.max(n1, n2) : n1;
      if (!Number.isFinite(hours) || hours <= 0 || hours > 2000) continue;
      const start = Math.max(0, idx - 85);
      const end = Math.min(cleanText.length, idx + match[0].length + 85);
      const excerpt = cleanText.slice(start, end).replace(/\s+/g, ' ').trim();
      const key = `${hours}:${excerpt.slice(0, 40)}`;
      if (seenExcerpts.has(key)) continue;
      seenExcerpts.add(key);

      const isContent = CONTENT_LENGTH_CONTEXT_RE.test(excerpt);
      const isReviewer = REVIEWER_PLAYTIME_CONTEXT_RE.test(excerpt);
      const kind = isContent && !isReviewer
        ? 'content'
        : isReviewer && !isContent
          ? 'reviewer'
          : (isContent && hours >= 150 ? 'content' : (isReviewer ? 'reviewer' : 'ambiguous'));
      mentions.push({ hours, kind, excerpt });
    }
  };
  collect(HOURS_RE);
  collect(CJK_HOURS_RE);

  const reviewerHours = mentions.filter((m) => m.kind === 'reviewer').map((m) => m.hours);
  const contentHours = mentions.filter((m) => m.kind === 'content').map((m) => m.hours);
  return {
    raw_chars: rawText.length,
    clean_chars: cleanText.length,
    estimated_tokens: estimateTokens(cleanText),
    playtime_mentions: mentions.slice(0, 12),
    max_reviewer_hours: reviewerHours.length > 0 ? Math.max(...reviewerHours) : null,
    max_content_hours: contentHours.length > 0 ? Math.max(...contentHours) : null,
    stage_cue_count: (cleanText.match(STAGE_CUE_RE) ?? []).length,
    pagination_suspected: RAW_PAGINATION_HINT_RE.test(rawText.slice(-2000)),
    truncated
  };
}

/* -------------------------------------------------------------------------- */
/*  Calibration Pack & Batch Packing                                          */
/* -------------------------------------------------------------------------- */

function formatOutletSection(entry, cleanText, signals, options = {}) {
  const includeScore = options.includeScore ?? true;
  const xmlWrap = options.xmlWrap ?? false;
  const lines = [];

  if (xmlWrap) {
    const langAttr = entry.language ? ` lang="${entry.language.replace(/"/g, '')}"` : '';
    lines.push(`<review id="${entry.id}" name="${entry.name.replace(/"/g, '')}"${langAttr}>`);
  } else {
    const metaParts = [
      `id=${entry.id}`,
      `name=${entry.name}`,
      ...(includeScore ? [`overallScore=${entry.score ?? 'null'}`, entry.rating ? `rating=${entry.rating}` : null] : []),
      entry.language ? `lang=${entry.language}` : null
    ].filter(Boolean);
    lines.push(`## [${entry.row}] ${entry.name} (${metaParts.join(' | ')})`);
  }

  if (signals?.playtime_mentions?.length) {
    const hints = signals.playtime_mentions.slice(0, 5).map((m) => `${m.hours}h(${m.kind})`).join(', ');
    lines.push(`> Playtime cues (verify in context): ${hints}`);
  }
  if (signals?.pagination_suspected) {
    lines.push('> Note: pagination marker detected; verify whether page 2+ is included.');
  }
  lines.push('', cleanText.trim());
  if (xmlWrap) lines.push('</review>');
  return lines.join('\n');
}

function buildCompactRuleCard(config, lang = 'zh') {
  const isEn = lang === 'en';
  const lines = isEn
    ? [
        `# Stage Score Extraction Rules (${config.game_title})`,
        `Journey Type: ${config.journey_type} | Scheme: ${config.scheme}`,
        '',
        '## Shared Milestones (progress: integer 0–100, strictly ascending, unique)',
        ...config.milestones.map((m) => `- ${m.progress}: ${m.label}`)
      ]
    : [
        `# 阶段评分抽取规则（${config.game_title}）`,
        `旅程类型：${config.journey_type} | 坐标方案：${config.scheme}`,
        '',
        '## 共享里程碑坐标（progress: 0–100 整数，严格升序，无重复）',
        ...config.milestones.map((m) => `- ${m.progress}: ${m.label}`)
      ];

  if (config.scheme === 'log-hours') {
    const cap = config.log_hours_max ?? 100;
    const scale = (h) => Math.max(1, Math.round((h / 100) * cap));
    if (isEn) {
      lines.push(
        '',
        `## Log-Hours Rules (cap ${cap}h+ -> 100)`,
        `- Reference: 1–${scale(5)}h->5–10; ${scale(10)}–${scale(20)}h->30–35; ${scale(25)}–${scale(35)}h->50–55; ${scale(40)}–${scale(60)}h->65–70; ${scale(70)}–${scale(85)}h->80–85; ${cap}h+->95–100.`,
        '- Never map advertised total content length (e.g. "200h of content") to 100; use only the reviewer\'s own playtime.',
        '- Never stretch shorter playtime reviews to 100: a 40–50h review stops at 65–70.',
        '- If no exact hours are given but clear early-vs-later arc exists, stay within 10–50 and state exact hours were not disclosed.'
      );
    } else {
      lines.push(
        '',
        `## 对数时长落点规则（上限 ${cap}h+ → 100）`,
        `- 参考刻度：1–${scale(5)}h→5–10；${scale(10)}–${scale(20)}h→30–35；${scale(25)}–${scale(35)}h→50–55；${scale(40)}–${scale(60)}h→65–70；${scale(70)}–${scale(85)}h→80–85；${cap}h+→95–100；中间时长插值取整。`,
        '- 严禁把“游戏总内容量”（如“超 200 小时内容”）当作作者实测时长标到 100；只按作者本人游玩时长落点。',
        '- 严禁拉伸低时长评测：总游玩 40–50h 必须停在 65–70，不得拉到 100。',
        '- 未披露精确时长但有明确先后对比：保守落在 10–50 之间，并在 note 末尾注明“原文未给精确小时数”，切勿标到 100。'
      );
    }
  }

  if (isEn) {
    lines.push(
      '',
      '## Score Scale (integer -10..10, craft/experience quality, NOT plot mood)',
      '- 8..10 Rave/peak | 4..7 Clear praise/solid | 1..3 Mild positive | 0 Mixed/neutral',
      '- -1..-3 Mild dip/drag | -4..-7 Clear slump/drop | -8..-10 Severe breakdown',
      '- Composite experience: if a stage has both a local flaw and strong core gameplay praise, score the composite experience and explain both in `note`.',
      '- No overall-score anchoring: score each segment strictly by what the review says about that segment.',
      '',
      '## Anti-Distortion & Verbatim Evidence Rules',
      '- Strict review isolation: each `<review id="...">...</review>` is isolated; never bleed quotes across outlets.',
      '- No topic-to-timeline fabrication: never map global pillars (story/combat/graphics/verdict) onto milestones; 0–2 points is normal.',
      ...(config.scheme !== 'log-hours'
        ? ['- Distinguish global verdict vs. ending review: generic wrap-ups are NOT 100; explicit ending/final boss/credits commentary belongs at 95–100.']
        : []),
      '- Mandatory `evidence`: copy a verbatim 15–140 char quote from that review containing an explicit time, hour, chapter, prologue/ending, or progression cue. No anchored quote -> drop the point; no anchored stages -> `points: []` + concise `gap`.',
      '- Keep pre-turning-point friction strictly before the turning point coordinate; capture explicit takeoff & sustained carry-throughs without inventing unsupported points.',
      '- Write `note` (<= 120 chars ideal, <= 300 max) and `gap` concisely in English; keep `evidence` verbatim in the review\'s original language.'
    );
  } else {
    lines.push(
      '',
      '## 评分标尺（score: -10..10 整数，打“这一段做得好不好”，不是剧情开心与否）',
      '- 8..10 高度盛赞/体验高光 | 4..7 明确好评/扎实 | 1..3 轻度肯定 | 0 中立/功过相抵',
      '- -1..-3 轻度不满/略显重复或困惑 | -4..-7 明显差评/体验断崖 | -8..-10 严重崩坏/劝退',
      '- 【综合阶段体验原则】同一阶段若同时提到局部槽点与核心玩法高赞，按该阶段综合体验打分并在 note 写明优缺点，绝不单摘槽点打负分。',
      '- 【严禁总分锚定偏差】单段打分只看该段原文褒贬，纯负面段落必须打负分。',
      '',
      '## 核心防失真与原文举证约束',
      '- 【严禁跨篇串稿】每篇评测由 `<review id="...">...</review>` 隔离，绝不可串用同批其他媒体原话。',
      '- 【严禁分主题凑曲线】绝不可把“剧情→10、战斗→30、探索→55、Bug→80、文末总评→100”硬拆成阶段曲线；多数评测只有 0–2 个真实阶段点。',
      ...(config.scheme !== 'log-hours'
        ? ['- 【区分全局总评与真实结局】禁止把全局总评标到 100；但明确评价结局/最终 Boss/滚字幕时，标准单程作应落在 95–100（终局前最终关卡 85–90）。']
        : []),
      '- 【强举证门槛】每条 point 必须提供 `evidence`：原样复制 1 句（15–140 字）含明确时间/小时/章节/序章/结局/转折词的原话。找不到则丢弃该点；全篇都没有则输出 `points: []` 并写一句中文 `gap`。',
      '- 严区分转折前后（不撞号）；捕捉明确“起飞转折”与“之后全程保持”的承接点，无原文依据绝不臆造。',
      '- 所有 `note`（建议 ≤120 字，硬上限 300 字）和 `gap` 写简洁中文，数字用阿拉伯数字；`evidence` 保留原文语言（合并校验后会自动剥离）。'
    );
  }

  if (Array.isArray(config.extra_rules) && config.extra_rules.length > 0) {
    lines.push('', isEn ? '## Game-Specific Notes' : '## 本作补充约定', ...config.extra_rules.map((r) => `- ${r}`));
  }

  const exProgress = config.scheme === 'log-hours' ? 10 : 0;
  lines.push(
    '',
    isEn ? '## Strict JSON Output (no extra prose)' : '## 输出 JSON 结构（严格 JSON，不要输出额外文本）',
    '```json',
    `{"outlets":[{"id":"outlet-id","points":[{"progress":${exProgress},"score":-2,"note":"${isEn ? 'Concise rationale' : '简洁中文依据'}","evidence":"verbatim quote with time/chapter/stage anchor"}],"gap":""},{"id":"global-only-outlet","points":[],"gap":"${isEn ? 'Reviews global pillars without stage progression.' : '评测仅评价战斗、美术与音乐等整体维度，未按流程阶段展开。'}"}]}`,
    '```'
  );
  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/*  CLI Argument Parsing & Command Dispatch                                   */
/* -------------------------------------------------------------------------- */

function parseFlags(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function readOptionalJson(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

async function cmdParse(positional, flags) {
  const inputPath = positional[0];
  if (!inputPath) throw new Error('Usage: parse <input.csv|reviews.json> --out-dir <dir> [--top-only] [--sort top-first|csv] [--from N] [--limit N]');
  const outDir = resolve(flags['out-dir'] || '.');
  const rawText = await readFile(resolve(inputPath), 'utf8');
  let entries = loadReviewEntriesFromText(rawText, inputPath);

  if (flags['top-only']) {
    entries = entries.filter((e) => e.top);
  }
  if (flags.sort === 'top-first') {
    entries = [...entries].sort((a, b) => Number(b.top) - Number(a.top) || a.row - b.row);
  }
  const from = flags.from ? Math.max(1, Number.parseInt(flags.from, 10)) : 1;
  const limit = flags.limit ? Math.max(1, Number.parseInt(flags.limit, 10)) : entries.length;
  entries = entries.slice(from - 1, from - 1 + limit).map((e, idx) => ({ ...e, row: idx + 1 }));

  await mkdir(resolve(outDir, 'raw'), { recursive: true });
  await mkdir(resolve(outDir, 'clean'), { recursive: true });
  await mkdir(resolve(outDir, 'out'), { recursive: true });
  const reviewsPath = resolve(outDir, 'reviews.json');
  await writeFile(reviewsPath, `${JSON.stringify(entries, null, 2)}\n`, 'utf8');

  const scored = entries.filter((e) => typeof e.score === 'number');
  const meanScore = scored.length > 0
    ? Math.round((scored.reduce((s, e) => s + e.score, 0) / scored.length) * 10) / 10
    : null;
  console.log(JSON.stringify({
    ok: true,
    reviews_path: reviewsPath,
    total_outlets: entries.length,
    top_critics: entries.filter((e) => e.top).length,
    scored_count: scored.length,
    mean_overall_score: meanScore
  }, null, 2));
}

async function cmdClean(positional, flags) {
  const rawPath = positional[0];
  if (!rawPath || !flags.out) {
    throw new Error('Usage: clean <raw-file> --out <clean-file> [--format auto|html|md] [--max-chars 18000] [--url <url>] [--meta <fetch-meta.json> --id <id>]');
  }
  const rawText = await readFile(resolve(rawPath), 'utf8');
  const maxChars = flags['max-chars'] ? Number.parseInt(flags['max-chars'], 10) : DEFAULT_MAX_CLEAN_CHARS;
  const format = flags.format || 'auto';
  const looksHtml = format === 'html'
    || (format === 'auto' && /^\s*(?:<!doctype\s+html|<html\b|<head\b|<body\b|<article\b|<div\b)/i.test(rawText));

  const cleaned = looksHtml
    ? extractCleanTextFromHtml(rawText, maxChars)
    : cleanReviewText(rawText, maxChars);

  const blockedReason = detectBlockedPage(cleaned.text);
  const nextPages = detectNextPageUrls(rawText, flags.url || '', looksHtml);
  const signals = analyzeReviewText(rawText, cleaned.text, cleaned.truncated);

  const outPath = resolve(flags.out);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${cleaned.text}\n`, 'utf8');

  const record = blockedReason
    ? { status: 'failed', error: blockedReason, pages_fetched: 1, next_page_urls: nextPages, signals }
    : { status: 'ok', pages_fetched: 1, next_page_urls: nextPages, signals };

  if (flags.meta) {
    const id = flags.id || basename(outPath, '.txt');
    const metaPath = resolve(flags.meta);
    const meta = await readOptionalJson(metaPath, {});
    meta[id] = record;
    await mkdir(dirname(metaPath), { recursive: true });
    await writeFile(metaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  }

  console.log(JSON.stringify({ ok: !blockedReason, out_path: outPath, ...record }, null, 2));
}

async function discoverCleanMeta(workDir, entries) {
  const metaPath = resolve(workDir, 'fetch-meta.json');
  const meta = await readOptionalJson(metaPath, {});
  const cleanDir = resolve(workDir, 'clean');
  const files = new Set(await readdir(cleanDir).catch(() => []));
  for (const entry of entries) {
    if (meta[entry.id]) continue;
    if (files.has(`${entry.id}.txt`)) {
      const text = await readFile(resolve(cleanDir, `${entry.id}.txt`), 'utf8');
      meta[entry.id] = { status: 'ok', pages_fetched: 1, signals: analyzeReviewText(text, text, false) };
    }
  }
  return meta;
}

async function cmdCalibration(positional, flags) {
  const workDir = resolve(positional[0] || '.');
  const entries = JSON.parse(await readFile(resolve(workDir, 'reviews.json'), 'utf8'));
  const fetchMeta = await discoverCleanMeta(workDir, entries);
  const maxChars = flags['max-chars'] ? Number.parseInt(flags['max-chars'], 10) : 4_500;
  const okCount = Object.values(fetchMeta).filter((r) => r.status === 'ok').length;
  const count = flags.count ? Number.parseInt(flags.count, 10) : (okCount <= 20 ? 3 : 4);

  const candidates = entries
    .map((entry) => {
      const rec = fetchMeta[entry.id];
      if (!rec || rec.status !== 'ok' || !rec.signals) return null;
      const sig = rec.signals;
      let score = 0;
      if (entry.top) score += 30;
      if (entry.language && /^english$/i.test(entry.language)) score += 15;
      if (sig.clean_chars >= 6000 && sig.clean_chars <= 18000) score += 20;
      else if (sig.clean_chars >= 3500) score += 10;
      score += Math.min(sig.stage_cue_count, 10) * 3;
      score += Math.min(sig.playtime_mentions.length, 6) * 5;
      if (sig.max_reviewer_hours !== null) score += 12;
      return { entry, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.entry.row - b.entry.row)
    .slice(0, Math.max(1, Math.min(count, 6)))
    .map((c) => c.entry);

  const sections = [
    `# Calibration Pack (${candidates.length} representative reviews, max ${maxChars} chars each)`,
    'Purpose: read once to confirm how critics narrate progression, lock journey_type (T1–T7), scheme, and 3–5 shared milestones into config.json.',
    ''
  ];

  for (const entry of candidates) {
    const cleanText = await readFile(resolve(workDir, 'clean', `${entry.id}.txt`), 'utf8');
    const digest = cleanText.length <= maxChars ? cleanText.trim() : smartTruncateReview(cleanText.trim(), maxChars);
    sections.push(formatOutletSection(entry, digest, fetchMeta[entry.id]?.signals));
  }

  const content = sections.join('\n\n---\n\n');
  const packPath = resolve(workDir, 'calibration-pack.md');
  await writeFile(packPath, `${content}\n`, 'utf8');
  console.log(JSON.stringify({
    ok: true,
    calibration_pack: packPath,
    outlet_ids: candidates.map((e) => e.id),
    estimated_tokens: estimateTokens(content)
  }, null, 2));
}

async function cmdPack(positional, flags) {
  const workDir = resolve(positional[0] || '.');
  const entries = JSON.parse(await readFile(resolve(workDir, 'reviews.json'), 'utf8'));
  const config = JSON.parse(await readFile(resolve(workDir, 'config.json'), 'utf8'));
  const fetchMeta = await discoverCleanMeta(workDir, entries);

  const batchSize = Math.max(1, Math.min(Number.parseInt(flags['batch-size'] || String(DEFAULT_BATCH_SIZE), 10), 10));
  const maxBatchChars = Math.max(8_000, Number.parseInt(flags['max-chars'] || String(DEFAULT_MAX_BATCH_CHARS), 10));
  const lang = flags.lang === 'en' ? 'en' : 'zh';

  const cleanDir = resolve(workDir, 'clean');
  const batchesDir = resolve(workDir, 'batches');
  const outDir = resolve(workDir, 'out');
  await mkdir(batchesDir, { recursive: true });
  await mkdir(outDir, { recursive: true });

  const rulesText = buildCompactRuleCard(config, lang);
  const rulesPath = resolve(workDir, 'rules-compact.md');
  await writeFile(rulesPath, `${rulesText}\n`, 'utf8');
  const rulesTokens = estimateTokens(rulesText);

  const readyItems = [];
  for (const entry of entries) {
    const rec = fetchMeta[entry.id];
    if (!rec || rec.status !== 'ok') continue;
    const cleanText = await readFile(resolve(cleanDir, `${entry.id}.txt`), 'utf8');
    readyItems.push({ entry, cleanText, signals: rec.signals });
  }

  const groups = [];
  let current = [];
  let currentChars = 0;
  for (const item of readyItems) {
    if (current.length > 0 && (current.length >= batchSize || currentChars + item.cleanText.length > maxBatchChars)) {
      groups.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(item);
    currentChars += item.cleanText.length;
  }
  if (current.length > 0) groups.push(current);

  const batches = [];
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i];
    const batchNum = i + 1;
    const batchId = `batch-${String(batchNum).padStart(2, '0')}`;
    const packPath = resolve(batchesDir, `${batchId}.md`);
    const outPath = resolve(outDir, `${batchId}.json`);

    const reviewsBody = group
      .map((item) => formatOutletSection(item.entry, item.cleanText, item.signals, { includeScore: false, xmlWrap: true }))
      .join('\n\n');

    const promptHeader = lang === 'en'
      ? `Extract stage scores for all ${group.length} reviews below and return strict JSON containing every id (${group.map((g) => g.entry.id).join(', ')}).`
      : `请按规则抽取以下 ${group.length} 篇评测的阶段评分，严格返回 JSON（包含全部 ${group.length} 个 id：${group.map((g) => g.entry.id).join(', ')}）。`;

    const selfContained = [
      rulesText,
      '',
      '---',
      '',
      promptHeader,
      '',
      reviewsBody
    ].join('\n');

    await writeFile(packPath, `${selfContained}\n`, 'utf8');
    const cleanChars = group.reduce((s, item) => s + item.cleanText.length, 0);
    batches.push({
      batch_id: batchId,
      batch_index: batchNum,
      pack_path: packPath,
      out_path: outPath,
      outlet_ids: group.map((g) => g.entry.id),
      clean_chars: cleanChars,
      estimated_tokens: rulesTokens + estimateTokens(reviewsBody)
    });
  }

  const configWarnings = [];
  if (config.scheme !== 'log-hours' && Array.isArray(config.milestones) && config.milestones.length > 0) {
    const minProgress = Math.min(...config.milestones.map((m) => m.progress));
    if (minProgress > 0) {
      configWarnings.push(`Opening milestone starts at ${minProgress} instead of 0 for non-log-hours scheme "${config.scheme}". Anchor the opening milestone at 0.`);
    }
  }

  const manifest = {
    created_at: new Date().toISOString(),
    rules_path: rulesPath,
    rules_estimated_tokens: rulesTokens,
    batch_count: batches.length,
    outlet_count: readyItems.length,
    batches,
    ...(configWarnings.length > 0 ? { config_warnings: configWarnings } : {})
  };
  await writeFile(resolve(batchesDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify(manifest, null, 2));
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { positional, flags } = parseFlags(rest);
  if (cmd === 'parse') await cmdParse(positional, flags);
  else if (cmd === 'clean') await cmdClean(positional, flags);
  else if (cmd === 'calibration') await cmdCalibration(positional, flags);
  else if (cmd === 'pack') await cmdPack(positional, flags);
  else {
    console.error('Usage: node parse_reviews.mjs <parse|clean|calibration|pack> ...');
    process.exit(1);
  }
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isDirect) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
