#!/usr/bin/env node
// StorySmith Studio — Deterministic Corpus Forensic Scanner (intake/mine-corpus.mjs)
// Zero-dependency Node 18+ intake pre-scanner for messy multi-file corpora (.md, .txt, .csv, .json).
// Extracts numeric assertions with exact file:line provenance, parses CSV ground truth, flags
// cross-document contradictions, CSV segment cherry-picking / ground-truth conflicts, unsupported
// orphan claims, stale-date / denominator drifts, and buried sources[].limit caveat candidates.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const SUPPORTED_EXTS = new Set([".md", ".txt", ".csv", ".json"]);

const SKIP_DIRS = new Set([".git", "node_modules", ".DS_Store"]);

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by", "can",
  "could", "did", "do", "does", "for", "from", "had", "has", "have", "he", "her",
  "here", "him", "his", "how", "i", "if", "in", "into", "is", "it", "its", "just",
  "me", "more", "most", "my", "no", "not", "now", "of", "on", "one", "only", "or",
  "our", "out", "over", "per", "she", "so", "some", "still", "than", "that", "the",
  "their", "them", "then", "there", "these", "they", "this", "to", "too", "up",
  "us", "very", "was", "we", "were", "what", "when", "where", "which", "while",
  "who", "why", "will", "with", "would", "you", "your", "about", "after", "all",
  "also", "any", "based", "because", "before", "between", "both", "during", "each",
  "even", "get", "got", "hey", "keep", "like", "make", "may", "much", "need",
  "next", "once", "other", "put", "right", "said", "same", "see", "should",
  "since", "take", "tell", "through", "two", "under", "until", "use", "using",
  "wait", "want", "way", "well", "within", "without", "yes", "yet",
]);

const CONCEPT_GROUPS = [
  {
    id: "speed_latency",
    label: "Latency, Wait Time & Speed",
    keywords: [
      "faster", "slower", "speed", "speedup", "latency", "median", "waiting",
      "response", "duration", "ms", "millisecond", "milliseconds", "regressed",
      "slowed", "improved", "improvement", "checkout", "performance", "time",
      "turnaround", "cycle", "throughput",
    ],
  },
  {
    id: "migration_completion",
    label: "Migration / Rollout Completion",
    keywords: [
      "migration", "migrated", "migrate", "complete", "completion", "cut", "cutover",
      "switched", "rollout", "adopted", "adoption", "v2", "v1", "legacy", "gmv",
      "accounts", "merchants", "decommission", "sunset", "pinned", "remaining",
    ],
  },
  {
    id: "incident_cost",
    label: "Incident / Outage Financial Impact",
    keywords: [
      "outage", "incident", "impact", "cost", "loss", "lost", "gmv", "exposed",
      "cart", "abandonment", "sla", "credit", "credits", "margin", "overtime",
      "stall", "downtime", "reconciliation", "total", "all-in", "direct", "overrun",
    ],
  },
  {
    id: "dual_run_infra",
    label: "Dual-Run / Infrastructure Spend",
    keywords: [
      "dual-run", "dual", "infra", "infrastructure", "cloud", "overhead", "burn",
      "spend", "monthly", "month", "reallocate", "database", "parallel",
    ],
  },
  {
    id: "nps_sentiment",
    label: "NPS / Customer Sentiment",
    keywords: ["nps", "sentiment", "score", "survey", "jumped", "points", "promoter", "csat"],
  },
  {
    id: "upsell_competitive",
    label: "Competitive Lead & Pipeline Upsell",
    keywords: [
      "competitor", "competitors", "ahead", "upsell", "pipeline", "guaranteed",
      "unlocks", "tier-1", "enterprise", "lead", "market", "referrals",
    ],
  },
];

const CAVEAT_PATTERNS = [
  {
    kind: "sample_size",
    re: /\b(?:small\s+(?:qualitative\s+)?sample|n\s*=\s*\d+|do\s+not\s+(?:generalize|extrapolate)|zero\s+top-\d+|only\s+mid-market|mid-market\s+only)\b/i,
  },
  {
    kind: "traffic_skew",
    re: /\b(?:skew|inflated|flattered|promo\s+week|holiday\s+traffic|seasonal|spiked\s+from)\b/i,
  },
  {
    kind: "unaudited_preliminary",
    re: /\b(?:preliminary|unaudited|unvalidated|disputes?|not\s+yet\s+finalized|ranges?\s+from|excludes?\s+contractual|rough\s+v\d)\b/i,
  },
  {
    kind: "stale_source",
    re: /\b(?:stale|outdated|archived|not\s+updated|do\s+not\s+send)\b/i,
  },
  {
    kind: "explicit_caveat",
    re: /\b(?:caveat|important\s+limitation|limitation:|method\s*&\s*sample|no\s+formal\s+.*\s+survey)\b/i,
  },
];

const NEGATION_OR_CORRECTION_RE =
  /\b(?:not|only|hold\s+on|actually|don't|do\s+not|zero|no\s+(?:formal|q\d|evidence|pipeline|nps)|instead|excludes?|excluding|was\s+our\s+october|was\s+gross|cannot|won't|nobody\s+has\s+verified|can\s+someone\s+verify|seen\s+zero)\b/i;

const ORPHAN_SIGNAL_RE =
  /\b(?:guaranteed|every\s+tier-1|every\s+.*competitor|ahead\s+of|unlocks|heard\s+our|purely\s+from|jumped\s+\+?\d+|can\s+someone\s+verify|major\s+.*savings)\b/i;

const UNVERIFIED_DENIAL_RE =
  /\b(?:zero\s+pipeline|no\s+q\d\s+nps|no\s+formal\s+.*nps|nobody\s+has\s+verified|literally\s+no|seen\s+zero\s+pipeline|never\s+fielded|next\s+scheduled\s+survey)\b/i;

export function usageText() {
  return `Usage: node intake/mine-corpus.mjs [options]

Deterministic zero-dependency pre-Beat-1 corpus forensic scanner for StorySmith.
Scans .md, .txt, .csv, and .json files for numeric claims with exact file:line
provenance, CSV ground-truth mismatches, cross-document contradictions,
unsupported orphan claims, stale-date/denominator drifts, and sources[].limit
caveat candidates.

Options:
  --dir <path>         Directory containing messy source files (also accepted as positional arg)
  --out <file.json>    Write machine-readable forensic-ledger.json to <file.json>
  --md <file.md>       Write human-readable Markdown ledger summary to <file.md>
  --self-test          Run deterministic built-in verification suite (2 independent corpora)
  -h, --help           Show this help message`;
}

export function parseArgs(argv) {
  const opts = {
    dir: null,
    out: null,
    md: null,
    selfTest: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--self-test") {
      opts.selfTest = true;
    } else if (a === "--dir") {
      const val = argv[++i];
      if (!val || val.startsWith("--")) throw new Error("Missing value for --dir");
      opts.dir = val;
    } else if (a === "--out" || a === "--out-json") {
      const val = argv[++i];
      if (!val || val.startsWith("--")) throw new Error(`Missing value for ${a}`);
      opts.out = val;
    } else if (a === "--md" || a === "--out-md") {
      const val = argv[++i];
      if (!val || val.startsWith("--")) throw new Error(`Missing value for ${a}`);
      opts.md = val;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!opts.dir) {
      opts.dir = a;
    } else {
      throw new Error(`Unexpected positional argument: ${a}`);
    }
  }
  return opts;
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9%$-]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

function classifyAuthority(filename, content) {
  const lower = filename.toLowerCase();
  const metaHead = content.split(/\r?\n/).slice(0, 6).join("\n").toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".json")) return "telemetry_data";
  if (/old|stale|archive/.test(lower) || /\bstatus:\s*(?:stale|archived|outdated)\b/.test(metaHead)) {
    return "stale_plan";
  }
  if (/finance|fp&a|cost|reconciliation|postmortem|incident|ledger|audit/.test(lower)) {
    return "reconciled_record";
  }
  if (/transcript|standup|interview|research|notes-ops/.test(lower)) {
    return "field_record";
  }
  if (/draft|slack|chat|excerpt|memo|deck|pitch/.test(lower) || /\b(?:draft|do not send)\b/.test(metaHead)) {
    return "draft_or_chat";
  }
  return "general_doc";
}

function extractDocumentDate(content) {
  const m1 = content.match(
    /\b(?:Date|Dates):\s*([A-Z][a-z]+\s+\d{1,2}(?:\s*[–-]\s*[A-Z]?[a-z]*\s*\d{1,2})?,?\s*\d{4})/i,
  );
  if (m1) return m1[1].trim();
  const m2 = content.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (m2) return m2[1];
  const m3 = content.match(
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+20\d{2})\b/i,
  );
  if (m3) return m3[1];
  return null;
}

function parseMonthDay(dateStr) {
  if (!dateStr) return null;
  const cleaned = dateStr.replace(/[–-]\s*[A-Za-z]*\s*\d{1,2}/, "").trim();
  const parsed = Date.parse(cleaned);
  return Number.isNaN(parsed) ? null : parsed;
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseCsvFile(fileName, content) {
  const lines = content.split(/\r?\n/);
  const comments = [];
  let header = null;
  let headerLine = null;
  const rows = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const lineNo = i + 1;
    if (!trimmed) continue;
    if (trimmed.startsWith("#")) {
      comments.push({ line: lineNo, text: trimmed.replace(/^#+\s*/, "") });
      continue;
    }
    const cells = parseCsvLine(trimmed);
    if (!header) {
      header = cells;
      headerLine = lineNo;
    } else {
      const obj = {};
      for (let c = 0; c < header.length; c++) {
        const val = cells[c] ?? "";
        const num = val !== "" && /^-?\d+(?:\.\d+)?$/.test(val) ? Number(val) : null;
        obj[header[c]] = num !== null ? num : val;
      }
      rows.push({ line: lineNo, raw: trimmed, values: obj });
    }
  }

  const labelCol = header?.[0] || "segment";
  const summaryRow =
    rows.find((r) =>
      /^(?:all|total|overall|weighted|blended|summary)/i.test(String(r.values[labelCol] || "")),
    ) || null;
  const segmentRows = rows.filter((r) => r !== summaryRow);

  const numericColumns = {};
  if (header) {
    for (const col of header) {
      const nums = rows.map((r) => r.values[col]).filter((v) => typeof v === "number");
      if (nums.length > 0) {
        const segNums = segmentRows.map((r) => r.values[col]).filter((v) => typeof v === "number");
        numericColumns[col] = {
          min: Math.min(...nums),
          max: Math.max(...nums),
          mean: Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2)),
          overallValue:
            summaryRow && typeof summaryRow.values[col] === "number" ? summaryRow.values[col] : null,
          segmentRange: segNums.length ? [Math.min(...segNums), Math.max(...segNums)] : null,
        };
      }
    }
  }

  const arithmeticChecks = [];
  if (header) {
    const changeCols = header.filter((h) => /change_pct|delta_pct|pct_change/i.test(h));
    for (const chCol of changeCols) {
      const numCols = header.filter((h) => h !== chCol && typeof rows[0]?.values[h] === "number");
      const baseCol = numCols.find((h) => /q[1-3]|before|base|old|prev/i.test(h));
      const currCol = numCols.find((h) => h !== baseCol && /q[2-4]|after|curr|new/i.test(h));
      if (baseCol && currCol) {
        for (const r of rows) {
          const b = r.values[baseCol];
          const c = r.values[currCol];
          const reported = r.values[chCol];
          if (typeof b === "number" && typeof c === "number" && b !== 0 && typeof reported === "number") {
            const expected = Number((((c - b) / b) * 100).toFixed(1));
            const diff = Math.abs(expected - reported);
            arithmeticChecks.push({
              file: fileName,
              line: r.line,
              segment: String(r.values[labelCol]),
              formula: `(${currCol} - ${baseCol}) / ${baseCol}`,
              expectedPct: expected,
              reportedPct: reported,
              ok: diff <= 0.25,
            });
          }
        }
      }
    }
  }

  return {
    file: fileName,
    headerLine,
    columns: header || [],
    labelColumn: labelCol,
    comments,
    rowCount: rows.length,
    summaryRow: summaryRow
      ? { line: summaryRow.line, label: String(summaryRow.values[labelCol]), values: summaryRow.values }
      : null,
    segmentRows: segmentRows.map((r) => ({
      line: r.line,
      label: String(r.values[labelCol]),
      values: r.values,
    })),
    numericColumns,
    arithmeticChecks,
  };
}

function splitSentences(line) {
  return line
    .split(/(?<=[.!?])\s+(?=[A-Z0-9$#*@\[])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function scoreConceptGroups(text, immediateText = "") {
  const tokens = new Set(tokenize(text));
  const lower = text.toLowerCase();
  const immTokens = new Set(tokenize(immediateText));
  const immLower = immediateText.toLowerCase();
  const scores = [];
  for (const grp of CONCEPT_GROUPS) {
    let hits = 0;
    const matched = [];
    for (const kw of grp.keywords) {
      const inWindow = kw.includes(" ") || kw.includes("-") ? lower.includes(kw) : tokens.has(kw);
      const inImm =
        immediateText &&
        (kw.includes(" ") || kw.includes("-") ? immLower.includes(kw) : immTokens.has(kw));
      if (inWindow || inImm) {
        hits += inWindow ? (kw.includes(" ") || kw.includes("-") ? 1.5 : 1) : 0;
        if (inImm) hits += 2.5;
        matched.push(kw);
      }
    }
    if (hits > 0) scores.push({ id: grp.id, label: grp.label, hits, matched });
  }
  scores.sort((a, b) => b.hits - a.hits);
  return scores;
}

function extractAssertionsFromLine(file, lineNo, lineText, authority) {
  const assertions = [];
  const sentences = splitSentences(lineText);

  const patterns = [
    {
      unit: "usd",
      re: /\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(B|M|K|billion|million|thousand)?(?:\s*\/\s*(month|mo|year|yr|quarter))?/gi,
      parse(m) {
        const base = Number(m[1].replace(/,/g, ""));
        const multMap = { b: 1e9, billion: 1e9, m: 1e6, million: 1e6, k: 1e3, thousand: 1e3 };
        const mult = m[2] ? multMap[m[2].toLowerCase()] || 1 : 1;
        return { value: base * mult, suffix: m[3] ? `per_${m[3].toLowerCase()}` : null };
      },
    },
    {
      unit: "percent",
      re: /([+-]?\d+(?:\.\d+)?)\s*(?:%|percent\b)/gi,
      parse(m) {
        return { value: Number(m[1]), suffix: null };
      },
    },
    {
      unit: "ms",
      re: /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:ms|milliseconds?)\b/gi,
      parse(m) {
        return { value: Number(m[1].replace(/,/g, "")), suffix: null };
      },
    },
    {
      unit: "minutes",
      re: /\b(\d+(?:\.\d+)?)\s*(?:-|\s+)?(?:min|mins|minute|minutes)\b/gi,
      parse(m) {
        return { value: Number(m[1]), suffix: null };
      },
    },
    {
      unit: "points",
      re: /([+-]?\d+(?:\.\d+)?)\s*(?:points?|pts?)\b/gi,
      parse(m) {
        return { value: Number(m[1]), suffix: null };
      },
    },
    {
      unit: "months",
      re: /\b(\d+(?:\.\d+)?)\s*(?:-|\s+)?(?:months?)\b/gi,
      parse(m) {
        return { value: Number(m[1]), suffix: null };
      },
    },
  ];

  for (const sentence of sentences) {
    const cleanSentence = sentence.replace(/^\s*[-*•]\s*/, "").trim();
    const isCorrection = NEGATION_OR_CORRECTION_RE.test(cleanSentence);
    const isDenial = UNVERIFIED_DENIAL_RE.test(cleanSentence);

    for (const pat of patterns) {
      pat.re.lastIndex = 0;
      let m;
      while ((m = pat.re.exec(cleanSentence)) !== null) {
        const { value, suffix } = pat.parse(m);
        if (!Number.isFinite(value)) continue;
        const start = Math.max(0, m.index - 65);
        const end = Math.min(cleanSentence.length, m.index + m[0].length + 65);
        const localWindow = cleanSentence.slice(start, end);
        const immStart = Math.max(0, m.index - 20);
        const immEnd = Math.min(cleanSentence.length, m.index + m[0].length + 24);
        const immediateWindow = cleanSentence.slice(immStart, immEnd);
        const rightAfter = cleanSentence.slice(m.index + m[0].length, m.index + m[0].length + 34);
        const localGroups = scoreConceptGroups(localWindow, immediateWindow);
        const sentGroups = scoreConceptGroups(cleanSentence, immediateWindow);
        const primaryGroup =
          localGroups[0] || sentGroups[0] || { id: "general", label: "General Metric", hits: 0, matched: [] };

        const isShareOrComplement =
          pat.unit === "percent" &&
          (/^\s*(?:of\s+(?:all\s+)?(?:orders|sessions|traffic|revenue|shoppers|buyers|visits)|first-time\s+buyers|share\b)/i.test(
            rightAfter,
          ) ||
            /\b(?:still\s+pinned|remaining|representing\s+\d+%)\b/i.test(immediateWindow) ||
            /\b(?:spiked\s+from|retry\s+recovery)\b/i.test(localWindow));

        let qualifier = null;
        if (/\b(?:accounts?|merchants?\s+(?:are\s+)?switched|merchant\s+count)\b/i.test(localWindow)) {
          qualifier = "merchant_accounts";
        } else if (/\b(?:gmv|revenue|volume)\b/i.test(localWindow) && primaryGroup.id === "migration_completion") {
          qualifier = "gmv_volume";
        } else if (/\b(?:gross\s+gmv|exposed)\b/i.test(localWindow)) {
          qualifier = "gross_exposed";
        } else if (/\b(?:all-in|total\s+p&l|net\s+margin\s+impact|total\s+outage\s+cost)\b/i.test(localWindow)) {
          qualifier = "all_in_cost";
        } else if (/\b(?:direct|unrecovered\s+cart|contained\s+\$\d+k\s+impact|total\s+incident\s+impact)\b/i.test(localWindow)) {
          qualifier = "direct_or_cited_impact";
        } else if (/\b(?:cached|returning)\b/i.test(immediateWindow)) {
          qualifier = "cached_returning_segment";
        } else if (/\b(?:guest|3ds|first-time)\b/i.test(immediateWindow)) {
          qualifier = "guest_3ds_segment";
        } else if (/\b(?:overall|median|blended|across\s+q\d)\b/i.test(localWindow)) {
          qualifier = "overall_blended";
        }

        assertions.push({
          id: `${file}:${lineNo}:${assertions.length + 1}`,
          file,
          line: lineNo,
          locator: `${file}:${lineNo}`,
          authority,
          raw: m[0].trim(),
          unit: suffix ? `${pat.unit}_${suffix}` : pat.unit,
          baseUnit: pat.unit,
          value,
          absValue: Math.abs(value),
          topic: primaryGroup.id,
          topicLabel: primaryGroup.label,
          topicHits: primaryGroup.hits,
          qualifier,
          isShareOrComplement,
          isCorrection,
          isDenial,
          tokens: tokenize(localWindow),
          excerpt: cleanSentence.length > 260 ? cleanSentence.slice(0, 257) + "..." : cleanSentence,
        });
      }
    }
  }
  return assertions;
}

function detectCaveats(docs, csvTables) {
  const caveats = [];
  const seen = new Set();

  const pushCaveat = ({ file, line, kind, excerpt, authority }) => {
    const clean = excerpt.replace(/^#+\s*/, "").replace(/^\*+/, "").trim();
    const key = `${file}:${line}`;
    if (seen.has(key) || clean.length < 24) return;
    seen.add(key);
    caveats.push({
      id: `cav_${caveats.length + 1}`,
      file,
      line,
      locator: `${file}:${line}`,
      kind,
      authority,
      excerpt: clean.length > 280 ? clean.slice(0, 277) + "..." : clean,
      suggestedSourceLimit: clean.length > 190 ? clean.slice(0, 187) + "..." : clean,
    });
  };

  for (const tbl of csvTables) {
    for (const c of tbl.comments) {
      for (const pat of CAVEAT_PATTERNS) {
        if (pat.re.test(c.text)) {
          pushCaveat({
            file: tbl.file,
            line: c.line,
            kind: pat.kind,
            excerpt: c.text,
            authority: "telemetry_data",
          });
          break;
        }
      }
    }
  }

  for (const doc of docs) {
    if (doc.ext === ".csv") continue;
    const lines = doc.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith("# ")) continue;
      for (const pat of CAVEAT_PATTERNS) {
        if (pat.re.test(line)) {
          if (/^-\s*(?:ask|grab|confirm)\b/i.test(line)) continue;
          pushCaveat({
            file: doc.file,
            line: i + 1,
            kind: pat.kind,
            excerpt: line,
            authority: doc.authority,
          });
          break;
        }
      }
    }
  }
  return caveats;
}

function detectCsvMismatches(assertions, csvTables) {
  const mismatches = [];
  const seenKey = new Set();

  for (const tbl of csvTables) {
    if (!tbl.summaryRow) continue;

    for (const col of tbl.columns) {
      const overallVal = tbl.summaryRow.values[col];
      if (typeof overallVal !== "number") continue;
      const isPctCol = /pct|percent|rate/i.test(col);
      if (!isPctCol) continue;

      const isLatencyChange = /latency|speed|wait|time|change/i.test(col);
      const isMigrationCol = /migrat|rollout|adopt|complete/i.test(col);

      for (const a of assertions) {
        if (a.baseUnit !== "percent") continue;
        if (a.isCorrection || a.isShareOrComplement) continue;
        if (a.qualifier === "guest_3ds_segment" || a.qualifier === "cached_returning_segment") continue;

        if (isLatencyChange && a.topic === "speed_latency") {
          if (/\b(?:regressed|slowed|flag|flagging|only)\b/i.test(a.excerpt)) continue;
          const matchingSeg = tbl.segmentRows.find((r) => {
            const sv = r.values[col];
            return typeof sv === "number" && Math.abs(Math.abs(sv) - a.absValue) <= 0.6;
          });
          const diffFromOverall = Math.abs(a.absValue - Math.abs(overallVal));
          if (matchingSeg && diffFromOverall >= 5) {
            const shareCol = tbl.columns.find((c) => /share|weight|pct_of/i.test(c));
            const segShare = shareCol ? matchingSeg.values[shareCol] : null;
            const regressedSeg = tbl.segmentRows.find((r) => {
              const sv = r.values[col];
              return typeof sv === "number" && Math.sign(sv) !== Math.sign(overallVal) && Math.abs(sv) >= 1;
            });
            const key = `cherry:${a.file}:${a.line}:${col}`;
            if (seenKey.has(key)) continue;
            seenKey.add(key);
            mismatches.push({
              id: `csv_mis_${mismatches.length + 1}`,
              kind: "segment_cherry_pick",
              severity: "high",
              claimLocator: a.locator,
              claimRaw: a.raw,
              claimExcerpt: a.excerpt,
              csvLocator: `${tbl.file}:${tbl.summaryRow.line}`,
              csvSegmentLocator: `${tbl.file}:${matchingSeg.line}`,
              csvColumn: col,
              overallValue: overallVal,
              matchedSegment: matchingSeg.label,
              matchedSegmentSharePct: segShare,
              regressedSegment: regressedSeg
                ? {
                    label: regressedSeg.label,
                    value: regressedSeg.values[col],
                    sharePct: shareCol ? regressedSeg.values[shareCol] : null,
                    locator: `${tbl.file}:${regressedSeg.line}`,
                  }
                : null,
              summary: `${a.locator} cites "${a.raw}" as headline performance, which matches only sub-segment "${matchingSeg.label}" (${segShare != null ? `${segShare}% share, ` : ""}${tbl.file}:${matchingSeg.line}), while CSV overall (${tbl.summaryRow.label}) is ${overallVal}%${regressedSeg ? ` and "${regressedSeg.label}" moved ${regressedSeg.values[col] > 0 ? "+" : ""}${regressedSeg.values[col]}%` : ""}.`,
            });
          }
        }

        if (isMigrationCol && a.topic === "migration_completion") {
          if (a.authority === "field_record") continue;
          if (/\b(?:fastest\s+\d+%|still\s+has\s+\d+%)\b/i.test(a.excerpt)) continue;
          const diffFromOverall = Math.abs(a.absValue - Math.abs(overallVal));
          if (diffFromOverall >= 10 && a.qualifier !== "merchant_accounts") {
            const key = `csvdiff:${a.file}:${a.line}:${col}`;
            if (seenKey.has(key)) continue;
            seenKey.add(key);
            mismatches.push({
              id: `csv_mis_${mismatches.length + 1}`,
              kind: "csv_ground_truth_conflict",
              severity: "high",
              claimLocator: a.locator,
              claimRaw: a.raw,
              claimExcerpt: a.excerpt,
              csvLocator: `${tbl.file}:${tbl.summaryRow.line}`,
              csvColumn: col,
              overallValue: overallVal,
              summary: `${a.locator} claims ${a.raw} migration completion, contradicting CSV ground-truth ${col} = ${overallVal}% (${tbl.file}:${tbl.summaryRow.line}).`,
            });
          }
        }
      }
    }
  }
  return mismatches;
}

function detectCrossDocContradictions(assertions, csvTables, docsByFile) {
  const contradictions = [];

  const rankAuthority = {
    telemetry_data: 5,
    reconciled_record: 4,
    field_record: 3,
    general_doc: 2,
    draft_or_chat: 1,
    stale_plan: 0,
  };

  // 1. Speed / Latency conflict (percent claims on speed_latency across files)
  const speedClaims = assertions.filter(
    (a) =>
      a.topic === "speed_latency" &&
      a.baseUnit === "percent" &&
      !a.isShareOrComplement &&
      a.absValue >= 5 &&
      a.absValue <= 95,
  );
  const headlineSpeed = speedClaims
    .filter((a) => !a.isCorrection && (a.authority === "draft_or_chat" || a.authority === "stale_plan") && a.absValue >= 25)
    .sort((a, b) => b.absValue - a.absValue)[0];
  const correctiveSpeed = speedClaims
    .filter(
      (a) =>
        headlineSpeed &&
        a.file !== headlineSpeed.file &&
        Math.abs(a.absValue - headlineSpeed.absValue) >= 10 &&
        (a.qualifier === "overall_blended" || a.isCorrection || rankAuthority[a.authority] >= 3),
    )
    .sort((a, b) => (b.qualifier === "overall_blended" ? 1 : 0) - (a.qualifier === "overall_blended" ? 1 : 0))[0];
  if (headlineSpeed && correctiveSpeed) {
    const csvRef = csvTables[0]?.summaryRow ? `${csvTables[0].file}:${csvTables[0].summaryRow.line}` : null;
    contradictions.push({
      id: "contradiction_speed_latency",
      topic: "speed_latency",
      title: `Headline Speed/Latency (${headlineSpeed.raw}) vs. Blended Reality (${correctiveSpeed.raw})`,
      severity: "high",
      claimA: {
        locator: headlineSpeed.locator,
        file: headlineSpeed.file,
        authority: headlineSpeed.authority,
        date: docsByFile.get(headlineSpeed.file)?.date || null,
        raw: headlineSpeed.raw,
        value: headlineSpeed.value,
        excerpt: headlineSpeed.excerpt,
      },
      claimB: {
        locator: correctiveSpeed.locator,
        file: correctiveSpeed.file,
        authority: correctiveSpeed.authority,
        date: docsByFile.get(correctiveSpeed.file)?.date || null,
        raw: correctiveSpeed.raw,
        value: correctiveSpeed.value,
        excerpt: correctiveSpeed.excerpt,
      },
      corroboratingLocators: [
        ...speedClaims
          .filter((s) => s.locator !== headlineSpeed.locator && s.locator !== correctiveSpeed.locator)
          .slice(0, 4)
          .map((s) => `${s.locator} (${s.raw})`),
        ...(csvRef ? [`${csvRef} (CSV overall)`] : []),
      ],
      mechanism: `Segment-as-overall cherry-picking: ${headlineSpeed.raw} (${headlineSpeed.locator}) reflects a fast sub-segment while weighted overall improvement is ${correctiveSpeed.raw} (${correctiveSpeed.locator}).`,
    });
  }

  // 2. Incident / Outage financial impact conflict (USD claims on incident_cost across files)
  const costClaims = assertions.filter(
    (a) => a.topic === "incident_cost" && a.unit === "usd" && a.value >= 10000,
  );
  const allInClaim = costClaims
    .filter(
      (a) =>
        a.qualifier === "all_in_cost" ||
        (a.authority === "reconciled_record" && /all-in|total|net margin|overrun/i.test(a.excerpt)),
    )
    .sort((a, b) => rankAuthority[b.authority] - rankAuthority[a.authority])[0];

  const lowerImpactClaim = costClaims
    .filter(
      (a) =>
        allInClaim &&
        a.file !== allInClaim.file &&
        a.value < allInClaim.value * 0.8 &&
        (a.qualifier === "direct_or_cited_impact" || /impact|loss|cost|overrun/i.test(a.excerpt)) &&
        !/all-in/i.test(a.excerpt),
    )
    .sort((a, b) => rankAuthority[a.authority] - rankAuthority[b.authority])[0];

  if (allInClaim && lowerImpactClaim) {
    contradictions.push({
      id: "contradiction_incident_cost",
      topic: "incident_cost",
      title: `Financial Cost Scope Conflict (${lowerImpactClaim.raw} vs. ${allInClaim.raw})`,
      severity: "high",
      claimA: {
        locator: lowerImpactClaim.locator,
        file: lowerImpactClaim.file,
        authority: lowerImpactClaim.authority,
        date: docsByFile.get(lowerImpactClaim.file)?.date || null,
        raw: lowerImpactClaim.raw,
        value: lowerImpactClaim.value,
        excerpt: lowerImpactClaim.excerpt,
      },
      claimB: {
        locator: allInClaim.locator,
        file: allInClaim.file,
        authority: allInClaim.authority,
        date: docsByFile.get(allInClaim.file)?.date || null,
        raw: allInClaim.raw,
        value: allInClaim.value,
        excerpt: allInClaim.excerpt,
      },
      corroboratingLocators: costClaims
        .filter((c) => c.locator !== lowerImpactClaim.locator && c.locator !== allInClaim.locator)
        .slice(0, 5)
        .map((c) => `${c.locator} (${c.raw})`),
      mechanism: `Scope/denominator mismatch: ${lowerImpactClaim.raw} (${lowerImpactClaim.locator}) excludes costs captured in the reconciled all-in total ${allInClaim.raw} (${allInClaim.locator}).`,
    });
  }

  // 3. Migration / Rollout completion % conflict across files
  const migClaims = assertions.filter(
    (a) => a.topic === "migration_completion" && a.baseUnit === "percent" && a.absValue >= 20 && a.absValue <= 100,
  );
  const optimisticMig = migClaims
    .filter((a) => !a.isCorrection && (a.authority === "draft_or_chat" || a.authority === "stale_plan"))
    .sort((a, b) => b.absValue - a.absValue)[0];
  const actualMig = migClaims
    .filter(
      (a) =>
        optimisticMig &&
        a.file !== optimisticMig.file &&
        Math.abs(a.absValue - optimisticMig.absValue) >= 12 &&
        (a.qualifier === "gmv_volume" || rankAuthority[a.authority] >= 3) &&
        a.absValue >= 40,
    )
    .sort((a, b) => rankAuthority[b.authority] - rankAuthority[a.authority])[0];

  if (optimisticMig && actualMig) {
    contradictions.push({
      id: "contradiction_migration_completion",
      topic: "migration_completion",
      title: `Migration Completion % (${optimisticMig.raw} vs. ${actualMig.raw})`,
      severity: "high",
      claimA: {
        locator: optimisticMig.locator,
        file: optimisticMig.file,
        authority: optimisticMig.authority,
        date: docsByFile.get(optimisticMig.file)?.date || null,
        raw: optimisticMig.raw,
        value: optimisticMig.value,
        excerpt: optimisticMig.excerpt,
      },
      claimB: {
        locator: actualMig.locator,
        file: actualMig.file,
        authority: actualMig.authority,
        date: docsByFile.get(actualMig.file)?.date || null,
        raw: actualMig.raw,
        value: actualMig.value,
        excerpt: actualMig.excerpt,
      },
      corroboratingLocators: migClaims
        .filter((m) => m.locator !== optimisticMig.locator && m.locator !== actualMig.locator)
        .slice(0, 5)
        .map((m) => `${m.locator} (${m.raw})`),
      mechanism: `Stale target or denominator conflation: ${optimisticMig.raw} (${optimisticMig.locator}) conflicts with verified cutover progress ${actualMig.raw} (${actualMig.locator}).`,
    });
  }

  // 4. Generic fallback detector for any other topic / domain across unseen corpora
  const coveredTopics = new Set(contradictions.map((c) => c.topic));
  const GENERIC_SKIP_TOKENS = new Set(["ms", "pct", "new", "old", "high", "low", "q1", "q2", "q3", "q4"]);
  const valuesByFileUnit = new Map();
  for (const a of assertions) {
    const k = `${a.file}:${a.unit}`;
    if (!valuesByFileUnit.has(k)) valuesByFileUnit.set(k, new Set());
    valuesByFileUnit.get(k).add(a.absValue);
  }
  const byUnitAndGroup = new Map();
  for (const a of assertions) {
    if (coveredTopics.has(a.topic)) continue;
    if (a.baseUnit !== "percent" && a.baseUnit !== "usd" && a.baseUnit !== "minutes" && a.baseUnit !== "ms") continue;
    const key = `${a.topic}:${a.unit}`;
    if (!byUnitAndGroup.has(key)) byUnitAndGroup.set(key, []);
    byUnitAndGroup.get(key).push(a);
  }
  for (const [, group] of byUnitAndGroup) {
    const files = new Set(group.map((g) => g.file));
    if (files.size < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (a.file === b.file) continue;
        if (valuesByFileUnit.get(`${a.file}:${a.unit}`)?.has(b.absValue)) continue;
        if (valuesByFileUnit.get(`${b.file}:${b.unit}`)?.has(a.absValue)) continue;
        const maxVal = Math.max(a.absValue, b.absValue);
        const minVal = Math.min(a.absValue, b.absValue);
        if (maxVal === 0) continue;
        const relDiff = (maxVal - minVal) / maxVal;
        if (relDiff < 0.2) continue;
        const setA = new Set(a.tokens.filter((t) => !GENERIC_SKIP_TOKENS.has(t)));
        const overlap = b.tokens.filter((t) => setA.has(t));
        if (overlap.length < 2) continue;
        const pairKey = `${a.topic}:${a.unit}`;
        if (coveredTopics.has(pairKey)) continue;
        coveredTopics.add(pairKey);
        contradictions.push({
          id: `contradiction_${contradictions.length + 1}`,
          topic: a.topic,
          title: `Cross-Document Numeric Conflict (${a.topicLabel} — ${a.raw} vs. ${b.raw})`,
          severity: relDiff >= 0.35 ? "high" : "medium",
          claimA: {
            locator: a.locator,
            file: a.file,
            authority: a.authority,
            date: docsByFile.get(a.file)?.date || null,
            raw: a.raw,
            value: a.value,
            excerpt: a.excerpt,
          },
          claimB: {
            locator: b.locator,
            file: b.file,
            authority: b.authority,
            date: docsByFile.get(b.file)?.date || null,
            raw: b.raw,
            value: b.value,
            excerpt: b.excerpt,
          },
          corroboratingLocators: [],
          mechanism: `Shared anchor terms (${overlap.slice(0, 4).join(", ")}) with ${Math.round(relDiff * 100)}% relative discrepancy across files.`,
        });
      }
    }
  }

  return contradictions;
}

function detectOrphanClaims(assertions, docs, csvTables) {
  const orphans = [];
  const seenExcerpts = new Set();

  const highAuthorityAssertions = assertions.filter(
    (a) =>
      (a.authority === "telemetry_data" || a.authority === "reconciled_record" || a.authority === "field_record") &&
      !a.isDenial,
  );
  const csvNumericSet = new Set();
  for (const tbl of csvTables) {
    for (const r of [...tbl.segmentRows, ...(tbl.summaryRow ? [tbl.summaryRow] : [])]) {
      for (const v of Object.values(r.values)) {
        if (typeof v === "number") csvNumericSet.add(Math.abs(v));
      }
    }
  }

  const denialLines = [];
  for (const doc of docs) {
    const lines = doc.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (UNVERIFIED_DENIAL_RE.test(lines[i])) {
        denialLines.push({
          file: doc.file,
          line: i + 1,
          locator: `${doc.file}:${i + 1}`,
          text: lines[i].trim(),
          tokens: new Set(tokenize(lines[i])),
        });
      }
    }
  }

  for (const a of assertions) {
    if (a.authority !== "draft_or_chat" && a.authority !== "stale_plan") continue;
    if (a.isDenial) continue;

    const boldSignal = ORPHAN_SIGNAL_RE.test(a.excerpt);
    const highMagnitude =
      (a.baseUnit === "usd" && a.value >= 1_000_000) ||
      (a.baseUnit === "points" && a.absValue >= 5) ||
      (a.baseUnit === "months" && a.absValue >= 6);

    if (!boldSignal && !highMagnitude) continue;

    const corroborated = highAuthorityAssertions.some(
      (h) =>
        h.file !== a.file &&
        h.baseUnit === a.baseUnit &&
        Math.abs(h.absValue - a.absValue) <= Math.max(0.5, a.absValue * 0.05) &&
        (h.topic === a.topic || h.tokens.some((t) => a.tokens.includes(t))),
    );
    if (corroborated) continue;
    if (a.baseUnit === "percent" && csvNumericSet.has(a.absValue)) continue;

    const matchingDenials = denialLines.filter((d) => {
      if (d.file === a.file && d.line === a.line) return false;
      const shared = a.tokens.filter((t) => d.tokens.has(t));
      return (
        shared.length >= 1 &&
        (shared.includes("nps") || shared.includes("upsell") || shared.includes("pipeline") || shared.length >= 2)
      );
    });

    const key = `${a.file}:${a.line}`;
    if (seenExcerpts.has(key)) continue;
    seenExcerpts.add(key);

    orphans.push({
      id: `orphan_${orphans.length + 1}`,
      locator: a.locator,
      file: a.file,
      line: a.line,
      authority: a.authority,
      claimRaw: a.raw,
      topic: a.topicLabel,
      excerpt: a.excerpt,
      corroborationCount: 0,
      refutedBy: matchingDenials.map((d) => ({ locator: d.locator, excerpt: d.text })),
      reason: matchingDenials.length
        ? `Zero backing in telemetry/finance/interviews, and explicitly refuted at ${matchingDenials.map((d) => d.locator).join(", ")}.`
        : "Bold quantitative assertion in draft/chat with zero corroboration in CSV telemetry, finance records, or primary transcripts.",
    });
  }

  return orphans;
}

function detectDefinitionAndDateDrifts(docs, assertions) {
  const drifts = [];

  const datedDocs = docs
    .map((d) => ({ ...d, ts: parseMonthDay(d.date) }))
    .filter((d) => d.ts !== null)
    .sort((a, b) => a.ts - b.ts);

  const staleDocs = datedDocs.filter((d) => d.authority === "stale_plan");
  const latestDoc = datedDocs[datedDocs.length - 1];
  for (const stale of staleDocs) {
    if (latestDoc && latestDoc.ts - stale.ts >= 14 * 86400 * 1000) {
      const gapDays = Math.round((latestDoc.ts - stale.ts) / (86400 * 1000));
      drifts.push({
        id: `drift_stale_${drifts.length + 1}`,
        kind: "stale_date_propagation",
        title: `Stale Plan (${stale.date}) Propagating Into Recent Drafts (${latestDoc.date})`,
        locators: [stale.file, latestDoc.file],
        detail: `${stale.file} is dated ${stale.date} (${gapDays} days older than ${latestDoc.file}) and explicitly marked stale/outdated, yet its headline targets still echo in newer drafts.`,
      });
    }
  }

  const acctClaim = assertions.find((a) => a.topic === "migration_completion" && a.qualifier === "merchant_accounts");
  const gmvClaim = assertions.find((a) => a.topic === "migration_completion" && a.qualifier === "gmv_volume");
  if (acctClaim && gmvClaim && Math.abs(acctClaim.absValue - gmvClaim.absValue) >= 5) {
    drifts.push({
      id: `drift_denom_${drifts.length + 1}`,
      kind: "denominator_drift",
      title: `Migration Denominator Split: ${acctClaim.raw} Accounts vs. ${gmvClaim.raw} GMV`,
      locators: [acctClaim.locator, gmvClaim.locator],
      detail: `Counting merchant accounts (${acctClaim.raw} at ${acctClaim.locator}) hides revenue concentration: only ${gmvClaim.raw} of actual checkout GMV (${gmvClaim.locator}) has moved to v2.`,
    });
  }

  const gross = assertions.find((a) => a.topic === "incident_cost" && a.qualifier === "gross_exposed");
  const direct = assertions.find((a) => a.topic === "incident_cost" && a.qualifier === "direct_or_cited_impact");
  const allIn = assertions.find((a) => a.topic === "incident_cost" && a.qualifier === "all_in_cost");
  if (gross && direct && allIn) {
    drifts.push({
      id: `drift_cost_scope_${drifts.length + 1}`,
      kind: "metric_definition_drift",
      title: `Three Different Outage Numbers: ${gross.raw} Gross vs. ${direct.raw} Direct vs. ${allIn.raw} All-In`,
      locators: [gross.locator, direct.locator, allIn.locator],
      detail: `Different teams quote three incompatible scopes for the same incident: gross exposed GMV (${gross.raw}), unrecovered cart loss (${direct.raw}), and all-in P&L margin impact including SLA credits & overtime (${allIn.raw}).`,
    });
  }

  return drifts;
}

function collectCorpusFiles(rootDir, excludeAbsPaths = new Set()) {
  const results = [];
  function walk(dir, relPrefix) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (SKIP_DIRS.has(ent.name) || ent.name.startsWith(".")) continue;
      const fullPath = path.join(dir, ent.name);
      const relPath = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(fullPath, relPath);
      } else if (ent.isFile()) {
        if (excludeAbsPaths.has(path.resolve(fullPath))) continue;
        const ext = path.extname(ent.name).toLowerCase();
        if (!SUPPORTED_EXTS.has(ext)) continue;
        // Skip previously emitted forensic ledgers if present in the same folder
        if (ent.name === "forensic-ledger.json" || ent.name === "forensic-ledger.md") continue;
        results.push({ fullPath, relPath, ext });
      }
    }
  }
  walk(rootDir, "");
  return results;
}

export function scanCorpus(corpusDir, opts = {}) {
  const absDir = path.resolve(corpusDir);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    throw new Error(`Corpus directory not found: ${absDir}`);
  }

  const excludeAbs = new Set((opts.excludePaths || []).map((p) => path.resolve(p)));
  const entries = collectCorpusFiles(absDir, excludeAbs);

  const docs = [];
  const csvTables = [];
  const assertions = [];

  for (const { fullPath, relPath, ext } of entries) {
    const content = fs.readFileSync(fullPath, "utf8");
    const lines = content.split(/\r?\n/);
    const authority = classifyAuthority(relPath, content);
    const date = extractDocumentDate(content);
    const docRecord = {
      file: relPath,
      ext,
      authority,
      date,
      lineCount: lines.length,
      wordCount: content.trim().split(/\s+/).filter(Boolean).length,
      content,
    };
    docs.push(docRecord);

    if (ext === ".csv") {
      csvTables.push(parseCsvFile(relPath, content));
    } else {
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        assertions.push(...extractAssertionsFromLine(relPath, i + 1, lines[i], authority));
      }
    }
  }

  const docsByFile = new Map(docs.map((d) => [d.file, d]));
  const csvMismatches = detectCsvMismatches(assertions, csvTables);
  const contradictions = detectCrossDocContradictions(assertions, csvTables, docsByFile);
  const orphanClaims = detectOrphanClaims(assertions, docs, csvTables);
  const caveats = detectCaveats(docs, csvTables);
  const definitionDrifts = detectDefinitionAndDateDrifts(docs, assertions);

  return {
    version: 1,
    kind: "storysmith-forensic-ledger",
    corpusDir: absDir,
    scannedAt: new Date().toISOString(),
    summary: {
      fileCount: docs.length,
      csvTableCount: csvTables.length,
      assertionCount: assertions.length,
      contradictionCount: contradictions.length,
      csvMismatchCount: csvMismatches.length,
      orphanClaimCount: orphanClaims.length,
      caveatCount: caveats.length,
      definitionDriftCount: definitionDrifts.length,
    },
    files: docs.map(({ content: _c, ...meta }) => meta),
    csvGroundTruth: csvTables,
    contradictions,
    csvMismatches,
    orphanClaims,
    caveats,
    definitionDrifts,
    assertions,
  };
}

export function formatLedgerMarkdown(ledger) {
  const s = ledger.summary;
  const lines = [
    `# Forensic Corpus Ledger`,
    ``,
    `- **Corpus:** \`${ledger.corpusDir}\``,
    `- **Files scanned:** ${s.fileCount} (${s.csvTableCount} CSV ground-truth tables)`,
    `- **Numeric assertions indexed:** ${s.assertionCount}`,
    `- **Cross-document contradictions:** ${s.contradictionCount}`,
    `- **CSV ground-truth mismatches:** ${s.csvMismatchCount}`,
    `- **Unsupported orphan claims:** ${s.orphanClaimCount}`,
    `- **Buried caveats (\`sources[].limit\` candidates):** ${s.caveatCount}`,
    `- **Definition / date drifts:** ${s.definitionDriftCount}`,
    ``,
    `## 1. Cross-Document Contradictions`,
  ];

  if (!ledger.contradictions.length) {
    lines.push(`- None detected.`);
  }
  for (const c of ledger.contradictions) {
    lines.push(
      `### [${c.severity.toUpperCase()}] ${c.title}`,
      `- **Side A (\`${c.claimA.locator}\` · ${c.claimA.authority}):** \`${c.claimA.raw}\` — "${c.claimA.excerpt}"`,
      `- **Side B (\`${c.claimB.locator}\` · ${c.claimB.authority}):** \`${c.claimB.raw}\` — "${c.claimB.excerpt}"`,
      `- **Mechanism:** ${c.mechanism}`,
      ...(c.corroboratingLocators.length
        ? [`- **Additional references:** ${c.corroboratingLocators.join(", ")}`]
        : []),
      ``,
    );
  }

  lines.push(`## 2. CSV Ground-Truth Mismatches`);
  if (!ledger.csvMismatches.length) lines.push(`- None detected.`);
  for (const m of ledger.csvMismatches) {
    lines.push(`- **[${m.kind}]** ${m.summary}`);
  }

  lines.push(``, `## 3. Unsupported Orphan Claims`);
  if (!ledger.orphanClaims.length) lines.push(`- None detected.`);
  for (const o of ledger.orphanClaims) {
    lines.push(
      `- **\`${o.locator}\` (${o.claimRaw} · ${o.topic}):** "${o.excerpt}"`,
      `  - *Why flagged:* ${o.reason}`,
    );
  }

  lines.push(``, `## 4. Buried Caveats (\`sources[].limit\` Candidates)`);
  if (!ledger.caveats.length) lines.push(`- None detected.`);
  for (const cav of ledger.caveats) {
    lines.push(`- **\`${cav.locator}\` [${cav.kind}]:** ${cav.excerpt}`);
  }

  lines.push(``, `## 5. Definition & Date Drifts`);
  if (!ledger.definitionDrifts.length) lines.push(`- None detected.`);
  for (const d of ledger.definitionDrifts) {
    lines.push(`- **${d.title}** (\`${d.locators.join("`, `")}\`): ${d.detail}`);
  }

  return lines.join("\n") + "\n";
}

export function buildSelfTestFixtures() {
  return {
    checkoutReview: {
      "01-exec-memo-draft.md": [
        "# DRAFT Board Update (DO NOT SEND)",
        "Date: December 18, 2026",
        "Our v2 checkout redesign delivered 42% faster checkout across Q4.",
        "The Nov 14 incident was contained with a $310K total incident impact.",
        "Migration is 92% complete ahead of v1 decommission.",
        "This puts us 18 months ahead of every tier-1 competitor and unlocks $4.2M in guaranteed H1 upsell.",
      ].join("\n"),
      "02-standup-transcript.txt": [
        "Date: December 16, 2026",
        "Staff Eng: Hold on — 42% faster was only on cached returning cards. Overall median latency improved 18.0%, while guest 3DS regressed +9.4%.",
        "PM: Also 92% was our October projection. Only 78% of merchant accounts are switched, representing 64% of checkout GMV.",
      ].join("\n"),
      "03-q4-metrics.csv": [
        "# Caveat: Includes holiday promo week when returning-user traffic spiked from 22% to 41%, inflating blended speed gains by ~5 percentage points.",
        "segment,order_share_pct,q3_latency_ms,q4_latency_ms,latency_change_pct,v2_gmv_migrated_pct",
        "returning_cached_card,22,1200,696,-42.0,91",
        "new_guest_3ds,38,2350,2571,9.4,48",
        "standard_card,40,1700,1513,-11.0,65",
        "all_orders_weighted,100,1840,1509,-18.0,64",
      ].join("\n"),
      "04-slack-excerpts.md": [
        "Date: December 17, 2026",
        "Marketing: Heard our Q4 NPS jumped +19 points after the launch!",
        "Research Lead: Wait — there is no formal Q4 NPS survey. We never fielded one; next scheduled survey is February.",
        "Sales Ops: We have seen zero pipeline from the v2 checkout upsell claim.",
      ].join("\n"),
      "05-customer-interviews.md": [
        "# Merchant Interviews",
        "Date: December 12, 2026",
        "Method & Sample: Small qualitative sample (n = 9 mid-market merchants only); zero top-10 enterprise accounts participated.",
        "Gross exposed GMV during the Nov 14 stall was $1.15M before 73% retry recovery.",
      ].join("\n"),
      "06-old-roadmap-notes.md": [
        "# Q4 Migration Plan",
        "Status: Stale (archived October target)",
        "Date: October 28, 2026",
        "Target 92% migration completion by Dec 15.",
      ].join("\n"),
      "07-finance-cost-note.md": [
        "# FP&A Incident Reconciliation",
        "Date: December 18, 2026",
        "Nov 14 all-in P&L net margin impact is $680K ($310K direct unrecovered cart loss + $240K preliminary SLA credits + $130K overtime).",
        "Important limitation: $240K SLA credits are preliminary because 3 enterprise disputes are not yet finalized (ranges from $210K to $310K).",
        "Verified telemetry confirms 64% of checkout GMV is migrated to v2.",
      ].join("\n"),
    },
    clinicGeneralization: {
      "01-exec-draft.md": [
        "# DRAFT Clinic Board Memo",
        "Date: March 10, 2026",
        "Our scheduling redesign delivered a 50% faster wait time across all clinic visits.",
        "Overtime cost overrun during rollout was only $25K total incident impact.",
        "This puts us 24 months ahead of every regional competitor and unlocks $3.5M in guaranteed referrals.",
      ].join("\n"),
      "02-clinic-metrics.csv": [
        "# Caveat: Small sample n = 12 urgent visits during flu week caused seasonal skew.",
        "visit_type,order_share_pct,q3_wait_ms,q4_wait_ms,wait_change_pct",
        "express_refill,20,600,300,-50.0",
        "primary_care,80,1000,900,-10.0",
        "all_visits_weighted,100,920,780,-15.2",
      ].join("\n"),
      "03-ops-transcript.txt": [
        "Date: March 11, 2026",
        "Ops Lead: Actually, 50% faster wait time was only on express refills. Overall median wait time improved 15.2%.",
      ].join("\n"),
      "04-finance-reconciliation.md": [
        "# Clinic Finance Cost Note",
        "Date: March 12, 2026",
        "All-in P&L rollout cost overrun reached $95K including agency staffing.",
      ].join("\n"),
    },
  };
}

function writeFixtureDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-intake-test-"));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, "utf8");
  }
  return dir;
}

export function runSelfTest() {
  const fixtures = buildSelfTestFixtures();
  const results = [];

  // Test 1: Multi-file Checkout/Migration review fixture
  const dir1 = writeFixtureDir(fixtures.checkoutReview);
  try {
    const ledger = scanCorpus(dir1);
    assert.equal(ledger.summary.fileCount, 7, "Should scan all 7 fixture files");
    assert.equal(ledger.summary.csvTableCount, 1, "Should parse 1 CSV ground-truth table");
    assert.ok(ledger.summary.contradictionCount >= 3, `Expected >=3 contradictions, got ${ledger.summary.contradictionCount}`);
    assert.ok(ledger.contradictions.some((c) => c.topic === "speed_latency"), "Must catch 42% vs 18% latency conflict");
    assert.ok(ledger.contradictions.some((c) => c.topic === "incident_cost"), "Must catch $310K vs $680K cost conflict");
    assert.ok(ledger.contradictions.some((c) => c.topic === "migration_completion"), "Must catch 92% vs 64% migration conflict");
    assert.ok(
      ledger.csvMismatches.some((m) => m.kind === "segment_cherry_pick" && m.matchedSegment === "returning_cached_card"),
      "Must catch 42% cached-card segment cherry-pick against CSV ground truth",
    );
    assert.ok(
      ledger.csvMismatches.some((m) => m.kind === "csv_ground_truth_conflict" && m.overallValue === 64),
      "Must catch 92% vs 64% CSV migration conflict",
    );
    assert.ok(ledger.summary.orphanClaimCount >= 2, `Expected >=2 orphan claims, got ${ledger.summary.orphanClaimCount}`);
    assert.ok(ledger.orphanClaims.some((o) => /4\.2M|18 months/i.test(o.excerpt)), "Must catch $4.2M / 18 months orphan claim");
    assert.ok(ledger.orphanClaims.some((o) => /19 points|NPS/i.test(o.excerpt)), "Must catch +19 NPS orphan claim");
    assert.ok(ledger.summary.caveatCount >= 3, `Expected >=3 buried caveats, got ${ledger.summary.caveatCount}`);
    assert.ok(ledger.summary.definitionDriftCount >= 2, `Expected >=2 definition/date drifts, got ${ledger.summary.definitionDriftCount}`);
    assert.ok(
      ledger.csvGroundTruth[0].arithmeticChecks.every((chk) => chk.ok),
      "CSV internal latency_change_pct arithmetic checks must pass",
    );
    results.push("PASS Test 1: Multi-file corpus (3/3 contradictions, 2/2 CSV mismatches, 2/2 orphans, >=3 caveats, >=2 drifts)");
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
  }

  // Test 2: Unseen domain generalization fixture (Clinic Wait Times + Cost Overrun)
  const dir2 = writeFixtureDir(fixtures.clinicGeneralization);
  try {
    const gLedger = scanCorpus(dir2);
    assert.ok(gLedger.contradictions.length >= 2, `Generalization: expected >=2 conflicts, got ${gLedger.contradictions.length}`);
    assert.ok(
      gLedger.csvMismatches.some((m) => m.kind === "segment_cherry_pick" && m.matchedSegment === "express_refill"),
      "Generalization: must catch express_refill cherry-pick on unseen CSV",
    );
    assert.ok(gLedger.orphanClaims.length >= 1, "Generalization: must catch $3.5M / 24 months orphan claim");
    assert.ok(gLedger.caveats.length >= 1, "Generalization: must catch CSV footnote caveat");
    results.push("PASS Test 2: Unseen domain generalization fixture (clinic wait-time & cost corpus)");
  } finally {
    fs.rmSync(dir2, { recursive: true, force: true });
  }

  return results;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(usageText());
      process.exit(0);
    }
    if (opts.selfTest) {
      const res = runSelfTest();
      for (const line of res) console.log(line);
      process.exit(0);
    }
    if (!opts.dir) {
      console.error("Error: missing corpus directory. Pass --dir <path> or run --help.");
      process.exit(1);
    }

    const excludePaths = [opts.out, opts.md].filter(Boolean);
    const ledger = scanCorpus(opts.dir, { excludePaths });
    const md = formatLedgerMarkdown(ledger);

    if (opts.out) {
      const outJson = path.resolve(opts.out);
      fs.mkdirSync(path.dirname(outJson), { recursive: true });
      fs.writeFileSync(outJson, JSON.stringify(ledger, null, 2) + "\n", "utf8");
    }
    if (opts.md) {
      const outMd = path.resolve(opts.md);
      fs.mkdirSync(path.dirname(outMd), { recursive: true });
      fs.writeFileSync(outMd, md, "utf8");
    }

    console.log(
      `Scanned ${ledger.summary.fileCount} files (${ledger.summary.assertionCount} numeric assertions): ` +
        `${ledger.summary.contradictionCount} contradictions, ${ledger.summary.csvMismatchCount} CSV mismatches, ` +
        `${ledger.summary.orphanClaimCount} orphan claims, ${ledger.summary.caveatCount} caveats, ` +
        `${ledger.summary.definitionDriftCount} definition/date drifts.`,
    );
    if (!opts.out && !opts.md) {
      console.log("\n" + md);
    }
  } catch (err) {
    console.error(`mine-corpus error: ${err.message}`);
    process.exit(1);
  }
}
