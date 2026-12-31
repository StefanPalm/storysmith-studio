#!/usr/bin/env node
// StorySmith Adversarial Audience Simulator Schema Validator & Offline HTML Report Generator.
// Zero external dependencies; Look-Kit styled; Progressive-Disclosure default (compact Top 2-3
// Split-Channel Repairs + Printable Q&A Battle Card, with expandable 4-persona Heat-Map & Autopsy).

import fs from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "../skills/story-architecture/scripts/check.mjs";
import { auditCoherence } from "../skills/story-architecture/scripts/check-coherence.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(p, "utf8");

// production/kit/look-kit.js uses ESM syntax for browser modules under a "type": "commonjs" package.
const { LOOKS } = await import(
  `data:text/javascript;base64,${Buffer.from(
    read(join(REPO_ROOT, "production/kit/look-kit.js")),
    "utf8",
  ).toString("base64")}`
);

export const VALID_LOOKS = ["obsidian", "editorial", "swiss", "studio"];

export const PERSONA_IDS = [
  "skeptical_cfo",
  "burntout_staff_eng",
  "risk_compliance_advocate",
  "impatient_exec",
];

export const PERSONA_CATALOG = {
  skeptical_cfo: {
    id: "skeptical_cfo",
    name: "Skeptical CFO",
    shortName: "CFO",
    role: "Resource Owner / Finance Lead",
    incentive:
      "Protect cash flow, quarterly predictability, capital allocation discipline, and ROI credibility.",
    huntsFor: [
      "Hidden engineering, migration, or dual-run costs",
      "Missing payback horizon or breakeven window",
      "Unstated opportunity cost (what stops to fund this?)",
      "Vanity metrics lacking denominator or margin impact",
    ],
    checkoutTrigger:
      "Claims of 'free' upside, open-ended headcount asks, or uncosted transitions without a kill-switch.",
  },
  burntout_staff_eng: {
    id: "burntout_staff_eng",
    name: "Burnt-Out Staff Engineer",
    shortName: "Staff Eng",
    role: "Principal Operator / Architecture Owner",
    incentive:
      "Protect team sanity, on-call sleep, production stability, and avoid another half-finished migration stuck in dual-write purgatory.",
    huntsFor: [
      "Hand-waved operational or migration complexity",
      "Dual-maintenance tax and rollback gaps",
      "Unstated on-call burden or incident blast radius",
      "Prior abandoned rewrites that left two systems running",
    ],
    checkoutTrigger:
      "Clean slide diagrams that skip data consistency, cutover failure modes, or who carries the pager.",
  },
  risk_compliance_advocate: {
    id: "risk_compliance_advocate",
    name: "Risk & Customer Advocate",
    shortName: "Risk / Cust",
    role: "Risk, Compliance & Customer Trust Lead",
    incentive:
      "Prevent silent customer harm, SLA breaches, audit exposure, and irreversible trust erosion.",
    huntsFor: [
      "Unbounded blast radius and silent regressions",
      "Edge-case customer cohorts hidden behind averages",
      "Missing canary, rollback, or customer opt-out guardrails",
      "Overstated evidence or cherry-picked baselines",
    ],
    checkoutTrigger:
      "Happy-path optimism that treats customer disruption or audit gaps as acceptable collateral.",
  },
  impatient_exec: {
    id: "impatient_exec",
    name: "Impatient Decision-Maker",
    shortName: "Exec",
    role: "Executive Sponsor / Final Decider",
    incentive:
      "Reach a clear, bounded, reversible-where-possible decision inside the scheduled slot without wading through backstory.",
    huntsFor: [
      "Buried lede or slow throat-clearing opening",
      "Unclear, multi-headed, or passive closing ask",
      "Missing 'why now?' urgency or cost of waiting",
      "Unowned next steps without deadline or gate",
    ],
    checkoutTrigger:
      "Forty-five seconds of setup without stakes, or a closing beat that says 'let's align' instead of naming the decision.",
  },
};

export const DEFECT_TYPES = [
  "unearned_leap",
  "missing_counterfactual",
  "unstated_cost",
  "vague_ask",
  "buried_lede",
  "handwaved_risk",
  "blast_radius_blindspot",
  "vanity_metric",
  "dual_state_denial",
  "missing_why_now",
];

export const SEVERITIES = ["critical", "high", "medium"];

export const MAX_QA_COUNTER_WORDS = 45;
export const MAX_REPAIRS = 3;
export const MAX_SPOKEN_GUARDRAIL_WORDS = 25;

export function countWords(text) {
  if (typeof text !== "string") return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function storyWordCount(story) {
  if (!Array.isArray(story?.beats)) return 0;
  return story.beats.reduce((sum, b) => sum + countWords(b.spoken), 0);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function slugify(name) {
  return (
    String(name || "redteam")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "redteam"
  );
}

/**
 * Validates an Adversarial Room Simulation JSON payload against the schema and
 * (when provided) verifies 1:1 beat alignment with story.json and Split-Channel rules.
 */
export function validateSimulation(sim, story = null) {
  const errors = [];
  const checkRule = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  checkRule(sim && typeof sim === "object", "Simulation must be an object");
  if (!sim || typeof sim !== "object") {
    return { ok: false, errors };
  }

  checkRule(sim.version === 1, "Simulation version must be 1");
  checkRule(
    sim.kind === "adversarial-room-simulation",
    'Simulation kind must be "adversarial-room-simulation"',
  );
  checkRule(
    sim.epistemicStatus === "simulated-hypothesis",
    'epistemicStatus must be "simulated-hypothesis" (never present simulated personas as real listener evidence)',
  );
  checkRule(
    typeof sim.storyTitle === "string" && sim.storyTitle.trim().length > 0,
    "storyTitle is required",
  );
  checkRule(
    typeof sim.storyCut === "string" && sim.storyCut.trim().length > 0,
    "storyCut is required",
  );

  checkRule(
    sim.roomContext &&
      typeof sim.roomContext.roomSummary === "string" &&
      sim.roomContext.roomSummary.trim().length > 0,
    "roomContext.roomSummary is required",
  );
  checkRule(
    sim.roomContext &&
      typeof sim.roomContext.decisionStakes === "string" &&
      sim.roomContext.decisionStakes.trim().length > 0,
    "roomContext.decisionStakes is required",
  );
  checkRule(
    Array.isArray(sim.roomContext?.speakerAssumptions) &&
      sim.roomContext.speakerAssumptions.length >= 1,
    "roomContext.speakerAssumptions must list at least one explicit assumption",
  );

  checkRule(
    Array.isArray(sim.personas) && sim.personas.length === PERSONA_IDS.length,
    `personas must contain all ${PERSONA_IDS.length} required personas`,
  );
  if (Array.isArray(sim.personas)) {
    const seenPersonas = new Set();
    for (const p of sim.personas) {
      checkRule(PERSONA_IDS.includes(p?.id), `Unknown persona id "${p?.id}"`);
      checkRule(!seenPersonas.has(p?.id), `Duplicate persona id "${p?.id}"`);
      seenPersonas.add(p?.id);
      checkRule(
        typeof p?.name === "string" && p.name.trim().length > 0,
        `Persona "${p?.id}" needs a name`,
      );
      checkRule(
        typeof p?.incentive === "string" && p.incentive.trim().length > 0,
        `Persona "${p?.id}" needs an incentive`,
      );
    }
  }

  checkRule(
    Array.isArray(sim.beats) && sim.beats.length > 0,
    "beats must be a non-empty array",
  );
  const beatIdSet = new Set();
  if (Array.isArray(sim.beats)) {
    if (story && Array.isArray(story.beats)) {
      checkRule(
        sim.beats.length === story.beats.length,
        `Beat count mismatch: simulation has ${sim.beats.length}, story has ${story.beats.length}`,
      );
    }
    sim.beats.forEach((beat, idx) => {
      checkRule(
        typeof beat?.beatId === "string" && beat.beatId.trim().length > 0,
        `Beat at index ${idx} needs beatId`,
      );
      checkRule(!beatIdSet.has(beat?.beatId), `Duplicate beatId "${beat?.beatId}"`);
      beatIdSet.add(beat?.beatId);

      if (story && story.beats?.[idx]) {
        const sBeat = story.beats[idx];
        checkRule(
          beat.beatId === sBeat.id,
          `Beat ${idx} id mismatch: simulation "${beat.beatId}" !== story "${sBeat.id}"`,
        );
        checkRule(
          beat.spoken?.trim() === sBeat.spoken?.trim(),
          `Beat "${beat.beatId}" spoken text does not match story.json verbatim`,
        );
      }

      checkRule(
        Array.isArray(beat?.evaluations) &&
          beat.evaluations.length === PERSONA_IDS.length,
        `Beat "${beat?.beatId}" must contain exactly ${PERSONA_IDS.length} persona evaluations`,
      );

      if (Array.isArray(beat?.evaluations)) {
        const seenEvalPersonas = new Set();
        for (const ev of beat.evaluations) {
          const loc = `Beat "${beat.beatId}" persona "${ev?.personaId}"`;
          checkRule(PERSONA_IDS.includes(ev?.personaId), `${loc}: unknown personaId`);
          checkRule(!seenEvalPersonas.has(ev?.personaId), `${loc}: duplicate persona evaluation`);
          seenEvalPersonas.add(ev?.personaId);

          checkRule(
            Number.isInteger(ev?.attention) && ev.attention >= 0 && ev.attention <= 10,
            `${loc}: attention must be an integer 0..10 (got ${ev?.attention})`,
          );
          checkRule(
            Number.isInteger(ev?.trust_delta) && ev.trust_delta >= -3 && ev.trust_delta <= 3,
            `${loc}: trust_delta must be an integer -3..+3 (got ${ev?.trust_delta})`,
          );
          checkRule(
            typeof ev?.inner_monologue === "string" && ev.inner_monologue.trim().length >= 12,
            `${loc}: inner_monologue must be a non-empty realistic reaction`,
          );
          checkRule(
            ev?.objection_triggered === null ||
              (typeof ev?.objection_triggered === "string" &&
                ev.objection_triggered.trim().length > 0),
            `${loc}: objection_triggered must be null or a non-empty string`,
          );
          checkRule(
            ev?.defect_type === null || DEFECT_TYPES.includes(ev?.defect_type),
            `${loc}: defect_type "${ev?.defect_type}" must be null or a valid defect type`,
          );
          checkRule(
            typeof ev?.checkout_risk === "boolean",
            `${loc}: checkout_risk must be a boolean`,
          );
          if (ev?.attention <= 3 && ev?.checkout_risk === false) {
            errors.push(`${loc}: attention <= 3 must flag checkout_risk: true`);
          }
        }
      }
    });
  }

  // Hardest questions (Q&A Battle Card)
  checkRule(
    Array.isArray(sim.hardest_questions) && sim.hardest_questions.length >= 6,
    "hardest_questions must include at least 6 tough room questions",
  );
  const questionIds = new Set();
  if (Array.isArray(sim.hardest_questions)) {
    for (const q of sim.hardest_questions) {
      const loc = `Question "${q?.id}"`;
      checkRule(
        typeof q?.id === "string" && q.id.trim().length > 0 && !questionIds.has(q.id),
        `${loc}: unique non-empty id required`,
      );
      questionIds.add(q?.id);
      checkRule(PERSONA_IDS.includes(q?.personaId), `${loc}: valid personaId required`);
      checkRule(SEVERITIES.includes(q?.severity), `${loc}: severity must be critical|high|medium`);
      checkRule(
        beatIdSet.has(q?.target_beat),
        `${loc}: target_beat "${q?.target_beat}" must reference a valid beatId`,
      );
      checkRule(
        typeof q?.question === "string" && q.question.trim().length >= 10,
        `${loc}: question text required`,
      );
      checkRule(
        typeof q?.["15_second_counter_answer"] === "string" &&
          q["15_second_counter_answer"].trim().length >= 10,
        `${loc}: 15_second_counter_answer required`,
      );
      const ansWords = countWords(q?.["15_second_counter_answer"]);
      checkRule(
        ansWords <= MAX_QA_COUNTER_WORDS,
        `${loc}: 15_second_counter_answer has ${ansWords} words (max ${MAX_QA_COUNTER_WORDS} words to stay speakable in ~15 seconds)`,
      );
      checkRule(
        typeof q?.if_pressed_harder_proof === "string" &&
          q.if_pressed_harder_proof.trim().length >= 10,
        `${loc}: if_pressed_harder_proof required`,
      );
    }
  }

  // Top structural repairs (at most 3 surgical repairs)
  if (sim.top_structural_repairs !== undefined) {
    checkRule(
      Array.isArray(sim.top_structural_repairs) &&
        sim.top_structural_repairs.length <= MAX_REPAIRS,
      `top_structural_repairs must have at most ${MAX_REPAIRS} surgical repairs (never bloated wishlists)`,
    );
    if (Array.isArray(sim.top_structural_repairs)) {
      for (const r of sim.top_structural_repairs) {
        checkRule(
          Array.isArray(r?.target_beats) &&
            r.target_beats.length >= 1 &&
            r.target_beats.every((bId) => beatIdSet.has(bId)),
          `Repair rank ${r?.rank}: target_beats must reference valid beatIds`,
        );
        checkRule(
          Array.isArray(r?.personas_affected) &&
            r.personas_affected.length >= 1 &&
            r.personas_affected.every((pId) => PERSONA_IDS.includes(pId)),
          `Repair rank ${r?.rank}: personas_affected must reference valid personaIds`,
        );
        checkRule(
          DEFECT_TYPES.includes(r?.defect_type),
          `Repair rank ${r?.rank}: invalid defect_type "${r?.defect_type}"`,
        );
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Checks Split-Channel Defense discipline across a simulation's repairs and Q&A card:
 *   1. At most 3 surgical repairs (never a kitchen-sink rewrite).
 *   2. Any repair's spoken_guardrail stays <= 25 words (one headline guardrail aloud, not a spoken checklist).
 *   3. No bulleted/numbered checklist stuffed into spoken_guardrail (put gates on visual_channel / beat.visual).
 *   4. Every Q&A Battle Card counter-answer stays <= 45 words (~15 seconds spoken).
 *   5. Any repair referencing qa_offload_ids points to real hardest_questions IDs.
 */
export function checkSplitChannelDefense(sim, opts = {}) {
  const maxSpokenWords = Number(opts.maxSpokenGuardrailWords ?? MAX_SPOKEN_GUARDRAIL_WORDS);
  const errors = [];
  const warnings = [];
  const repairs = Array.isArray(sim?.top_structural_repairs) ? sim.top_structural_repairs : [];
  const questions = Array.isArray(sim?.hardest_questions) ? sim.hardest_questions : [];
  const qIds = new Set(questions.map((q) => q.id));

  if (repairs.length > MAX_REPAIRS) {
    errors.push(
      `Split-Channel violation: ${repairs.length} repairs exceeds surgical ceiling of ${MAX_REPAIRS}.`,
    );
  }

  for (const r of repairs) {
    const label = `Repair #${r?.rank ?? "?"}`;
    const spoken = r?.split_channel?.spoken_guardrail ?? r?.spoken_guardrail ?? null;
    const visual = r?.split_channel?.visual_gate ?? r?.visual_channel ?? null;
    const qaRefs = r?.split_channel?.qa_offload_ids ?? r?.qa_offload_ids ?? [];

    if (typeof spoken === "string" && spoken.trim()) {
      const words = countWords(spoken);
      if (words > maxSpokenWords) {
        errors.push(
          `${label}: spoken_guardrail has ${words} words (max ${maxSpokenWords} words — speak 1 headline guardrail aloud and move checklists to beat.visual or Q&A Battle Card).`,
        );
      }
      if (/(?:^|\n)\s*(?:[-*•]|\d+[.)])\s+/.test(spoken) || /;\s*[^;]+;\s*[^;]+/.test(spoken)) {
        errors.push(
          `${label}: spoken_guardrail embeds a multi-item checklist; move checklists/gates onto beat.visual.`,
        );
      }
    }

    if (Array.isArray(qaRefs)) {
      for (const qid of qaRefs) {
        if (!qIds.has(qid)) {
          errors.push(`${label}: qa_offload_ids references unknown question "${qid}".`);
        }
      }
    }

    if (!spoken && !visual && (!Array.isArray(qaRefs) || qaRefs.length === 0)) {
      warnings.push(
        `${label}: no explicit split_channel breakdown (spoken_guardrail / visual_gate / qa_offload_ids); verify oral concept economy manually.`,
      );
    }
  }

  for (const q of questions) {
    const w = countWords(q?.["15_second_counter_answer"]);
    if (w > MAX_QA_COUNTER_WORDS) {
      errors.push(
        `Question "${q.id}": 15_second_counter_answer has ${w} words (max ${MAX_QA_COUNTER_WORDS}).`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    repairCount: repairs.length,
    questionCount: questions.length,
  };
}

/**
 * Computes aggregate per-persona and room-wide resilience metrics from a simulation.
 */
export function computeRoomMetrics(sim) {
  if (!sim || !Array.isArray(sim.beats) || sim.beats.length === 0) {
    throw new Error("computeRoomMetrics requires a simulation with beats");
  }

  const beatCount = sim.beats.length;
  const byPersona = {};

  for (const pid of PERSONA_IDS) {
    let attnSum = 0;
    let minAttn = 10;
    let minAttnBeat = null;
    let cumTrust = 0;
    let minCumTrust = 0;
    let checkoutBeats = 0;
    let firstCheckoutBeat = null;
    let objections = 0;
    const trustTrajectory = [];
    const attentionTrajectory = [];

    for (const beat of sim.beats) {
      const ev = beat.evaluations.find((e) => e.personaId === pid);
      if (!ev) continue;
      attnSum += ev.attention;
      if (ev.attention < minAttn) {
        minAttn = ev.attention;
        minAttnBeat = beat.beatId;
      }
      cumTrust += ev.trust_delta;
      if (cumTrust < minCumTrust) minCumTrust = cumTrust;
      trustTrajectory.push(cumTrust);
      attentionTrajectory.push(ev.attention);
      if (ev.checkout_risk) {
        checkoutBeats += 1;
        if (!firstCheckoutBeat) firstCheckoutBeat = beat.beatId;
      }
      if (ev.objection_triggered) objections += 1;
    }

    const avgAttention = Number((attnSum / beatCount).toFixed(2));
    const checkoutRate = Number((checkoutBeats / beatCount).toFixed(3));
    const normAttn = (avgAttention / 10) * 50;
    const maxTrustSpan = beatCount * 2;
    const clampedTrust = Math.max(-maxTrustSpan, Math.min(maxTrustSpan, cumTrust));
    const normTrust = ((clampedTrust + maxTrustSpan) / (2 * maxTrustSpan)) * 30;
    const normStability = (1 - checkoutRate) * 20;
    const survivalScore = Math.round(normAttn + normTrust + normStability);

    byPersona[pid] = {
      personaId: pid,
      avgAttention,
      minAttention: minAttn,
      minAttentionBeat: minAttnBeat,
      netTrust: cumTrust,
      minTrust: minCumTrust,
      checkoutBeats,
      checkoutRate,
      firstCheckoutBeat,
      objections,
      survivalScore,
      attentionTrajectory,
      trustTrajectory,
    };
  }

  const personaList = Object.values(byPersona);
  const overallAvgAttention = Number(
    (personaList.reduce((s, p) => s + p.avgAttention, 0) / personaList.length).toFixed(2),
  );
  const overallNetTrust = personaList.reduce((s, p) => s + p.netTrust, 0);
  const totalCheckoutEvents = personaList.reduce((s, p) => s + p.checkoutBeats, 0);
  const totalObjections = personaList.reduce((s, p) => s + p.objections, 0);
  const overallSurvivalScore = Math.round(
    personaList.reduce((s, p) => s + p.survivalScore, 0) / personaList.length,
  );

  const perBeat = sim.beats.map((beat) => {
    const avgAttn = Number(
      (
        beat.evaluations.reduce((s, e) => s + e.attention, 0) /
        beat.evaluations.length
      ).toFixed(2),
    );
    const sumTrustDelta = beat.evaluations.reduce((s, e) => s + e.trust_delta, 0);
    const checkoutCount = beat.evaluations.filter((e) => e.checkout_risk).length;
    return {
      beatId: beat.beatId,
      chapter: beat.chapter,
      avgAttention: avgAttn,
      sumTrustDelta,
      checkoutCount,
    };
  });

  const defectCounts = {};
  for (const beat of sim.beats) {
    for (const ev of beat.evaluations) {
      if (ev.defect_type) {
        defectCounts[ev.defect_type] = (defectCounts[ev.defect_type] || 0) + 1;
      }
    }
  }

  return {
    beatCount,
    byPersona,
    perBeat,
    defectCounts,
    overall: {
      avgAttention: overallAvgAttention,
      netTrust: overallNetTrust,
      totalCheckoutEvents,
      checkoutRate: Number(
        (totalCheckoutEvents / (beatCount * PERSONA_IDS.length)).toFixed(3),
      ),
      totalObjections,
      survivalScore: overallSurvivalScore,
      criticalQuestions: (sim.hardest_questions || []).filter(
        (q) => q.severity === "critical",
      ).length,
    },
  };
}

/**
 * Compares Baseline (v1) vs. Repaired (v2) simulations.
 */
export function compareSimulations(beforeSim, afterSim) {
  const before = computeRoomMetrics(beforeSim);
  const after = computeRoomMetrics(afterSim);

  const personaDeltas = {};
  for (const pid of PERSONA_IDS) {
    const b = before.byPersona[pid];
    const a = after.byPersona[pid];
    personaDeltas[pid] = {
      personaId: pid,
      avgAttentionDelta: Number((a.avgAttention - b.avgAttention).toFixed(2)),
      netTrustDelta: a.netTrust - b.netTrust,
      checkoutBeatsDelta: a.checkoutBeats - b.checkoutBeats,
      objectionsDelta: a.objections - b.objections,
      survivalScoreDelta: a.survivalScore - b.survivalScore,
    };
  }

  return {
    before,
    after,
    personaDeltas,
    overallDelta: {
      avgAttentionDelta: Number(
        (after.overall.avgAttention - before.overall.avgAttention).toFixed(2),
      ),
      netTrustDelta: after.overall.netTrust - before.overall.netTrust,
      checkoutEventsDelta:
        after.overall.totalCheckoutEvents - before.overall.totalCheckoutEvents,
      objectionsDelta:
        after.overall.totalObjections - before.overall.totalObjections,
      survivalScoreDelta:
        after.overall.survivalScore - before.overall.survivalScore,
    },
  };
}

/**
 * Verifies zero-bloat & Spine Triage invariants between v1 (baseline) and v2 (surgically repaired).
 */
export function checkZeroBloat(
  v1Story,
  v2Story,
  {
    maxWordGrowthPct = 0.08,
    maxAbsoluteWordGrowth = 30,
    wpm = 135,
    v1Concepts = null,
    v2Concepts = null,
  } = {},
) {
  const errors = [];
  let v1Sec = 0;
  let v2Sec = 0;

  try {
    v1Sec = check(v1Story, wpm);
  } catch (e) {
    errors.push(`v1 failed check.mjs: ${e.message}`);
  }
  try {
    v2Sec = check(v2Story, wpm);
  } catch (e) {
    errors.push(`v2 failed check.mjs: ${e.message}`);
  }

  const v1Coh = auditCoherence(v1Story, { wpm });
  const v2Coh = auditCoherence(v2Story, { wpm });
  if (!v1Coh.ok) {
    errors.push(
      `v1 failed check-coherence.mjs with ${v1Coh.errorCount} error(s): ${v1Coh.findings
        .filter((f) => f.severity === "error")
        .map((f) => f.rule)
        .join(", ")}`,
    );
  }
  if (!v2Coh.ok) {
    errors.push(
      `v2 failed check-coherence.mjs with ${v2Coh.errorCount} error(s): ${v2Coh.findings
        .filter((f) => f.severity === "error")
        .map((f) => f.rule)
        .join(", ")}`,
    );
  }

  const v1Words = storyWordCount(v1Story);
  const v2Words = storyWordCount(v2Story);
  const wordDelta = v2Words - v1Words;
  const wordGrowthPct = v1Words > 0 ? wordDelta / v1Words : 0;

  if (wordGrowthPct > maxWordGrowthPct && wordDelta > maxAbsoluteWordGrowth) {
    errors.push(
      `Word count bloated from ${v1Words} to ${v2Words} (+${wordDelta}w / +${(wordGrowthPct * 100).toFixed(1)}%, limit +${(maxWordGrowthPct * 100).toFixed(0)}% or +${maxAbsoluteWordGrowth}w)`,
    );
  }

  const v1Beats = Array.isArray(v1Story?.beats) ? v1Story.beats.length : 0;
  const v2Beats = Array.isArray(v2Story?.beats) ? v2Story.beats.length : 0;
  if (v2Beats > v1Beats) {
    errors.push(`Beat count increased from ${v1Beats} to ${v2Beats} (surgical repairs must not add beats)`);
  }

  if (v1Concepts !== null && v2Concepts !== null && v2Concepts - v1Concepts > 1) {
    errors.push(
      `Concept count grew from ${v1Concepts} to ${v2Concepts} (max +1 framing concept allowed under Spine Triage)`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    metrics: {
      v1Words,
      v2Words,
      wordDelta,
      wordGrowthPct: Number((wordGrowthPct * 100).toFixed(1)),
      v1Sec: Number(v1Sec.toFixed(1)),
      v2Sec: Number(v2Sec.toFixed(1)),
      v1Beats,
      v2Beats,
      v1CoherenceErrors: v1Coh.errorCount,
      v2CoherenceErrors: v2Coh.errorCount,
      v1CoherenceWarnings: v1Coh.warningCount,
      v2CoherenceWarnings: v2Coh.warningCount,
    },
  };
}

function buildLookThemesObject() {
  const out = {};
  for (const k of VALID_LOOKS) {
    const lk = LOOKS[k];
    out[k] = {
      id: lk.id,
      name: lk.name,
      mode: lk.mode,
      bg: lk.bg,
      bgGradient: lk.bgGradient,
      surface: lk.surface,
      surfaceStrong: lk.surfaceStrong,
      surfaceTint: lk.surfaceTint,
      ink: lk.ink,
      inkMuted: lk.inkMuted,
      inkFaint: lk.inkFaint,
      line: lk.line,
      lineStrong: lk.lineStrong,
      accent: lk.accent,
      accentSoft: lk.accentSoft,
      accentInk: lk.accentInk,
      secondary: lk.secondary,
      danger: lk.danger,
      dangerSoft: lk.dangerSoft,
      warn: lk.warn,
      warnSoft: lk.warnSoft,
      ok: lk.ok,
      okSoft: lk.okSoft,
      fontDisplay: lk.fontDisplay,
      fontBody: lk.fontBody,
      fontMono: lk.fontMono,
      radius: lk.radius,
      radiusSm: lk.radiusSm,
      shadow: lk.shadow,
    };
  }
  return out;
}

function buildDeltaBarSvg(comparison) {
  const width = 760;
  const height = 270;
  const padL = 178;
  const padR = 54;
  const padT = 26;
  const rowH = 54;
  const chartW = width - padL - padR;

  let rows = "";
  PERSONA_IDS.forEach((pid, i) => {
    const y = padT + i * rowH;
    const p = PERSONA_CATALOG[pid];
    const bScore = comparison.before.byPersona[pid].survivalScore;
    const aScore = comparison.after.byPersona[pid].survivalScore;
    const delta = aScore - bScore;
    const bW = Math.max(4, Math.round((bScore / 100) * chartW));
    const aW = Math.max(4, Math.round((aScore / 100) * chartW));
    const deltaLabel = delta >= 0 ? `+${delta}` : `${delta}`;
    const deltaColor =
      delta > 0 ? "var(--lk-ok)" : delta < 0 ? "var(--lk-danger)" : "var(--lk-ink-muted)";

    rows += `
      <g transform="translate(0, ${y})">
        <text x="${padL - 14}" y="19" text-anchor="end" fill="var(--lk-ink)" font-size="13" font-weight="600">${escapeHtml(p.name)}</text>
        <text x="${padL - 14}" y="36" text-anchor="end" fill="var(--lk-ink-faint)" font-size="11" font-family="var(--lk-font-mono)">v1 ${bScore} → v2 ${aScore}</text>
        <rect x="${padL}" y="6" width="${chartW}" height="12" rx="4" fill="var(--lk-line)" opacity="0.45" />
        <rect x="${padL}" y="6" width="${bW}" height="12" rx="4" fill="var(--lk-ink-faint)" opacity="0.72" />
        <rect x="${padL}" y="23" width="${chartW}" height="14" rx="4" fill="var(--lk-line)" opacity="0.45" />
        <rect x="${padL}" y="23" width="${aW}" height="14" rx="4" fill="var(--lk-accent)" />
        <text x="${padL + chartW + 10}" y="34" fill="${deltaColor}" font-size="13" font-weight="700" font-family="var(--lk-font-mono)">${deltaLabel}</text>
      </g>`;
  });

  let grid = "";
  for (const pct of [0, 25, 50, 75, 100]) {
    const x = padL + Math.round((pct / 100) * chartW);
    grid += `
      <line x1="${x}" y1="${padT - 8}" x2="${x}" y2="${padT + rowH * 4 - 6}" stroke="var(--lk-line)" stroke-dasharray="3 3" />
      <text x="${x}" y="${padT + rowH * 4 + 12}" text-anchor="middle" fill="var(--lk-ink-faint)" font-size="10" font-family="var(--lk-font-mono)">${pct}</text>`;
  }

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="auto" role="img" aria-label="Before vs After Survival Score by Persona">
      ${grid}
      ${rows}
      <g transform="translate(${padL}, 6)">
        <rect x="0" y="0" width="12" height="8" rx="2" fill="var(--lk-ink-faint)" opacity="0.72" />
        <text x="18" y="8" fill="var(--lk-ink-muted)" font-size="11">v1 Baseline</text>
        <rect x="108" y="0" width="12" height="8" rx="2" fill="var(--lk-accent)" />
        <text x="126" y="8" fill="var(--lk-ink-muted)" font-size="11">v2 Surgically Repaired</text>
      </g>
    </svg>`;
}

function buildTrustTrajectorySvg(comparison) {
  const width = 760;
  const height = 220;
  const padL = 48;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const beats = comparison.before.perBeat;
  const n = beats.length;

  let bCum = 0;
  let aCum = 0;
  const bSeries = comparison.before.perBeat.map((b) => {
    bCum += b.sumTrustDelta;
    return bCum;
  });
  const aSeries = comparison.after.perBeat.map((b) => {
    aCum += b.sumTrustDelta;
    return aCum;
  });

  const allVals = [0, ...bSeries, ...aSeries];
  const minV = Math.min(-4, ...allVals) - 1;
  const maxV = Math.max(4, ...allVals) + 1;
  const span = Math.max(1, maxV - minV);

  const xOf = (i) => padL + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const yOf = (v) => padT + ((maxV - v) / span) * plotH;
  const toPath = (arr) =>
    arr.map((v, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(" ");

  const zeroY = yOf(0).toFixed(1);
  const xLabels = beats
    .map(
      (_, i) =>
        `<text x="${xOf(i).toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="var(--lk-ink-faint)" font-size="11" font-family="var(--lk-font-mono)">B${i + 1}</text>`,
    )
    .join("");
  const dots = [
    ...bSeries.map(
      (v, i) => `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="4" fill="var(--lk-danger)" />`,
    ),
    ...aSeries.map(
      (v, i) => `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="4.5" fill="var(--lk-ok)" />`,
    ),
  ].join("");

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="auto" role="img" aria-label="Cumulative Room Trust Trajectory v1 vs v2">
      <line x1="${padL}" y1="${zeroY}" x2="${width - padR}" y2="${zeroY}" stroke="var(--lk-line-strong)" stroke-dasharray="4 4" />
      <text x="${padL - 8}" y="${Number(zeroY) + 4}" text-anchor="end" fill="var(--lk-ink-faint)" font-size="11" font-family="var(--lk-font-mono)">0</text>
      <path d="${toPath(bSeries)}" fill="none" stroke="var(--lk-danger)" stroke-width="2.5" stroke-dasharray="6 4" />
      <path d="${toPath(aSeries)}" fill="none" stroke="var(--lk-ok)" stroke-width="3" />
      ${dots}
      ${xLabels}
      <g transform="translate(${padL}, 4)">
        <line x1="0" y1="6" x2="18" y2="6" stroke="var(--lk-danger)" stroke-width="2.5" stroke-dasharray="4 3" />
        <text x="24" y="10" fill="var(--lk-ink-muted)" font-size="11">v1 Cumulative Trust (${bSeries[bSeries.length - 1] >= 0 ? "+" : ""}${bSeries[bSeries.length - 1]})</text>
        <line x1="230" y1="6" x2="248" y2="6" stroke="var(--lk-ok)" stroke-width="3" />
        <text x="254" y="10" fill="var(--lk-ink-muted)" font-size="11">v2 Cumulative Trust (${aSeries[aSeries.length - 1] >= 0 ? "+" : ""}${aSeries[aSeries.length - 1]})</text>
      </g>
    </svg>`;
}

/**
 * Generates an offline, zero-CDN, Look-Kit-styled HTML report for Adversarial Room Stress-Testing.
 * Progressive-Disclosure default (`defaultView: "compact"`):
 *   - Leads immediately with Top 2-3 Surgical Split-Channel Repairs + Printable Q&A Battle Card.
 *   - Keeps the full 4-persona Attention & Trust Heat-Map, Beat Autopsy, and Before/After Delta
 *     inside an opt-in expandable section (or expanded immediately when `defaultView: "full"`).
 */
export function renderRedteamReportHtml({
  sim,
  story = null,
  simBefore = null,
  storyBefore = null,
  defaultView = "compact",
  defaultLook = "obsidian",
}) {
  const valPrimary = validateSimulation(sim, story);
  if (!valPrimary.ok) {
    throw new Error(`Invalid simulation:\n- ${valPrimary.errors.join("\n- ")}`);
  }
  if (simBefore) {
    const valBefore = validateSimulation(simBefore, storyBefore);
    if (!valBefore.ok) {
      throw new Error(`Invalid baseline simulation:\n- ${valBefore.errors.join("\n- ")}`);
    }
  }

  const lookId = VALID_LOOKS.includes(defaultLook) ? defaultLook : "obsidian";
  const look = LOOKS[lookId] || LOOKS.obsidian;
  const isDelta = Boolean(simBefore);
  const metrics = computeRoomMetrics(sim);
  const comparison = isDelta ? compareSimulations(simBefore, sim) : null;
  const bloatCheck =
    storyBefore && story
      ? checkZeroBloat(storyBefore, story, {
          v1Concepts: simBefore?.storyMetrics?.conceptCount ?? null,
          v2Concepts: sim?.storyMetrics?.conceptCount ?? null,
        })
      : null;

  const activeRepairs =
    (isDelta && Array.isArray(simBefore.top_structural_repairs) && simBefore.top_structural_repairs.length
      ? simBefore.top_structural_repairs
      : sim.top_structural_repairs) || [];

  const splitCheck = checkSplitChannelDefense(isDelta ? simBefore : sim);
  const themes = buildLookThemesObject();
  const fmtSigned = (n) => (n > 0 ? `+${n}` : `${n}`);
  const expandDeepDive = defaultView === "full";

  const payload = {
    isDelta,
    story,
    storyBefore,
    sim,
    simBefore,
    metrics,
    comparison,
    personaCatalog: PERSONA_CATALOG,
    personaOrder: PERSONA_IDS,
  };

  const title = story?.title || sim.storyTitle;
  const audience = story?.audience || sim.roomContext.roomSummary;

  const repairsHtml = activeRepairs.length
    ? activeRepairs
        .map((r) => {
          const spokenGuardrail = r?.split_channel?.spoken_guardrail ?? r?.spoken_guardrail;
          const visualGate = r?.split_channel?.visual_gate ?? r?.visual_channel;
          const qaOffload = r?.split_channel?.qa_offload_ids ?? r?.qa_offload_ids;
          return `<article class="repair-card">
        <div class="repair-head">
          <span class="pill accent">Repair #${escapeHtml(r.rank)} · ${escapeHtml(r.defect_type)}</span>
          <span class="mono faint">Beats: ${(r.target_beats || []).map(escapeHtml).join(", ")}</span>
        </div>
        <p class="repair-diag"><strong>Vulnerability:</strong> ${escapeHtml(r.diagnosis)}</p>
        <p class="repair-fix"><strong>Surgical fix:</strong> ${escapeHtml(r.surgical_fix)}</p>
        ${
          spokenGuardrail || visualGate || (Array.isArray(qaOffload) && qaOffload.length)
            ? `<div class="split-box">
          ${spokenGuardrail ? `<div><span class="pill ok">Speak aloud</span> ${escapeHtml(spokenGuardrail)}</div>` : ""}
          ${visualGate ? `<div><span class="pill warn">On visual</span> ${escapeHtml(visualGate)}</div>` : ""}
          ${Array.isArray(qaOffload) && qaOffload.length ? `<div><span class="pill accent">Q&amp;A offload</span> ${qaOffload.map(escapeHtml).join(", ")}</div>` : ""}
        </div>`
            : ""
        }
        <div class="faint">Protects: ${(r.personas_affected || []).map((pid) => PERSONA_CATALOG[pid]?.shortName || pid).join(", ")}</div>
      </article>`;
        })
        .join("\n      ")
    : `<p class="muted">No structural repairs required on this cut. Keep defenses ready on the Q&amp;A Battle Card below.</p>`;

  const deltaChartsHtml = comparison
    ? `<section class="sub-card" id="delta-section">
        <div class="section-head">
          <div>
            <div class="kicker"><span class="kicker-dot"></span><span>Before vs. After Delta</span></div>
            <h3>Resilience Delta Across All 4 Personas</h3>
          </div>
          ${
            bloatCheck
              ? `<span class="pill ${bloatCheck.ok ? "ok" : "danger"}">Zero-Bloat Gate: ${bloatCheck.ok ? "PASS" : "FAIL"} (${bloatCheck.metrics.v1Words}w → ${bloatCheck.metrics.v2Words}w, ${fmtSigned(bloatCheck.metrics.wordDelta)}w)</span>`
              : ""
          }
        </div>
        <div class="two-col">
          <div>${buildDeltaBarSvg(comparison)}</div>
          <div>${buildTrustTrajectorySvg(comparison)}</div>
        </div>
      </section>`
    : "";

  const o = metrics.overall;
  const oD = comparison?.overallDelta || null;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)} — Room Stress-Test &amp; Q&amp;A Battle Card</title>
<style>
  :root {
    --lk-bg: ${look.bg};
    --lk-bg-grad: ${look.bgGradient};
    --lk-surface: ${look.surface};
    --lk-surface-strong: ${look.surfaceStrong};
    --lk-surface-tint: ${look.surfaceTint};
    --lk-ink: ${look.ink};
    --lk-ink-muted: ${look.inkMuted};
    --lk-ink-faint: ${look.inkFaint};
    --lk-line: ${look.line};
    --lk-line-strong: ${look.lineStrong};
    --lk-accent: ${look.accent};
    --lk-accent-soft: ${look.accentSoft};
    --lk-accent-ink: ${look.accentInk};
    --lk-danger: ${look.danger};
    --lk-danger-soft: ${look.dangerSoft};
    --lk-warn: ${look.warn};
    --lk-warn-soft: ${look.warnSoft};
    --lk-ok: ${look.ok};
    --lk-ok-soft: ${look.okSoft};
    --lk-font-display: ${look.fontDisplay};
    --lk-font-body: ${look.fontBody};
    --lk-font-mono: ${look.fontMono};
    --lk-radius: ${look.radius};
    --lk-radius-sm: ${look.radiusSm};
    --lk-shadow: ${look.shadow};
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background: var(--lk-bg);
    background-image: var(--lk-bg-grad);
    background-attachment: fixed;
    color: var(--lk-ink);
    font-family: var(--lk-font-body);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .shell {
    max-width: 1280px;
    margin: 0 auto;
    padding: 30px 24px 72px;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }
  .topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--lk-line);
  }
  .kicker {
    font-family: var(--lk-font-mono);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--lk-ink-muted);
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .kicker-dot {
    width: 7px; height: 7px;
    border-radius: 999px;
    background: var(--lk-accent);
    display: inline-block;
  }
  h1 {
    font-family: var(--lk-font-display);
    font-size: clamp(26px, 3.8vw, 40px);
    line-height: 1.08;
    margin: 8px 0 6px;
  }
  h2 {
    font-family: var(--lk-font-display);
    font-size: 21px;
    margin: 4px 0 0;
  }
  h3 {
    font-family: var(--lk-font-display);
    font-size: 17px;
    margin: 4px 0 0;
  }
  .muted { color: var(--lk-ink-muted); font-size: 14px; }
  .faint { color: var(--lk-ink-faint); font-size: 12px; }
  .mono { font-family: var(--lk-font-mono); font-variant-numeric: tabular-nums; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .segmented {
    display: inline-flex;
    background: var(--lk-surface-strong);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius-sm);
    padding: 3px;
    gap: 2px;
  }
  .segmented button, .btn {
    appearance: none;
    border: 0;
    background: transparent;
    color: var(--lk-ink-muted);
    font-family: var(--lk-font-mono);
    font-size: 12px;
    font-weight: 600;
    padding: 6px 12px;
    border-radius: calc(var(--lk-radius-sm) - 2px);
    cursor: pointer;
  }
  .segmented button.active { background: var(--lk-accent); color: var(--lk-accent-ink); }
  .btn { background: var(--lk-surface-strong); border: 1px solid var(--lk-line); color: var(--lk-ink); }
  .epistemic-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    background: var(--lk-surface-tint);
    border: 1px solid var(--lk-line);
    border-left: 3px solid var(--lk-accent);
    border-radius: var(--lk-radius-sm);
    font-size: 13px;
    color: var(--lk-ink-muted);
  }
  .card, .sub-card {
    background: var(--lk-surface);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius);
    padding: 20px 22px;
    box-shadow: var(--lk-shadow);
  }
  .sub-card { margin-top: 18px; }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 14px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    border-radius: var(--lk-radius-sm);
    font-family: var(--lk-font-mono);
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .pill.ok { background: var(--lk-ok-soft); color: var(--lk-ok); }
  .pill.warn { background: var(--lk-warn-soft); color: var(--lk-warn); }
  .pill.danger { background: var(--lk-danger-soft); color: var(--lk-danger); }
  .pill.accent { background: var(--lk-accent-soft); color: var(--lk-accent); }
  .repair-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 14px;
  }
  .repair-card {
    background: var(--lk-surface-strong);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius-sm);
    padding: 15px 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .repair-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
  .repair-diag, .repair-fix { margin: 0; font-size: 13.5px; }
  .repair-fix { color: var(--lk-ok); }
  .split-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 8px;
    border-top: 1px dashed var(--lk-line);
    font-size: 12.5px;
  }
  .qa-filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .qa-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
    gap: 14px;
  }
  .qa-card {
    background: var(--lk-surface-strong);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius-sm);
    padding: 15px 17px;
    display: flex;
    flex-direction: column;
    gap: 9px;
    break-inside: avoid;
  }
  .qa-q { margin: 0; font-family: var(--lk-font-display); font-size: 15.5px; font-weight: 600; }
  .qa-answer-box {
    background: var(--lk-surface);
    border-left: 3px solid var(--lk-ok);
    padding: 9px 12px;
    border-radius: 4px;
    font-size: 13.5px;
  }
  .qa-proof-box {
    background: var(--lk-surface-tint);
    border: 1px dashed var(--lk-line-strong);
    padding: 8px 11px;
    border-radius: 4px;
    font-size: 12px;
    color: var(--lk-ink-muted);
  }
  details.deep-dive {
    background: var(--lk-surface);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius);
    padding: 16px 20px;
  }
  details.deep-dive > summary {
    cursor: pointer;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-family: var(--lk-font-display);
    font-size: 18px;
    font-weight: 700;
  }
  details.deep-dive > summary::-webkit-details-marker { display: none; }
  .kpi-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
    gap: 12px;
    margin-top: 16px;
  }
  .kpi {
    background: var(--lk-surface-strong);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius-sm);
    padding: 14px 16px;
  }
  .kpi-label {
    font-family: var(--lk-font-mono);
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    color: var(--lk-ink-faint);
  }
  .kpi-val {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-top: 6px;
    font-family: var(--lk-font-mono);
    font-size: 24px;
    font-weight: 700;
  }
  .heatmap-wrap { overflow-x: auto; margin-top: 12px; }
  table.heatmap { width: 100%; border-collapse: separate; border-spacing: 6px; min-width: 680px; }
  table.heatmap th {
    font-family: var(--lk-font-mono);
    font-size: 11px;
    text-transform: uppercase;
    color: var(--lk-ink-muted);
    text-align: left;
    padding: 6px 8px;
  }
  table.heatmap th.beat-col { text-align: center; cursor: pointer; }
  .persona-cell {
    width: 195px;
    padding: 9px 11px;
    background: var(--lk-surface-strong);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius-sm);
  }
  .hm-cell {
    cursor: pointer;
    border-radius: var(--lk-radius-sm);
    padding: 9px 7px;
    text-align: center;
    border: 1px solid var(--lk-line);
  }
  .hm-cell.selected { outline: 2px solid var(--lk-accent); outline-offset: 1px; }
  .hm-attn { font-family: var(--lk-font-mono); font-size: 17px; font-weight: 700; }
  .hm-trust { font-family: var(--lk-font-mono); font-size: 11px; }
  .hm-checkout {
    display: inline-block;
    margin-top: 3px;
    padding: 1px 5px;
    border-radius: 3px;
    font-family: var(--lk-font-mono);
    font-size: 9px;
    font-weight: 700;
    background: var(--lk-danger);
    color: #fff;
  }
  .autopsy-grid {
    display: grid;
    grid-template-columns: minmax(260px, 0.9fr) minmax(320px, 1.3fr);
    gap: 16px;
    margin-top: 12px;
  }
  .spoken-box, .mono-card {
    background: var(--lk-surface-strong);
    border: 1px solid var(--lk-line);
    border-radius: var(--lk-radius-sm);
    padding: 14px 16px;
  }
  .monologue-list { display: flex; flex-direction: column; gap: 10px; }
  .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
  @media (max-width: 860px) { .autopsy-grid { grid-template-columns: 1fr; } }
  @media print {
    body { background: #fff !important; color: #111 !important; }
    .topbar .controls, .epistemic-banner, details.deep-dive, .qa-filters { display: none !important; }
    .card { border: 0; box-shadow: none; padding: 0; background: #fff; }
    .qa-grid { grid-template-columns: 1fr 1fr; }
    .qa-card { background: #fff; border: 1px solid #333; color: #111; }
  }
</style>
</head>
<body>
<div class="shell">
  <header class="topbar">
    <div>
      <div class="kicker"><span class="kicker-dot"></span><span>StorySmith Red-Team · Progressive-Disclosure Room Stress-Test</span></div>
      <h1>${escapeHtml(title)}</h1>
      <div class="muted">${escapeHtml(audience)} · ${sim.beats.length} beats · Cut: ${escapeHtml(sim.storyCut)}</div>
    </div>
    <div class="controls">
      <div class="segmented" role="group" aria-label="Look-Kit theme" id="look-switcher">
        <button data-look="obsidian" class="${lookId === "obsidian" ? "active" : ""}">Obsidian</button>
        <button data-look="editorial" class="${lookId === "editorial" ? "active" : ""}">Editorial</button>
        <button data-look="swiss" class="${lookId === "swiss" ? "active" : ""}">Swiss</button>
        <button data-look="studio" class="${lookId === "studio" ? "active" : ""}">Studio</button>
      </div>
      <button class="btn" id="print-card-btn" type="button">Print Q&amp;A Battle Card</button>
    </div>
  </header>

  <div class="epistemic-banner">
    <div>
      <strong style="color:var(--lk-ink);">Epistemic boundary:</strong> All persona reactions are <em>simulated hypotheses</em>, never real listener evidence. Validate final persuasion with real listeners via <code>field/README.md</code>.
    </div>
    <span class="pill ${splitCheck.ok ? "ok" : "warn"}">Split-Channel Gate: ${splitCheck.ok ? "PASS" : "CHECK"} · ${activeRepairs.length} repairs · ${(sim.hardest_questions || []).length} Q&amp;As</span>
  </div>

  <!-- DEFAULT VIEW 1: TOP 2-3 SURGICAL REPAIRS -->
  <section class="card" id="repairs-section">
    <div class="section-head">
      <div>
        <div class="kicker"><span class="kicker-dot"></span><span>Default Compact View · Split-Channel Defense</span></div>
        <h2>Top ${activeRepairs.length} Surgical ${activeRepairs.length === 1 ? "Repair" : "Repairs"}</h2>
      </div>
      <span class="faint">Speak 1 headline guardrail aloud · put gates on visuals · offload secondary defenses to Q&amp;A</span>
    </div>
    <div class="repair-grid">
      ${repairsHtml}
    </div>
  </section>

  <!-- DEFAULT VIEW 2: PRINTABLE Q&A BATTLE CARD -->
  <section class="card" id="battle-card-section">
    <div class="section-head">
      <div>
        <div class="kicker"><span class="kicker-dot"></span><span>Presenter-Ready · Printable</span></div>
        <h2>Q&amp;A Battle Card — Toughest Room Questions</h2>
      </div>
      <span class="faint">Every counter-answer capped at ≤ ${MAX_QA_COUNTER_WORDS} words (~15s spoken).</span>
    </div>
    <div class="qa-filters" id="qa-filters"></div>
    <div class="qa-grid" id="qa-grid"></div>
  </section>

  <!-- OPT-IN DEEP DIVE: FULL 4-PERSONA HEAT-MAP, BEAT AUTOPSY & DELTA -->
  <details class="deep-dive" id="deep-dive-drawer"${expandDeepDive ? " open" : ""}>
    <summary>
      <span>Opt-In Deep Dive: 4-Persona Attention &amp; Trust Heat-Map, Beat Autopsy${isDelta ? " & Before/After Delta" : ""}</span>
      <span class="pill accent">Survival ${o.survivalScore}/100${oD ? ` (${fmtSigned(oD.survivalScoreDelta)})` : ""} · Click to expand/collapse</span>
    </summary>

    <div class="kpi-row">
      <div class="kpi">
        <div class="kpi-label">Room Survival Score</div>
        <div class="kpi-val"><span>${o.survivalScore}<span class="faint">/100</span></span>${oD ? `<span class="pill ${oD.survivalScoreDelta >= 0 ? "ok" : "danger"}">${fmtSigned(oD.survivalScoreDelta)}</span>` : ""}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Mean Room Attention</div>
        <div class="kpi-val"><span>${o.avgAttention.toFixed(1)}<span class="faint">/10</span></span>${oD ? `<span class="pill ${oD.avgAttentionDelta >= 0 ? "ok" : "danger"}">${fmtSigned(oD.avgAttentionDelta)}</span>` : ""}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Net Room Trust</div>
        <div class="kpi-val"><span>${fmtSigned(o.netTrust)}</span>${oD ? `<span class="pill ${oD.netTrustDelta >= 0 ? "ok" : "danger"}">${fmtSigned(oD.netTrustDelta)}</span>` : ""}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Checkout Risk Events</div>
        <div class="kpi-val"><span>${o.totalCheckoutEvents}</span>${oD ? `<span class="pill ${oD.checkoutEventsDelta <= 0 ? "ok" : "danger"}">${fmtSigned(oD.checkoutEventsDelta)}</span>` : ""}</div>
      </div>
    </div>

    <section class="sub-card" id="heatmap-section">
      <div class="section-head">
        <div>
          <div class="kicker"><span class="kicker-dot"></span><span>Beat-by-Beat Telemetry</span></div>
          <h3>4-Persona Attention &amp; Trust Heat-Map</h3>
        </div>
        ${
          isDelta
            ? `<div class="segmented" id="cut-switcher">
          <button data-cut="v1">v1 Baseline</button>
          <button data-cut="v2" class="active">v2 Repaired</button>
          <button data-cut="delta">Delta</button>
        </div>`
            : `<span class="faint">Click any beat or cell to inspect its unfiltered inner monologues below.</span>`
        }
      </div>
      <div class="heatmap-wrap" id="heatmap-container"></div>
    </section>

    <section class="sub-card" id="autopsy-section">
      <div class="section-head">
        <div>
          <div class="kicker"><span class="kicker-dot"></span><span>Clickable Beat Autopsy</span></div>
          <h3 id="autopsy-heading">Beat 1</h3>
        </div>
      </div>
      <div class="autopsy-grid">
        <div class="spoken-box" id="spoken-panel"></div>
        <div class="monologue-list" id="monologue-panel"></div>
      </div>
    </section>

    ${deltaChartsHtml}
  </details>
</div>

<script>
(function () {
  const DATA = ${safeJsonForScript(payload)};
  const THEMES = ${safeJsonForScript(themes)};
  let heatMode = DATA.isDelta ? "v2" : "primary";
  let selectedBeatIdx = 0;
  let focusedPersona = null;
  let qaFilter = "all";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function applyTheme(id) {
    const t = THEMES[id];
    if (!t) return;
    const r = document.documentElement.style;
    r.setProperty("--lk-bg", t.bg);
    r.setProperty("--lk-bg-grad", t.bgGradient);
    r.setProperty("--lk-surface", t.surface);
    r.setProperty("--lk-surface-strong", t.surfaceStrong);
    r.setProperty("--lk-surface-tint", t.surfaceTint);
    r.setProperty("--lk-ink", t.ink);
    r.setProperty("--lk-ink-muted", t.inkMuted);
    r.setProperty("--lk-ink-faint", t.inkFaint);
    r.setProperty("--lk-line", t.line);
    r.setProperty("--lk-line-strong", t.lineStrong);
    r.setProperty("--lk-accent", t.accent);
    r.setProperty("--lk-accent-soft", t.accentSoft);
    r.setProperty("--lk-accent-ink", t.accentInk);
    r.setProperty("--lk-danger", t.danger);
    r.setProperty("--lk-danger-soft", t.dangerSoft);
    r.setProperty("--lk-warn", t.warn);
    r.setProperty("--lk-warn-soft", t.warnSoft);
    r.setProperty("--lk-ok", t.ok);
    r.setProperty("--lk-ok-soft", t.okSoft);
    document.querySelectorAll("#look-switcher button").forEach((b) => {
      b.classList.toggle("active", b.dataset.look === id);
    });
  }

  function heatStyle(attn, checkout) {
    if (checkout || attn <= 4) return "background:var(--lk-danger-soft);color:var(--lk-danger);";
    if (attn <= 6) return "background:var(--lk-warn-soft);color:var(--lk-warn);";
    return "background:var(--lk-ok-soft);color:var(--lk-ok);";
  }

  function renderHeatmap() {
    const sim = heatMode === "v1" && DATA.simBefore ? DATA.simBefore : DATA.sim;
    const beats = sim.beats;
    let html = '<table class="heatmap"><thead><tr><th>Room Persona</th>';
    beats.forEach((b, idx) => {
      html += '<th class="beat-col" data-bidx="' + idx + '">B' + (idx + 1) + '<div class="faint">' + esc(b.chapter || b.beatId) + "</div></th>";
    });
    html += "<th>Net Trust</th></tr></thead><tbody>";

    DATA.personaOrder.forEach((pid) => {
      const p = DATA.personaCatalog[pid];
      html += "<tr>";
      html += '<td class="persona-cell"><strong>' + esc(p.name) + '</strong><div class="faint">' + esc(p.role) + "</div></td>";
      beats.forEach((b, idx) => {
        const isSel = idx === selectedBeatIdx && (!focusedPersona || focusedPersona === pid);
        if (heatMode === "delta" && DATA.simBefore) {
          const e1 = DATA.simBefore.beats[idx].evaluations.find((e) => e.personaId === pid);
          const e2 = DATA.sim.beats[idx].evaluations.find((e) => e.personaId === pid);
          const dA = e2.attention - e1.attention;
          const dT = e2.trust_delta - e1.trust_delta;
          const fmt = (n) => (n > 0 ? "+" + n : String(n));
          const style = dA + dT >= 2 ? "background:var(--lk-ok-soft);color:var(--lk-ok);" : dA + dT <= -1 ? "background:var(--lk-danger-soft);color:var(--lk-danger);" : "background:var(--lk-surface-strong);color:var(--lk-ink-muted);";
          html += '<td class="hm-cell ' + (isSel ? "selected" : "") + '" style="' + style + '" data-bidx="' + idx + '" data-pid="' + pid + '"><div class="hm-attn">' + fmt(dA) + '</div><div class="hm-trust">trust ' + fmt(dT) + "</div></td>";
        } else {
          const ev = b.evaluations.find((e) => e.personaId === pid);
          const tSign = ev.trust_delta > 0 ? "+" + ev.trust_delta : String(ev.trust_delta);
          html += '<td class="hm-cell ' + (isSel ? "selected" : "") + '" style="' + heatStyle(ev.attention, ev.checkout_risk) + '" data-bidx="' + idx + '" data-pid="' + pid + '"><div class="hm-attn">' + ev.attention + '<span style="font-size:11px;opacity:.7">/10</span></div><div class="hm-trust">trust ' + tSign + "</div>" + (ev.checkout_risk ? '<div class="hm-checkout">CHECKOUT</div>' : "") + "</td>";
        }
      });
      const m = heatMode === "v1" && DATA.comparison ? DATA.comparison.before.byPersona[pid] : DATA.metrics.byPersona[pid];
      const net = heatMode === "delta" && DATA.comparison ? DATA.comparison.personaDeltas[pid].netTrustDelta : m.netTrust;
      html += '<td class="mono" style="text-align:center;font-weight:700;">' + (net > 0 ? "+" + net : String(net)) + "</td></tr>";
    });
    html += "</tbody></table>";
    const el = document.getElementById("heatmap-container");
    el.innerHTML = html;
    el.querySelectorAll("[data-bidx]").forEach((node) => {
      node.addEventListener("click", () => {
        selectedBeatIdx = Number(node.dataset.bidx);
        focusedPersona = node.dataset.pid || null;
        renderHeatmap();
        renderAutopsy();
      });
    });
  }

  function renderAutopsy() {
    const sim = heatMode === "v1" && DATA.simBefore ? DATA.simBefore : DATA.sim;
    const beat = sim.beats[selectedBeatIdx] || sim.beats[0];
    document.getElementById("autopsy-heading").textContent =
      "Beat " + (selectedBeatIdx + 1) + " · " + (beat.chapter || beat.beatId);
    document.getElementById("spoken-panel").innerHTML =
      '<div class="kicker">Spoken Line (' + esc(beat.beatId) + ')</div><p style="font-size:17px;margin:8px 0 0;">“' + esc(beat.spoken) + '”</p>';

    document.getElementById("monologue-panel").innerHTML = DATA.personaOrder
      .map((pid) => {
        const p = DATA.personaCatalog[pid];
        const ev = beat.evaluations.find((e) => e.personaId === pid);
        const tSign = ev.trust_delta > 0 ? "+" + ev.trust_delta : String(ev.trust_delta);
        const border = ev.checkout_risk ? "border-left:4px solid var(--lk-danger);" : ev.trust_delta > 0 ? "border-left:4px solid var(--lk-ok);" : "";
        return (
          '<div class="mono-card" style="' + border + '">' +
          '<div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;"><strong>' + esc(p.name) + '</strong><span class="mono faint">Attn ' + ev.attention + '/10 · Trust ' + tSign + "</span></div>" +
          '<p style="margin:0;font-style:italic;font-size:13.5px;">“' + esc(ev.inner_monologue) + '”</p>' +
          (ev.objection_triggered ? '<div class="faint" style="margin-top:6px;color:var(--lk-warn);">Objection (' + esc(ev.defect_type || "general") + "): " + esc(ev.objection_triggered) + "</div>" : "") +
          "</div>"
        );
      })
      .join("");
  }

  function renderBattleCard() {
    const questions = DATA.sim.hardest_questions || [];
    const filterEl = document.getElementById("qa-filters");
    const buttons = [
      { id: "all", label: "All (" + questions.length + ")" },
      ...DATA.personaOrder.map((pid) => ({
        id: pid,
        label: DATA.personaCatalog[pid].shortName + " (" + questions.filter((q) => q.personaId === pid).length + ")",
      })),
    ];
    filterEl.innerHTML = buttons
      .map(
        (b) =>
          '<button class="btn" style="' + (qaFilter === b.id ? "border-color:var(--lk-accent);color:var(--lk-accent);" : "") + '" data-qfilter="' + b.id + '">' + esc(b.label) + "</button>",
      )
      .join("");
    filterEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        qaFilter = btn.dataset.qfilter;
        renderBattleCard();
      });
    });

    const filtered = qaFilter === "all" ? questions : questions.filter((q) => q.personaId === qaFilter);
    document.getElementById("qa-grid").innerHTML = filtered
      .map((q) => {
        const p = DATA.personaCatalog[q.personaId];
        const sevClass = q.severity === "critical" ? "danger" : q.severity === "high" ? "warn" : "accent";
        const words = String(q["15_second_counter_answer"] || "").trim().split(/\\s+/).filter(Boolean).length;
        return (
          '<article class="qa-card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<span class="pill ' + sevClass + '">' + esc(q.severity) + " · " + esc(p ? p.shortName : q.personaId) + "</span>" +
          '<span class="mono faint">' + esc(q.target_beat) + " · " + words + "w</span>" +
          "</div>" +
          '<h3 class="qa-q">“' + esc(q.question) + '”</h3>' +
          '<div class="qa-answer-box"><strong>15s counter:</strong> ' + esc(q["15_second_counter_answer"]) + "</div>" +
          '<div class="qa-proof-box"><strong>If pressed harder:</strong> ' + esc(q.if_pressed_harder_proof) + "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  document.querySelectorAll("#look-switcher button").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.look));
  });
  document.getElementById("print-card-btn").addEventListener("click", () => window.print());
  const cutSwitcher = document.getElementById("cut-switcher");
  if (cutSwitcher) {
    cutSwitcher.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        heatMode = btn.dataset.cut;
        cutSwitcher.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
        renderHeatmap();
        renderAutopsy();
      });
    });
  }

  renderBattleCard();
  renderHeatmap();
  renderAutopsy();
})();
</script>
</body>
</html>
`;
}

export function parseArgs(argv) {
  const opts = {
    sim: null,
    story: null,
    before: null,
    storyBefore: null,
    out: null,
    look: "obsidian",
    full: false,
    validateOnly: false,
    json: false,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--story") {
      opts.story = argv[++i];
    } else if (arg === "--before") {
      opts.before = argv[++i];
    } else if (arg === "--story-before") {
      opts.storyBefore = argv[++i];
    } else if (arg === "--out" || arg === "-o") {
      opts.out = argv[++i];
    } else if (arg === "--look" || arg === "--theme") {
      opts.look = argv[++i];
    } else if (arg === "--full") {
      opts.full = true;
    } else if (arg === "--validate-only") {
      opts.validateOnly = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  opts.sim = positional[0] || null;
  if (!VALID_LOOKS.includes(opts.look)) {
    throw new Error(
      `Invalid --look "${opts.look}". Expected one of: ${VALID_LOOKS.join(", ")}`,
    );
  }
  return opts;
}

export function printUsage() {
  console.log(`Usage: node field/redteam-report.mjs <redteam.json> [options]

Validate an Adversarial Room Stress-Test JSON payload (schema + Split-Channel Defense)
and render a zero-CDN Look-Kit offline HTML report. Defaults to a progressive-disclosure
compact view (Top 2-3 Surgical Repairs + Printable Q&A Battle Card) with an expandable
4-persona Attention & Trust Heat-Map & Beat Autopsy.

Options:
  --story <story.json>         Story JSON for 1:1 beat alignment & zero-bloat checks
  --before <redteam-v1.json>   Optional baseline simulation to enable Before/After Delta charts
  --story-before <v1.json>     Optional baseline story.json for checkZeroBloat gating
  --out <file.html>            Output HTML path (default: build/<name>/redteam-report.html)
  --look <theme>               Look-Kit theme (${VALID_LOOKS.join("|")}; default: obsidian)
  --full                       Expand the 4-persona Heat-Map & Beat Autopsy drawer by default
  --validate-only              Run schema + Split-Channel checks without writing HTML
  --json                       Print machine-readable validation & metrics summary
  -h, --help                   Show this help message`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.sim) {
    printUsage();
    if (!opts.help && !opts.sim) process.exitCode = 1;
    return;
  }

  const sim = JSON.parse(read(resolve(opts.sim)));
  const story = opts.story ? JSON.parse(read(resolve(opts.story))) : null;
  const simBefore = opts.before ? JSON.parse(read(resolve(opts.before))) : null;
  const storyBefore = opts.storyBefore ? JSON.parse(read(resolve(opts.storyBefore))) : null;

  const val = validateSimulation(sim, story);
  const split = checkSplitChannelDefense(simBefore || sim);
  const metrics = val.ok ? computeRoomMetrics(sim) : null;
  const bloat =
    storyBefore && story ? checkZeroBloat(storyBefore, story) : null;

  const ok = val.ok && split.ok && (!bloat || bloat.ok);
  if (opts.validateOnly || !ok) {
    const summary = { ok, validation: val, splitChannel: split, zeroBloat: bloat, metrics: metrics?.overall || null };
    if (opts.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(`Red-team validation: ${ok ? "PASS" : "FAIL"}`);
      for (const e of [...val.errors, ...split.errors, ...(bloat?.errors || [])]) {
        console.error(`  [error] ${e}`);
      }
      if (metrics) {
        console.log(
          `  Room Survival: ${metrics.overall.survivalScore}/100 · Mean Attention: ${metrics.overall.avgAttention}/10 · Net Trust: ${metrics.overall.netTrust} · Checkouts: ${metrics.overall.totalCheckoutEvents}`,
        );
      }
    }
    if (!ok) process.exitCode = 1;
    return;
  }

  const html = renderRedteamReportHtml({
    sim,
    story,
    simBefore,
    storyBefore,
    defaultView: opts.full ? "full" : "compact",
    defaultLook: opts.look,
  });

  const slug = slugify(story?.title || sim.storyTitle || basename(opts.sim, ".json"));
  const outPath = resolve(opts.out || join(REPO_ROOT, "build", slug, "redteam-report.html"));
  fs.mkdirSync(dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf8");

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          outPath,
          view: opts.full ? "full" : "compact",
          look: opts.look,
          metrics: metrics.overall,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`Red-team report written to ${outPath} (view: ${opts.full ? "full" : "compact"}, look: ${opts.look})`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
