#!/usr/bin/env node
/**
 * StorySmith Narrative Geometry & Causality Connector Linter (v4)
 *
 * Pure deterministic Node 18+ ESM analyzer (zero external dependencies).
 * Detects flat "and-then" status concatenation, verifies Pixar/Trey Parker
 * causal propulsion ("because of that / therefore / but") in western spines,
 * validates conflict-free Kishotenketsu (Ki -> Sho -> Ten -> Ketsu) geometry,
 * and supports the executive hybrid Kishotenketsu + Decisive Ketsu spine.
 *
 * Usage:
 *   node skills/story-architecture/scripts/check-causality.mjs --story <story.json> [--mode western|kishotenketsu|kishotenketsu-decisive|auto] [--strict] [--json]
 *   node skills/story-architecture/scripts/check-causality.mjs --self-test
 *   node skills/story-architecture/scripts/check-causality.mjs --help
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HELP = `Usage: node skills/story-architecture/scripts/check-causality.mjs [options] [story.json]

Audits beat-to-beat causal connectors ("and then" vs. "but / therefore" vs.
"Ki -> Sho -> Ten -> Ketsu") and narrative geometry for a StorySmith story.json.

Options:
  --story <path>                     Path to story.json (also accepted as positional arg)
  --mode <western|kishotenketsu|kishotenketsu-decisive|auto>
                                     Override story.spineMode (default: auto / story.spineMode;
                                     "conflict" is accepted as an alias for "western")
  --strict                           Treat warnings (including lexical Ketsu bridging) as errors
  --json                             Emit structured JSON report
  --self-test                        Run built-in deterministic verification suite
  --help, -h                         Show this help`;

// ---------------------------------------------------------------------------
// 1. Lexicons & Pattern Bank (Deterministic Signal Extraction)
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "then", "than", "that", "this",
  "these", "those", "is", "are", "was", "were", "be", "been", "being", "am",
  "to", "of", "in", "on", "at", "by", "for", "with", "about", "into", "through",
  "from", "up", "down", "out", "over", "under", "again", "further", "once",
  "here", "there", "when", "where", "why", "how", "all", "any", "both", "each",
  "few", "more", "most", "other", "some", "such", "no", "nor", "not", "only",
  "own", "same", "so", "too", "very", "can", "will", "just", "should", "now",
  "we", "our", "us", "they", "them", "their", "you", "your", "it", "its", "he",
  "she", "his", "her", "i", "my", "me", "who", "what", "which", "while", "do",
  "does", "did", "done", "has", "have", "had", "would", "could", "might", "may",
  "must", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "also", "still", "yet", "even", "much", "many", "every", "first",
  "second", "third", "last", "next", "new", "old", "big", "small", "make",
  "made", "makes", "take", "took", "get", "got", "give", "gave", "keep", "kept",
  "let", "see", "saw", "seen", "look", "looked", "looking", "show", "shows",
  "showed", "say", "said", "says", "tell", "told", "ask", "asked", "want",
  "need", "needed", "use", "used", "using", "work", "worked", "working", "way",
  "time", "year", "years", "month", "months", "week", "weeks", "day", "days",
  "quarter", "quarters", "team", "teams", "people", "thing", "things", "really",
  "actually", "already", "never", "always", "often", "sometimes", "well",
  "because", "therefore", "however", "instead", "although", "though", "despite",
  "after", "before", "during", "between", "across", "within", "without",
]);

const AND_THEN_PATTERNS = [
  { label: "additive opener", re: /^(?:next|also|additionally|furthermore|moreover|besides|in addition|moving on|on the next|another update|separately|following that|after that|then we|and then|lastly|finally,?\s+we\s+also)\b/i, weight: 2.5 },
  { label: "enumerated list", re: /^(?:first|second|third|fourth|fifth|item\s+\d+|point\s+\d+|update\s+\d+|part\s+\d+)\b[,:\s]/i, weight: 2.0 },
  { label: "additive mid-sentence", re: /\b(?:and then|in addition|also we|we also|on top of that|as well as|another thing|moving on to|next up|next we|followed by|meanwhile we also)\b/i, weight: 1.6 },
  { label: "chronological log", re: /\b(?:in q[1-4]|in january|in february|in march|in april|in may|in june|in july|in august|in september|in october|in november|in december|in sprint \d+|last month we|this month we|next quarter we)\b/i, weight: 1.1 },
];

const FLAT_EFFECT_PATTERNS = [
  /\b(?:report|list|enumerate|summarize|recap|cover|share\s+(?:the\s+)?(?:update|status|metrics|timeline|numbers)|walk\s+through|present\s+(?:the\s+)?(?:next|second|third|status|roadmap|timeline)|give\s+an?\s+update|provide\s+background)\b/i,
];

const BUT_PATTERNS = [
  { label: "adversative pivot", re: /(?:^|[.!?;]\s*)(?:but|however|yet|still|except|instead|only|unfortunately|ironically|the catch|the problem|what broke|here(?:'s| is) the (?:catch|problem|twist))\b/i, weight: 2.6 },
  { label: "mid-clause contrast", re: /\b(?:but|however|yet|despite|although|even though|rather than|instead of|whereas|contrary to|failed to|didn't move|did not move|barely budged|never moved|remained flat|still dropped|still fell|still stuck|backfired|stalled)\b/i, weight: 1.8 },
  { label: "explicit contradiction", re: /\b(?:not\s+[a-z]+\s*[—–-]\s*|assumed\s+.+?\s+actually|looks\s+like\s+.+?\s+really|promised\s+.+?\s+delivered)\b/i, weight: 1.7 },
  { label: "paratactic contrast", re: /\b(?:our\s+(?:report|dashboard|metric|metrics|chart|numbers?)\s+(?:says?|shows?|claims?)|on\s+paper)\b.{5,90}[.!?;]\s+[A-Z]/i, weight: 2.0 },
  { label: "cost/loss tension", re: /\b(?:costing|cost us|bleeding|losing|lost|wasting|wasted|burning|burned|broken|crisis|bottleneck|drain|failure|failing|risk|urgent|urgently|falling behind|erosion|collapse)\b/i, weight: 1.4 },
];

const THEREFORE_PATTERNS = [
  { label: "explicit causal marker", re: /(?:^|[.!?;]\s*)(?:therefore|consequently|as a result|that(?:'s| is) why|which means|this means|because of (?:this|that)|from this|given this|for that reason|so\s+(?!was\b|were\b|did\b|is\b|are\b|too\b)[a-z]+)\b/i, weight: 2.6 },
  { label: "causal linkage", re: /\b(?:therefore|consequently|because of that|because|since\b|caused by|driven by|leads to|led to|forces us|forced us|means we|explains why|that explains|proves that|which is why|so we (?:must|need|should|can|will|propose|stop|start|shift|build|fund))\b/i, weight: 1.9 },
  { label: "decisive action from cause", re: /\b(?:we must|we need to|approve|fund|commit|reallocate|mandate|cut|replace|ship|pilot|run a|let(?:'s| us)|the fix is|the move is|the plan is)\b/i, weight: 1.1 },
];

const CRISIS_VILLAIN_PATTERNS = [
  { label: "crisis framing", re: /\b(?:crisis|emergency|catastrophe|disaster|alarm bells?|red alert|burning platform|code red|bleeding|hemorrhaging|broken culture|reckoning)\b/i, weight: 2.2 },
  { label: "villain/battle framing", re: /\b(?:villain|enemy|battle|fight back|war on|combat|defeat|kill the|crush|blame|culprit|sabotag\w*|lazy|refuse to|failing us|unacceptable|costing us \$?\d+|wasting \$?\d+|cannot afford to lose)\b/i, weight: 2.0 },
  { label: "fear/ultimatum framing", re: /\b(?:if we don't act now|every week we wait|falling behind competitors|existential|ticking clock|before it's too late|act now or|must act immediately|deadline|mandate compliance)\b/i, weight: 1.8 },
];

const SHO_DEEPEN_PATTERNS = [
  { label: "deepening effort/detail", re: /\b(?:naturally|so we tried|in response|closer look|looking closer|digging deeper|over the next|month after month|week after week|earnest|rebuilt|redesigned|cleaned up|added|hosted|ran workshops|invested|even after|by all measures|every sensible fix)\b/i, weight: 1.8 },
  { label: "world elaboration", re: /\b(?:zoom in|drill down|on the ground|in practice|at first|meanwhile on the surface|looked healthy|checked every box|followed best practice)\b/i, weight: 1.4 },
];

const TEN_ORTHOGONAL_PATTERNS = [
  { label: "vantage shift", re: /\b(?:stepped outside|looked somewhere else|looked elsewhere|somewhere unexpected|another place|different place|different lens|different angle|different room|turned sideways|outside the|away from the|shifted our gaze|shift perspective|other end of|meanwhile,?\s+in|then someone noticed|what caught our eye|curious thing|strange thing|unexpectedly|surprisingly)\b/i, weight: 2.6 },
  { label: "reframe discovery", re: /\b(?:turns out|it turned out|revealed|weren't avoiding|wasn't apathy|wasn't laziness|wasn't broken|not because|far from|already doing|all along|hiding in plain sight|quietly|live|living|in the wild|actually happening)\b/i, weight: 2.0 },
  { label: "perspective contrast", re: /\b(?:not\s+.{3,40}\s*(?:—|–|;|\.\s+they|\.\s+it)|instead of looking at|when we stopped asking|what if the question|our\s+(?:report|dashboard|metric)\s+says)\b/i, weight: 1.7 },
];

const KETSU_RECONCILE_PATTERNS = [
  { label: "synthesis language", re: /\b(?:both|together|alongside|bridge|bridging|reconcil\w*|connect\w*|harvest\w*|marry|combin\w*|meet them where|stop fighting|work with|instead of forcing|same habit|one system|one flow|reframe|new lens|seen together|put (?:those|both|the two) together|both truths|neither .+ nor)\b/i, weight: 2.4 },
  { label: "quiet invitation", re: /\b(?:what if we|let(?:'s| us) try|worth testing|small experiment|six-week pilot|pilot|quietly|naturally|without forcing|without mandating|leaves us with one question|one question|one more question)\b/i, weight: 1.5 },
];

const KETSU_DECISION_PATTERNS = [
  { label: "explicit stop/fund trade", re: /\b(?:freeze|stop|pause|cut|reallocate|redirect|fund|approve|greenlight|authorize|sponsor|allocate|commit|budget|sign off|retire|sunset)\b/i, weight: 1.6 },
  { label: "explicit executive ask", re: /\b(?:the decision(?: today)? is|we ask|i(?:'m| am) asking|our recommendation is|approve (?:the|a|this)|fund (?:the|a|this)|freeze (?:the|a|this)|reallocate (?:the|a|this)|commit (?:to|two|three|\d+)|assign (?:an? )?owner|let(?:'s| us) (?:approve|fund|freeze|commit|reallocate|greenlight|launch|assign))\b/i, weight: 2.4 },
  { label: "bounded commitment", re: /\b(?:owner|headcount|cap at|exit criteria|kill[- ]?switch|go\/no-go|by (?:friday|monday|q[1-4]|end of (?:week|month|quarter))|\$?\d+[kmb]?\s+(?:budget|pilot|allocation|cap))\b/i, weight: 1.4 },
];

const KETSU_TENTATIVE_PATTERNS = [
  { label: "exploratory close", re: /\b(?:what if we|worth wondering|worth asking|one question to sit with|food for thought|something to think about|leaves us with one question|just a thought|maybe someday)\b/i, weight: 1.8 },
];

// ---------------------------------------------------------------------------
// 2. Text Normalization & Lexical Domain Helpers
// ---------------------------------------------------------------------------

function normalizeText(text) {
  return String(text || "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function stemToken(word) {
  let w = word.toLowerCase();
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ied")) w = w.slice(0, -3) + "y";
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es") && !w.endsWith("ses")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us")) w = w.slice(0, -1);
  return w;
}

export function extractContentTerms(text) {
  const cleaned = normalizeText(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ");
  const tokens = cleaned.split(/[\s-]+/).filter(Boolean);
  const terms = new Set();
  for (const raw of tokens) {
    const tok = raw.replace(/^'+|'+$/g, "");
    if (tok.length < 3) continue;
    if (/^\d+$/.test(tok)) continue;
    if (STOPWORDS.has(tok)) continue;
    const stemmed = stemToken(tok);
    if (stemmed.length >= 3 && !STOPWORDS.has(stemmed)) {
      terms.add(stemmed);
    }
  }
  return terms;
}

function jaccardSimilarity(setA, setB) {
  if (!setA.size && !setB.size) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function overlapStats(targetSet, referenceSet) {
  if (!referenceSet.size) return { count: 0, ratio: 0, matches: [] };
  const matches = [];
  for (const item of referenceSet) {
    if (targetSet.has(item)) matches.push(item);
  }
  return {
    count: matches.length,
    ratio: matches.length / referenceSet.size,
    matches,
  };
}

function scorePatterns(text, patterns) {
  const hits = [];
  let score = 0;
  for (const p of patterns) {
    const m = text.match(p.re);
    if (m) {
      score += p.weight;
      hits.push({ label: p.label, match: m[0].trim(), weight: p.weight });
    }
  }
  return { score, hits };
}

function beatTextBundle(beat) {
  return normalizeText([beat.chapter, beat.spoken, beat.effect, beat.cue].filter(Boolean).join(" "));
}

// ---------------------------------------------------------------------------
// 3. Spine Mode Normalization, Inference & Kishotenketsu Phase Mapping
// ---------------------------------------------------------------------------

export function normalizeSpineMode(raw) {
  if (!raw) return null;
  const s = String(raw)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (s === "auto") return "auto";
  if (["western", "conflict", "scqa", "pixar"].includes(s)) return "western";
  if (["kishotenketsu", "kisho"].includes(s)) return "kishotenketsu";
  if (["kishotenketsu-decisive", "kishotenketsu_decisive", "hybrid-kisho", "kisho-decisive", "decisive-kisho"].includes(s)) {
    return "kishotenketsu-decisive";
  }
  return null;
}

function isKishoFamily(spineMode) {
  return spineMode === "kishotenketsu" || spineMode === "kishotenketsu-decisive";
}

function normalizePhase(raw) {
  if (!raw) return null;
  const s = String(raw)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (/^(?:ki|起|setup|introduction|intro|world)$/.test(s) || /\bki\b|起/.test(s)) return "ki";
  if (/^(?:sho|承|develop|development|deepen|deepening)$/.test(s) || /\bsho\b|承/.test(s)) return "sho";
  if (/^(?:ten|転|twist|turn|orthogonal|shift)$/.test(s) || /\bten\b|転/.test(s)) return "ten";
  if (/^(?:ketsu|結|reconcile|reconciliation|synthesis|close|conclusion)$/.test(s) || /\bketsu\b|結/.test(s)) return "ketsu";
  return null;
}

export function inferSpineMode(story) {
  const declared = normalizeSpineMode(story?.spineMode);
  if (declared && declared !== "auto") {
    return { spineMode: declared, source: "declared" };
  }

  const beats = Array.isArray(story?.beats) ? story.beats : [];
  const metaText = normalizeText([
    story?.choice,
    story?.reason,
    ...(story?.routes || []).map((r) => `${r.id} ${r.opening} ${r.turn} ${r.close}`),
  ].join(" "));

  const declaredPhases = beats.map((b) => normalizePhase(b.phase || b.kishoPhase || b.chapter)).filter(Boolean);
  const uniquePhases = new Set(declaredPhases);
  if (uniquePhases.has("ki") && uniquePhases.has("ten")) {
    if (/decisive\s+ketsu|kishotenketsu-decisive|hybrid-kisho/i.test(metaText)) {
      return { spineMode: "kishotenketsu-decisive", source: "inferred-phases" };
    }
    return { spineMode: "kishotenketsu", source: "inferred-phases" };
  }

  if (/decisive\s+ketsu|kishotenketsu-decisive|hybrid-kisho/i.test(metaText)) {
    return { spineMode: "kishotenketsu-decisive", source: "inferred-metadata" };
  }
  if (/kish[oō]tenketsu|起承転結|conflict-free|orthogonal\s+(?:turn|shift|lens)/i.test(metaText)) {
    return { spineMode: "kishotenketsu", source: "inferred-metadata" };
  }

  // Heuristic comparison of orthogonal-turn + reconciliation vs crisis/villain signals
  const fullSpoken = beats.map((b) => normalizeText(b.spoken)).join(" ");
  const crisis = scorePatterns(fullSpoken, CRISIS_VILLAIN_PATTERNS).score;
  const ortho = scorePatterns(fullSpoken, TEN_ORTHOGONAL_PATTERNS).score;
  const reconcile = scorePatterns(fullSpoken, KETSU_RECONCILE_PATTERNS).score;
  if (beats.length >= 4 && crisis < 1.5 && ortho >= 2.5 && reconcile >= 2.0) {
    return { spineMode: "kishotenketsu", source: "inferred-signals" };
  }

  return { spineMode: "western", source: "inferred-default" };
}

function mapKishoPhases(beats) {
  const n = beats.length;
  const explicit = beats.map((b) => normalizePhase(b.phase || b.kishoPhase || b.chapter));
  const hasCompleteExplicit =
    explicit.includes("ki") &&
    explicit.includes("sho") &&
    explicit.includes("ten") &&
    explicit.includes("ketsu");

  if (hasCompleteExplicit) {
    const filled = [];
    let current = "ki";
    for (let i = 0; i < n; i++) {
      if (explicit[i]) current = explicit[i];
      filled.push(current);
    }
    return { phases: filled, source: "declared" };
  }

  if (n < 4) {
    const fallback = ["ki", "sho", "ten", "ketsu"].slice(0, n);
    return { phases: fallback, source: "positional-short" };
  }

  // Structural inference: beat 0 is Ki, last beat is Ketsu, find strongest orthogonal Ten among middle beats
  const kiTerms = extractContentTerms(beats[0].spoken);
  let bestTenIdx = Math.max(2, n - 2);
  let bestTenScore = -Infinity;

  for (let i = 2; i <= n - 2; i++) {
    const priorTerms = new Set(kiTerms);
    for (let j = 1; j < i; j++) {
      for (const t of extractContentTerms(beats[j].spoken)) priorTerms.add(t);
    }
    const currTerms = extractContentTerms(beats[i].spoken);
    const novelty = 1 - jaccardSimilarity(currTerms, priorTerms);
    const orthoSig = scorePatterns(beatTextBundle(beats[i]), TEN_ORTHOGONAL_PATTERNS).score;
    const phaseHint = normalizePhase(beats[i].phase || beats[i].kishoPhase || beats[i].chapter) === "ten" ? 3 : 0;
    const score = orthoSig + novelty * 2.5 + phaseHint;
    if (score > bestTenScore) {
      bestTenScore = score;
      bestTenIdx = i;
    }
  }

  const phases = beats.map((_, i) => {
    if (i === 0) return "ki";
    if (i < bestTenIdx) return "sho";
    if (i === bestTenIdx) return "ten";
    if (i === n - 1) return "ketsu";
    const recSig = scorePatterns(beats[i].spoken, KETSU_RECONCILE_PATTERNS).score;
    return recSig >= 2.0 ? "ketsu" : "ten";
  });

  return { phases, source: "inferred" };
}

// ---------------------------------------------------------------------------
// 4. Beat-to-Beat Transition Classifier
// ---------------------------------------------------------------------------

function analyzeTransition(prevBeat, currBeat, idx, story, context) {
  const spoken = normalizeText(currBeat.spoken);
  const effect = normalizeText(currBeat.effect || "");
  const chapter = normalizeText(currBeat.chapter || "");
  const prevTerms = extractContentTerms(`${prevBeat.spoken} ${prevBeat.visual || ""}`);
  const currTerms = extractContentTerms(`${currBeat.spoken} ${currBeat.visual || ""}`);

  const dependsOn = Array.isArray(currBeat.dependsOn) ? currBeat.dependsOn : [];
  const hasPrevDep = dependsOn.includes(prevBeat.id);
  const hasAnyDep = dependsOn.length > 0;

  const andThen = scorePatterns(spoken, AND_THEN_PATTERNS);
  const flatEffect = FLAT_EFFECT_PATTERNS.some((re) => re.test(effect));
  const but = scorePatterns(spoken, BUT_PATTERNS);
  const therefore = scorePatterns(spoken, THEREFORE_PATTERNS);
  const crisis = scorePatterns(spoken, CRISIS_VILLAIN_PATTERNS);
  const shoDeepen = scorePatterns(`${spoken} ${effect}`, SHO_DEEPEN_PATTERNS);
  const tenOrtho = scorePatterns(`${spoken} ${effect} ${chapter}`, TEN_ORTHOGONAL_PATTERNS);
  const ketsuRec = scorePatterns(`${spoken} ${effect}`, KETSU_RECONCILE_PATTERNS);

  const effectContrast = /\b(?:contrast|tension|contradict|challenge|break|expose|reveal|surprise|invert|shift|reframe|twist|undermine|complicate)\b/i.test(effect);
  const effectCausal = /\b(?:consequence|action|decide|commit|solve|reconcil|synthesiz|unify|propose|invite|pilot|close|land|resolve|fund|reallocate|approve)\b/i.test(effect);

  const priorUnion = context.priorTermsByIndex[idx] || prevTerms;
  const noveltyVsPrior = Number((1 - jaccardSimilarity(currTerms, priorUnion)).toFixed(3));
  const continuityVsPrev = Number(jaccardSimilarity(currTerms, prevTerms).toFixed(3));

  const scores = {
    AND_THEN:
      andThen.score +
      (flatEffect ? 1.6 : 0) +
      (!hasAnyDep ? 1.4 : 0),
    BUT:
      but.score +
      (effectContrast ? 0.9 : 0),
    THEREFORE:
      therefore.score +
      (hasPrevDep ? 0.5 : 0) +
      (effectCausal ? 0.8 : 0),
    DEEPEN:
      shoDeepen.score +
      (hasPrevDep ? 0.6 : 0) +
      (continuityVsPrev >= 0.08 && continuityVsPrev <= 0.65 ? 0.7 : 0),
    TURN_ORTHOGONAL:
      tenOrtho.score +
      (noveltyVsPrior >= 0.72 ? 1.5 : noveltyVsPrior >= 0.6 ? 0.7 : 0) -
      (crisis.score >= 2.0 ? 1.8 : 0),
    RECONCILE:
      ketsuRec.score +
      (hasAnyDep ? 0.5 : 0) +
      (effectCausal ? 0.7 : 0),
  };

  const kisho = isKishoFamily(context.spineMode);
  const phase = context.phases ? context.phases[idx] : null;
  let connector = "AND_THEN";

  const nonFlatPeak = Math.max(
    scores.BUT,
    scores.THEREFORE,
    kisho ? scores.DEEPEN : 0,
    kisho ? scores.TURN_ORTHOGONAL : 0,
    kisho ? scores.RECONCILE : 0,
  );

  if (scores.AND_THEN >= 2.5 && scores.AND_THEN >= nonFlatPeak + 0.5) {
    connector = "AND_THEN";
  } else if (kisho) {
    if (phase === "ten" && scores.TURN_ORTHOGONAL >= 2.2) {
      connector = "TURN_ORTHOGONAL";
    } else if (phase === "ketsu" && scores.RECONCILE >= 2.0) {
      connector = "RECONCILE";
    } else if (phase === "sho" && scores.DEEPEN >= 1.6 && scores.AND_THEN < 2.5) {
      connector = "DEEPEN";
    } else {
      const ranked = [
        ["TURN_ORTHOGONAL", scores.TURN_ORTHOGONAL],
        ["RECONCILE", scores.RECONCILE],
        ["DEEPEN", scores.DEEPEN],
        ["BUT", scores.BUT],
        ["THEREFORE", scores.THEREFORE],
        ["AND_THEN", scores.AND_THEN],
      ].sort((a, b) => b[1] - a[1]);
      connector = ranked[0][1] >= 1.5 ? ranked[0][0] : "AND_THEN";
    }
  } else {
    if (scores.BUT >= 1.8 && scores.BUT >= scores.THEREFORE && scores.BUT >= scores.AND_THEN) {
      connector = "BUT";
    } else if (scores.THEREFORE >= 1.8 && scores.THEREFORE >= scores.AND_THEN) {
      connector = "THEREFORE";
    } else if (scores.TURN_ORTHOGONAL >= 3.2 && scores.AND_THEN < 2.0) {
      connector = "TURN_ORTHOGONAL";
    } else if (scores.BUT >= 1.5 && scores.AND_THEN < 2.0) {
      connector = "BUT";
    } else if (scores.THEREFORE >= 1.5 && scores.AND_THEN < 2.0) {
      connector = "THEREFORE";
    } else {
      connector = "AND_THEN";
    }
  }

  return {
    index: idx,
    fromBeatId: prevBeat.id,
    toBeatId: currBeat.id,
    phase,
    connector,
    hasPrevDep,
    hasAnyDep,
    noveltyVsPrior,
    continuityVsPrev,
    pauseBefore: Number(prevBeat.pause || 0),
    crisisScore: Number(crisis.score.toFixed(2)),
    scores: Object.fromEntries(
      Object.entries(scores).map(([k, v]) => [k, Number(v.toFixed(2))]),
    ),
    evidence: {
      andThen: andThen.hits.map((h) => h.match),
      but: but.hits.map((h) => h.match),
      therefore: therefore.hits.map((h) => h.match),
      crisis: crisis.hits.map((h) => h.match),
      deepen: shoDeepen.hits.map((h) => h.match),
      orthogonal: tenOrtho.hits.map((h) => h.match),
      reconcile: ketsuRec.hits.map((h) => h.match),
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Spine Router Recommendation (Evidence Topology, Owner Presence, Mandate)
// ---------------------------------------------------------------------------

export function recommendSpine(story) {
  const text = normalizeText([
    story?.audience,
    story?.before,
    story?.after,
    story?.resistance,
    story?.success,
    story?.reason,
  ].join(" "));

  const decisionMandateSignals = [];
  const westernTensionSignals = [];
  const kishoEvidenceSignals = [];
  const ownerPresenceSignals = [];

  if (/\b(?:budget|turnaround|urgent|emergency|deadline|cut|reallocate|fund|approve|board|cfo|steering|decision|funding|cost|margin)\b/i.test(text)) {
    decisionMandateSignals.push("Explicit funding, budget reallocation, or time-bound decision mandate");
  }
  if (/\b(?:outage|breach|sla|competitor|competing|rival|blocker|external threat|compliance failure|crisis|risk)\b/i.test(text)) {
    westernTensionSignals.push("Acute external threat, breach, or competing resource friction");
  }
  if (/\b(?:research|insight|discover|postmortem|retrospective|architecture|habit|behavior|learning|pattern|mental model|reframe|orthogonal|surprise|field study)\b/i.test(text)) {
    kishoEvidenceSignals.push("Evidence topology is an orthogonal discovery, behavioral pattern, postmortem, or mental-model shift");
  }
  if (/\b(?:owner|owners|built it|defensive|blame|earnest|proud|trust|co-own|collaborat|consensus|staff|principal|platform team|engineering leadership|cross-team)\b/i.test(text)) {
    ownerPresenceSignals.push("Current system owners sit in the room and co-ownership matters");
  }

  const kishoScore = kishoEvidenceSignals.length + ownerPresenceSignals.length;
  const mandateScore = decisionMandateSignals.length;
  const tensionScore = westernTensionSignals.length;

  let recommended = "western";
  if (kishoScore > 0 && mandateScore > 0 && tensionScore === 0) {
    recommended = "kishotenketsu-decisive";
  } else if (kishoScore > 0 && mandateScore > 0 && kishoScore >= tensionScore) {
    recommended = "kishotenketsu-decisive";
  } else if (kishoScore > tensionScore && mandateScore === 0) {
    recommended = "kishotenketsu";
  } else {
    recommended = "western";
  }

  return {
    recommended,
    evidenceSignals: kishoEvidenceSignals,
    ownerPresenceSignals,
    decisionMandateSignals,
    westernTensionSignals,
  };
}

// ---------------------------------------------------------------------------
// 6. Full Story Audit Engine
// ---------------------------------------------------------------------------

export function auditCausality(story, options = {}) {
  if (!story || !Array.isArray(story.beats) || story.beats.length < 2) {
    throw Error("Story must contain at least 2 beats for causality analysis.");
  }

  const beats = story.beats;
  const inferred = inferSpineMode(story);
  let modeOverride = null;
  if (options.mode && options.mode !== "auto") {
    modeOverride = normalizeSpineMode(options.mode);
    if (!modeOverride || modeOverride === "auto") {
      throw Error(
        `Unknown --mode "${options.mode}". Expected western, kishotenketsu, kishotenketsu-decisive, or auto.`,
      );
    }
  }
  const spineMode = modeOverride || inferred.spineMode;
  const spineModeSource = modeOverride ? "cli-override" : inferred.source;
  const strict = Boolean(options.strict);

  const kisho = isKishoFamily(spineMode);
  const kishoMap = kisho ? mapKishoPhases(beats) : { phases: null, source: null };

  const priorTermsByIndex = [];
  const runningTerms = new Set();
  for (let i = 0; i < beats.length; i++) {
    priorTermsByIndex.push(new Set(runningTerms));
    for (const t of extractContentTerms(`${beats[i].spoken} ${beats[i].visual || ""}`)) {
      runningTerms.add(t);
    }
  }

  const transitions = [];
  for (let i = 1; i < beats.length; i++) {
    transitions.push(
      analyzeTransition(beats[i - 1], beats[i], i, story, {
        spineMode,
        phases: kishoMap.phases,
        priorTermsByIndex,
      }),
    );
  }

  const findings = [];
  const addFinding = (severity, rule, beatId, message) => {
    findings.push({ severity, rule, beatId: beatId || null, message });
  };

  // --- A. Universal Anti-"And-Then" Flat Chain Audit ---
  let flatCount = 0;
  let currentFlatRun = 0;
  let maxFlatRun = 0;
  let flatRunEndBeat = null;
  let missingDepCount = 0;

  for (const tr of transitions) {
    if (!tr.hasAnyDep) {
      missingDepCount++;
      addFinding(
        "warning",
        "missing-causal-dependency",
        tr.toBeatId,
        `Beat "${tr.toBeatId}" has empty dependsOn[]; declare which earlier beat it builds on or pivots from.`,
      );
    }
    if (tr.connector === "AND_THEN") {
      flatCount++;
      currentFlatRun++;
      if (currentFlatRun > maxFlatRun) {
        maxFlatRun = currentFlatRun;
        flatRunEndBeat = tr.toBeatId;
      }
    } else {
      currentFlatRun = 0;
    }
  }

  const flatRatio = transitions.length ? flatCount / transitions.length : 0;
  if (maxFlatRun >= 2 || flatRatio > 0.5) {
    addFinding(
      "error",
      "flat-and-then-chain",
      flatRunEndBeat,
      `Flat "and-then" status chain detected (${flatCount}/${transitions.length} transitions flat, longest consecutive flat run: ${maxFlatRun}). Replace additive chronology with causal pivots or an orthogonal turn.`,
    );
  } else if (flatCount > 0) {
    const firstFlat = transitions.find((t) => t.connector === "AND_THEN");
    addFinding(
      "warning",
      "isolated-and-then-link",
      firstFlat?.toBeatId,
      `Transition ${firstFlat?.fromBeatId} -> ${firstFlat?.toBeatId} reads like an additive "and-then" link without a clear causal or perspective shift.`,
    );
  }

  // --- B. Mode-Specific Geometry Checks ---
  let geometryDiagnostics = {};

  if (!kisho) {
    const butTransitions = transitions.filter((t) => t.connector === "BUT");
    const thereforeTransitions = transitions.filter((t) => t.connector === "THEREFORE");
    const totalCausal = butTransitions.length + thereforeTransitions.length;

    if (butTransitions.length === 0) {
      addFinding(
        "error",
        "western-missing-but",
        beats[Math.min(1, beats.length - 1)].id,
        `Western causal spine has 0 "BUT" tension/complication pivots. Add a genuine contradiction, obstacle, or stakes reversal.`,
      );
    }
    if (thereforeTransitions.length === 0) {
      addFinding(
        "error",
        "western-missing-therefore",
        beats[beats.length - 1].id,
        `Western causal spine has 0 "THEREFORE" causal consequences. Show what the complication forces the audience to decide or do.`,
      );
    }

    const earnedTurn = butTransitions.some((t) => t.index < beats.length - 1);
    if (butTransitions.length > 0 && !earnedTurn) {
      addFinding(
        "warning",
        "western-late-turning-point",
        butTransitions[0].toBeatId,
        `Only "BUT" complication occurs on the final beat with no room left for a "THEREFORE" consequence.`,
      );
    }

    const pivotTr = butTransitions[0];
    if (pivotTr && pivotTr.pauseBefore < 0.5 && Number(beats[pivotTr.index].pause || 0) < 0.5) {
      addFinding(
        "warning",
        "western-rushed-turn",
        pivotTr.toBeatId,
        `Turning point "${pivotTr.toBeatId}" has <0.5s pause before and after; add a deliberate beat of silence to let the tension land.`,
      );
    }

    geometryDiagnostics = {
      butCount: butTransitions.length,
      thereforeCount: thereforeTransitions.length,
      causalCoverageRatio: Number((totalCausal / transitions.length).toFixed(2)),
    };
  } else {
    const phases = kishoMap.phases;
    if (beats.length < 4) {
      addFinding(
        "error",
        "kisho-minimum-beats",
        null,
        `Kishotenketsu requires at least 4 beats (Ki, Sho, Ten, Ketsu); found ${beats.length}.`,
      );
    }

    const phaseIndices = { ki: [], sho: [], ten: [], ketsu: [] };
    phases.forEach((p, idx) => {
      if (phaseIndices[p]) phaseIndices[p].push(idx);
    });

    for (const requiredPhase of ["ki", "sho", "ten", "ketsu"]) {
      if (phaseIndices[requiredPhase].length === 0) {
        addFinding(
          "error",
          `kisho-missing-${requiredPhase}`,
          null,
          `Kishotenketsu spine is missing a "${requiredPhase.toUpperCase()}" beat.`,
        );
      }
    }

    const orderRank = { ki: 0, sho: 1, ten: 2, ketsu: 3 };
    for (let i = 1; i < phases.length; i++) {
      if (orderRank[phases[i]] < orderRank[phases[i - 1]]) {
        addFinding(
          "error",
          "kisho-phase-order",
          beats[i].id,
          `Beat "${beats[i].id}" (${phases[i]}) regresses behind earlier phase "${phases[i - 1]}". Expected Ki -> Sho -> Ten -> Ketsu progression.`,
        );
      }
    }

    const kiShoIndices = [...phaseIndices.ki, ...phaseIndices.sho];
    const kiShoTerms = new Set();
    for (const i of kiShoIndices) {
      for (const t of extractContentTerms(`${beats[i].spoken} ${beats[i].visual || ""}`)) {
        kiShoTerms.add(t);
      }
    }

    const tenTerms = new Set();
    const tenNovelTerms = new Set();
    let maxTenCrisis = 0;
    let maxTenOrthoScore = 0;
    let minTenNovelty = 1;

    for (const i of phaseIndices.ten) {
      const b = beats[i];
      const bundle = `${b.spoken} ${b.effect || ""} ${b.chapter || ""}`;
      const terms = extractContentTerms(`${b.spoken} ${b.visual || ""}`);
      for (const t of terms) {
        tenTerms.add(t);
        if (!kiShoTerms.has(t)) tenNovelTerms.add(t);
      }
      const crisisHit = scorePatterns(b.spoken, CRISIS_VILLAIN_PATTERNS);
      maxTenCrisis = Math.max(maxTenCrisis, crisisHit.score);
      const orthoHit = scorePatterns(bundle, TEN_ORTHOGONAL_PATTERNS);
      maxTenOrthoScore = Math.max(maxTenOrthoScore, orthoHit.score);
      const tr = transitions.find((x) => x.index === i);
      if (tr) minTenNovelty = Math.min(minTenNovelty, tr.noveltyVsPrior);

      if (crisisHit.score >= 2.0) {
        addFinding(
          "error",
          "kisho-ten-fake-crisis",
          b.id,
          `Ten beat "${b.id}" uses crisis/villain framing (${crisisHit.hits.map((h) => `"${h.match}"`).join(", ")}). Authentic Ten pivots via an unexpected orthogonal perspective, not manufactured conflict.`,
        );
      }

      const isLinearFlat = tr && tr.connector === "AND_THEN";
      if (isLinearFlat || (orthoHit.score < 1.7 && (tr ? tr.noveltyVsPrior < 0.72 : false))) {
        addFinding(
          "error",
          "kisho-ten-not-orthogonal",
          b.id,
          `Ten beat "${b.id}" fails to introduce a genuine orthogonal perspective shift (orthoSignal=${orthoHit.score.toFixed(1)}, novelty=${tr ? tr.noveltyVsPrior : 0}). Avoid continuing the same linear list from Sho.`,
        );
      }
    }

    for (const i of phaseIndices.sho) {
      const tr = transitions.find((x) => x.index === i);
      if (tr && tr.connector === "AND_THEN" && tr.scores.DEEPEN < 1.5) {
        addFinding(
          "warning",
          "kisho-sho-flat",
          beats[i].id,
          `Sho beat "${beats[i].id}" reads like a flat list item instead of deepening the world introduced in Ki.`,
        );
      }
    }

    const ketsuTerms = new Set();
    let ketsuReconcileScore = 0;
    let ketsuCrisisScore = 0;
    let ketsuDecisionScore = 0;
    let ketsuTentativeScore = 0;
    let ketsuLinksTen = false;
    const tenIdSet = new Set(phaseIndices.ten.map((i) => beats[i].id));

    for (const i of phaseIndices.ketsu) {
      const b = beats[i];
      for (const t of extractContentTerms(`${b.spoken} ${b.visual || ""}`)) {
        ketsuTerms.add(t);
      }
      const ketsuBundle = `${b.spoken} ${b.effect || ""}`;
      ketsuReconcileScore += scorePatterns(ketsuBundle, KETSU_RECONCILE_PATTERNS).score;
      ketsuDecisionScore += scorePatterns(ketsuBundle, KETSU_DECISION_PATTERNS).score;
      ketsuTentativeScore += scorePatterns(b.spoken, KETSU_TENTATIVE_PATTERNS).score;
      const crisisHit = scorePatterns(b.spoken, CRISIS_VILLAIN_PATTERNS);
      ketsuCrisisScore = Math.max(ketsuCrisisScore, crisisHit.score);
      if (Array.isArray(b.dependsOn) && b.dependsOn.some((id) => tenIdSet.has(id))) {
        ketsuLinksTen = true;
      }
      if (crisisHit.score >= 2.0) {
        addFinding(
          "error",
          "kisho-ketsu-forced-drama",
          b.id,
          `Ketsu beat "${b.id}" resorts to crisis/villain urgency (${crisisHit.hits.map((h) => `"${h.match}"`).join(", ")}) instead of conflict-free reconciliation.`,
        );
      }
    }

    const kiShoBridge = overlapStats(ketsuTerms, kiShoTerms);
    const tenBridge = overlapStats(ketsuTerms, tenNovelTerms.size ? tenNovelTerms : tenTerms);

    if (phaseIndices.ketsu.length > 0) {
      const ketsuBeatId = beats[phaseIndices.ketsu[0]].id;
      if (kiShoBridge.count < 1 || tenBridge.count < 1) {
        // Warn by default so natural spoken pronoun coreference does not false-fail; error on --strict.
        addFinding(
          strict ? "error" : "warning",
          "kisho-ketsu-unreconciled",
          ketsuBeatId,
          `Ketsu beat "${ketsuBeatId}" does not lexically bridge both Ki/Sho and Ten domains (Ki/Sho overlap: ${kiShoBridge.count} [${kiShoBridge.matches.slice(0, 4).join(", ")}], Ten overlap: ${tenBridge.count} [${tenBridge.matches.slice(0, 4).join(", ")}]). If relying on pronoun coreference, consider naming both domains aloud for recall.`,
        );
      } else if (ketsuReconcileScore < 1.5) {
        addFinding(
          "warning",
          "kisho-ketsu-weak-synthesis",
          ketsuBeatId,
          `Ketsu beat "${ketsuBeatId}" touches both domains but lacks explicit synthesis/reframing language uniting Ki+Sho and Ten into one new lens.`,
        );
      }

      if (spineMode === "kishotenketsu-decisive" && ketsuDecisionScore < 2.0) {
        const tentativeNote =
          ketsuTentativeScore > 0
            ? " (detected exploratory/tentative close instead of a stop/fund or action gate)"
            : "";
        addFinding(
          "error",
          "kisho-ketsu-missing-decision",
          ketsuBeatId,
          `Ketsu beat "${ketsuBeatId}" lacks an explicit decision, budget/resource trade, or actionable ask required by "kishotenketsu-decisive"${tentativeNote}.`,
        );
      }

      if (phaseIndices.ten.length > 0 && !ketsuLinksTen) {
        addFinding(
          "warning",
          "kisho-ketsu-missing-ten-dep",
          ketsuBeatId,
          `Ketsu beat "${ketsuBeatId}" does not list a Ten beat in dependsOn[].`,
        );
      }
    }

    const firstTenIdx = phaseIndices.ten[0];
    if (firstTenIdx !== undefined) {
      const beforePause = firstTenIdx > 0 ? Number(beats[firstTenIdx - 1].pause || 0) : 0;
      const tenPause = Number(beats[firstTenIdx].pause || 0);
      if (beforePause < 0.8 && tenPause < 0.8) {
        addFinding(
          "warning",
          "kisho-rushed-ten",
          beats[firstTenIdx].id,
          `Ten beat "${beats[firstTenIdx].id}" lacks a deliberate breath (>= 0.8s pause) before or after the perspective shift.`,
        );
      }
    }

    geometryDiagnostics = {
      phaseMappingSource: kishoMap.source,
      phases: beats.map((b, i) => ({ beatId: b.id, phase: phases[i] })),
      tenNovelty: Number(minTenNovelty.toFixed(3)),
      tenOrthogonalSignal: Number(maxTenOrthoScore.toFixed(2)),
      tenCrisisSignal: Number(maxTenCrisis.toFixed(2)),
      ketsuReconciliation: {
        kiShoTermsMatched: kiShoBridge.matches.slice(0, 8),
        tenTermsMatched: tenBridge.matches.slice(0, 8),
        synthesisSignal: Number(ketsuReconcileScore.toFixed(2)),
        decisionSignal: Number(ketsuDecisionScore.toFixed(2)),
        hasExplicitDecision: ketsuDecisionScore >= 2.0,
        crisisSignal: Number(ketsuCrisisScore.toFixed(2)),
      },
    };
  }

  // --- C. Composite Causality / Geometry Score (0–100) ---
  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");

  let score = 100;
  score -= Math.round(flatRatio * 55);
  score -= errors.length * 18;
  score -= warnings.length * 6;
  if (kisho && geometryDiagnostics.ketsuReconciliation) {
    const k = geometryDiagnostics.ketsuReconciliation;
    if (k.kiShoTermsMatched.length >= 2 && k.tenTermsMatched.length >= 2 && k.synthesisSignal >= 2.0) {
      score += 4;
    }
  }
  if (!kisho && geometryDiagnostics.butCount >= 1 && geometryDiagnostics.thereforeCount >= 1 && flatCount === 0) {
    score += 4;
  }
  score = Math.max(0, Math.min(100, score));

  const ok = errors.length === 0 && (!strict || warnings.length === 0);

  return {
    title: story.title || "Untitled",
    spineMode,
    spineModeSource,
    ok,
    strict,
    score,
    beatCount: beats.length,
    transitionCount: transitions.length,
    flatTransitionCount: flatCount,
    flatTransitionRatio: Number(flatRatio.toFixed(2)),
    maxFlatChain: maxFlatRun,
    missingDependencyCount: missingDepCount,
    errorCount: errors.length,
    warningCount: warnings.length,
    routerHint: recommendSpine(story),
    geometry: geometryDiagnostics,
    transitions,
    findings,
  };
}

// ---------------------------------------------------------------------------
// 7. Human-Readable Report Formatter
// ---------------------------------------------------------------------------

export function formatCausalityReport(result) {
  const status = result.ok ? "PASS" : "FAIL";
  const lines = [
    `[${status}] ${result.title} — spine: ${result.spineMode} (${result.spineModeSource}) · score: ${result.score}/100 · flat links: ${result.flatTransitionCount}/${result.transitionCount} (max chain ${result.maxFlatChain}) · ${result.errorCount} errors, ${result.warningCount} warnings`,
    "  Transitions:",
  ];
  for (const tr of result.transitions) {
    const phaseTag = tr.phase ? ` [${tr.phase.toUpperCase()}]` : "";
    const depTag = tr.hasAnyDep ? "" : " (no dependsOn)";
    lines.push(
      `    ${tr.fromBeatId} -> ${tr.toBeatId}${phaseTag}: ${tr.connector} (novelty=${tr.noveltyVsPrior}, crisis=${tr.crisisScore})${depTag}`,
    );
  }
  if (isKishoFamily(result.spineMode) && result.geometry?.ketsuReconciliation) {
    const kr = result.geometry.ketsuReconciliation;
    const decPart =
      result.spineMode === "kishotenketsu-decisive"
        ? `, decision=${kr.decisionSignal}`
        : "";
    lines.push(
      `  Ketsu Bridge: Ki/Sho=[${kr.kiShoTermsMatched.join(", ")}] + Ten=[${kr.tenTermsMatched.join(", ")}] (synthesis=${kr.synthesisSignal}${decPart})`,
    );
  }
  if (result.findings.length > 0) {
    lines.push("  Findings:");
    for (const f of result.findings) {
      const tag = f.severity === "error" ? "ERROR" : "WARN";
      const loc = f.beatId ? ` [${f.beatId}]` : "";
      lines.push(`    ${tag}${loc} (${f.rule}): ${f.message}`);
    }
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 8. Deterministic Built-In Self-Test Suite (--self-test)
// ---------------------------------------------------------------------------

function makeFixture(title, spineMode, beats, extra = {}) {
  return {
    version: 1,
    approved: false,
    title,
    spineMode,
    audience: extra.audience || "Engineering leadership",
    before: extra.before || "We should keep updating the static portal.",
    after: extra.after || "Harvest working examples directly from live pull requests.",
    resistance: extra.resistance || "We invested heavily in the wiki portal.",
    success: extra.success || "Team approves a lightweight PR-example pilot.",
    targetSeconds: 90,
    choice: "main",
    reason: "Test fixture",
    routes: [{ id: "main", opening: "Start", turn: "Turn", close: "Close", tradeoff: "Tradeoff" }],
    sources: [],
    open: [],
    beats,
  };
}

export function runSelfTest() {
  const results = [];
  const checkCase = (name, fn) => {
    try {
      fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
    }
  };

  // Fixture 1: Flat "And-Then" Status Deck -> MUST FAIL (0/100)
  const flatDeck = makeFixture("Q3 Status Deck", "western", [
    {
      id: "b1", chapter: "Q1 Update", cue: "Q1", visual: "Q1 metrics", delivery: "Steady",
      effect: "Report status for Q1", pause: 0.5, dependsOn: [], sources: [],
      spoken: "First, in Q1 we migrated four hundred pages into the internal docs portal and launched a new search index.",
    },
    {
      id: "b2", chapter: "Q2 Update", cue: "Q2", visual: "Q2 metrics", delivery: "Steady",
      effect: "Share update for Q2", pause: 0.5, dependsOn: [], sources: [],
      spoken: "Next, in Q2 we also ran three documentation sprints and added fresh templates across six product squads.",
    },
    {
      id: "b3", chapter: "Q3 Update", cue: "Q3", visual: "Q3 metrics", delivery: "Steady",
      effect: "Summarize Q3 timeline", pause: 0.5, dependsOn: [], sources: [],
      spoken: "Additionally, in Q3 we reviewed the portal dashboards and noted that senior engineer page views were low.",
    },
    {
      id: "b4", chapter: "Q4 Roadmap", cue: "Q4", visual: "Q4 roadmap", delivery: "Steady",
      effect: "Present Q4 roadmap", pause: 0.5, dependsOn: [], sources: [],
      spoken: "Finally, we also plan to collect feedback in Q4 and update the portal taxonomy for next year.",
    },
  ]);

  checkCase("1. Detects flat 'and-then' status deck as FAIL (0/100)", () => {
    const r = auditCausality(flatDeck);
    if (r.ok) throw Error("Expected flat status deck to fail");
    if (!r.findings.some((f) => f.rule === "flat-and-then-chain")) {
      throw Error("Missing flat-and-then-chain error");
    }
    if (r.flatTransitionCount < 3) {
      throw Error(`Expected >= 3 flat transitions, got ${r.flatTransitionCount}`);
    }
    if (r.score !== 0) {
      throw Error(`Expected 0/100 for completely flat deck, got ${r.score}`);
    }
  });

  // Fixture 2: Sharp Western / Pixar Story -> MUST PASS
  const westernStory = makeFixture("Stop the Onboarding Drain", "western", [
    {
      id: "c1", chapter: "The Investment", cue: "Portal launch", visual: "Portal stats", delivery: "Direct",
      effect: "Establish shared baseline investment", pause: 0.8, dependsOn: [], sources: [],
      spoken: "We spent two quarters rebuilding our internal docs portal so engineers could self-serve architecture answers.",
    },
    {
      id: "c2", chapter: "The Complication", cue: "Usage collapse", visual: "Drop chart", delivery: "Firm",
      effect: "Expose contradiction and rising cost", pause: 1.0, dependsOn: ["c1"], sources: [],
      spoken: "But portal usage among senior engineers dropped sixty percent, and our support queue is bleeding eighteen hours a week on repeat setup questions.",
    },
    {
      id: "c3", chapter: "The Root Bottleneck", cue: "Stale pages", visual: "Diff vs wiki", delivery: "Crisp",
      effect: "Challenge assumption with mechanism", pause: 0.9, dependsOn: ["c2"], sources: [],
      spoken: "However, the failure isn't search latency—static wiki pages go stale within days while engineers keep answering the real edge cases inside pull-request reviews.",
    },
    {
      id: "c4", chapter: "The Decision", cue: "Reallocate budget", visual: "Pilot plan", delivery: "Decisive",
      effect: "Force clear funding decision from cause", pause: 1.2, dependsOn: ["c3"], sources: [],
      spoken: "Therefore, we must freeze the wiki redesign and fund a six-week pilot that extracts verified code examples straight from merged pull requests.",
    },
  ]);

  checkCase("2. Validates sharp Western causal (BUT / THEREFORE) story as PASS", () => {
    const r = auditCausality(westernStory, { strict: true });
    if (!r.ok) throw Error(`Expected western story to pass strict mode: ${formatCausalityReport(r)}`);
    if (r.geometry.butCount < 1 || r.geometry.thereforeCount < 1) {
      throw Error(`Expected >=1 BUT and >=1 THEREFORE, got ${JSON.stringify(r.geometry)}`);
    }
    if (r.flatTransitionCount !== 0) {
      throw Error(`Expected 0 flat links, got ${r.flatTransitionCount}`);
    }
  });

  // Fixture 3: Authentic Kishotenketsu Story -> MUST PASS
  const kishoStory = makeFixture("Where Knowledge Actually Lives", "kishotenketsu", [
    {
      id: "k1", phase: "ki", chapter: "Ki — The Quiet Portal", cue: "Portal metrics", visual: "Portal map", delivery: "Calm",
      effect: "Establish familiar baseline cleanly", pause: 0.8, dependsOn: [], sources: [],
      spoken: "Last year our platform group built a clean internal docs portal with four hundred architecture guides and instant search.",
    },
    {
      id: "k2", phase: "sho", chapter: "Sho — Earnest Craft", cue: "Three fixes", visual: "Template cards", delivery: "Warm",
      effect: "Deepen the team's earnest work without blame", pause: 1.0, dependsOn: ["k1"], sources: [],
      spoken: "Over the next two quarters we ran documentation sprints, simplified templates, and paired with squad leads—yet weekly visits from senior engineers stayed flat.",
    },
    {
      id: "k3", phase: "ten", chapter: "Ten — Across the Hall", cue: "PR diffs", visual: "Live PR thread", delivery: "Curious",
      effect: "Shift to an unexpected orthogonal vantage point", pause: 1.2, dependsOn: ["k2"], sources: [],
      spoken: "Then someone stepped outside the portal and read two hundred support threads and pull-request reviews. Turns out senior engineers were teaching constantly—just by pasting live diff examples straight inside code review.",
    },
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — One Living Bridge", cue: "Harvest PRs", visual: "Bridge diagram", delivery: "Unhurried",
      effect: "Reconcile portal and live diffs into a quiet new lens", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: [],
      spoken: "Seen together, both truths point to one quiet move: stop forcing wiki rewrites and connect the docs portal directly to living pull-request diff examples through a six-week pilot.",
    },
  ]);

  checkCase("3. Validates authentic Kishotenketsu (Ki->Sho->Ten->Ketsu) story as PASS", () => {
    const r = auditCausality(kishoStory, { strict: true });
    if (!r.ok) throw Error(`Expected Kishotenketsu story to pass strict mode: ${formatCausalityReport(r)}`);
    if (r.geometry.ketsuReconciliation.kiShoTermsMatched.length < 1 || r.geometry.ketsuReconciliation.tenTermsMatched.length < 1) {
      throw Error("Expected Ketsu to bridge both Ki/Sho and Ten terms");
    }
    if (r.score < 85) {
      throw Error(`Expected high score (>=85), got ${r.score}`);
    }
  });

  // Fixture 4: Fake Crisis Masquerading as Kishotenketsu -> MUST FAIL
  const fakeCrisisKisho = makeFixture("Fake Kisho Crisis", "kishotenketsu", [
    { ...kishoStory.beats[0] },
    { ...kishoStory.beats[1] },
    {
      id: "k3", phase: "ten", chapter: "Ten — The Crisis", cue: "Crisis", visual: "Red alert", delivery: "Urgent",
      effect: "Create alarm", pause: 1.0, dependsOn: ["k2"], sources: [],
      spoken: "This is an existential crisis and a burning platform—our broken culture is hemorrhaging money and we must fight back against the enemy of stale wikis.",
    },
    { ...kishoStory.beats[3] },
  ]);

  checkCase("4. Rejects manufactured crisis/villain masquerading as Kishotenketsu Ten", () => {
    const r = auditCausality(fakeCrisisKisho);
    if (r.ok) throw Error("Expected fake-crisis Kishotenketsu to fail");
    if (!r.findings.some((f) => f.rule === "kisho-ten-fake-crisis")) {
      throw Error("Missing kisho-ten-fake-crisis error");
    }
  });

  // Fixture 5: Linear Ten + Unreconciled Ketsu -> MUST FAIL
  const brokenKisho = makeFixture("Broken Kisho", "kishotenketsu", [
    { ...kishoStory.beats[0] },
    { ...kishoStory.beats[1] },
    {
      id: "k3", phase: "ten", chapter: "Ten — More Portal Stats", cue: "More stats", visual: "Same chart", delivery: "Flat",
      effect: "Report additional portal numbers", pause: 0.4, dependsOn: ["k2"], sources: [],
      spoken: "Next, we also checked the internal docs portal search index and counted four hundred architecture guides again.",
    },
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — Unrelated Ending", cue: "Budget", visual: "Calendar", delivery: "Flat",
      effect: "Close meeting", pause: 0.4, dependsOn: ["k1"], sources: [],
      spoken: "Let us schedule an offsite workshop next autumn to discuss quarterly career ladders and hiring panels.",
    },
  ]);

  checkCase("5. Rejects linear-bullet Ten and flags unreconciled Ketsu", () => {
    const r = auditCausality(brokenKisho);
    if (r.ok) throw Error("Expected broken Kishotenketsu to fail");
    if (!r.findings.some((f) => f.rule === "kisho-ten-not-orthogonal")) {
      throw Error("Missing kisho-ten-not-orthogonal error");
    }
    if (!r.findings.some((f) => f.rule === "kisho-ketsu-unreconciled")) {
      throw Error("Missing kisho-ketsu-unreconciled finding");
    }
  });

  // Fixture 6: Auto-inference without declared spineMode
  const undeclaredKisho = {
    ...kishoStory,
    spineMode: undefined,
    beats: kishoStory.beats.map(({ phase, ...rest }) => ({
      ...rest,
      chapter: rest.chapter.replace(/^(Ki|Sho|Ten|Ketsu)\s*[—-]\s*/i, ""),
    })),
  };
  checkCase("6. Auto-infers undeclared Kishotenketsu spine from orthogonal + synthesis signals", () => {
    const r = auditCausality(undeclaredKisho);
    if (r.spineMode !== "kishotenketsu") {
      throw Error(`Expected auto-inferred kishotenketsu, got ${r.spineMode} (${r.spineModeSource})`);
    }
    if (!r.ok) {
      throw Error(`Expected auto-inferred Kishotenketsu to pass: ${formatCausalityReport(r)}`);
    }
  });

  // Fixture 7: Paratactic juxtaposition (subtle spoken contrast without literal "but")
  const paratacticStory = makeFixture("Three Calls Parataxis", "western", [
    {
      id: "p1", chapter: "Three calls", cue: "Fast answers", visual: "Three green marks", delivery: "Calm",
      effect: "Let speed sound like success", pause: 1.0, dependsOn: [], sources: [],
      spoken: "On Tuesday we answered three support calls in under a minute each.",
    },
    {
      id: "p2", chapter: "The afternoon", cue: "Customer view", visual: "Red phone", delivery: "Pause",
      effect: "Shift perspective to the customer contrast", pause: 1.2, dependsOn: ["p1"], sources: [],
      spoken: "Our report says we spent less than three minutes on Nora's problem. Nora spent all afternoon.",
    },
    {
      id: "p3", chapter: "The question", cue: "Listen", visual: "Handset", delivery: "Warm",
      effect: "Invite concrete follow-up action", pause: 1.5, dependsOn: ["p2"], sources: [],
      spoken: "So this week let's listen to ten repeat calls and ask alongside speed: did she have to call again?",
    },
  ]);

  checkCase("7. Recognizes paratactic spoken contrast without falsely flagging as 'and-then'", () => {
    const r = auditCausality(paratacticStory, { strict: true });
    if (!r.ok) throw Error(`Expected paratactic contrast story to pass: ${formatCausalityReport(r)}`);
    if (r.geometry.butCount < 1 || r.geometry.thereforeCount < 1) {
      throw Error(`Expected >=1 BUT and >=1 THEREFORE, got ${JSON.stringify(r.geometry)}`);
    }
  });

  // Fixture 8: Kishotenketsu + Decisive Ketsu (Executive Hybrid) -> MUST PASS
  const decisiveKisho = makeFixture("Where Knowledge Lives — Executive Decision", "kishotenketsu-decisive", [
    { ...kishoStory.beats[0] },
    { ...kishoStory.beats[1] },
    { ...kishoStory.beats[2] },
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — Freeze & Fund", cue: "Stop/Fund trade", visual: "Two-line budget gate", delivery: "Calm and clear",
      effect: "Reconcile portal and live diffs and secure funding decision", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: [],
      spoken: "Seen together, both truths give us a clean resource trade: freeze manual docs portal rewrites this quarter and approve $40K to fund a six-week pilot that harvests live pull-request diff examples with an assigned owner by Friday.",
    },
  ], {
    audience: "Executive steering committee and platform docs owners",
    success: "Committee freezes manual wiki rewrites and funds the six-week collector pilot",
  });

  checkCase("8. Validates Kishotenketsu + Decisive Ketsu with explicit stop/fund decision as PASS", () => {
    const r = auditCausality(decisiveKisho, { strict: true });
    if (!r.ok) throw Error(`Expected decisive Kishotenketsu to pass strict mode: ${formatCausalityReport(r)}`);
    if (!r.geometry.ketsuReconciliation.hasExplicitDecision) {
      throw Error("Expected hasExplicitDecision=true for decisive Ketsu");
    }
    if (r.routerHint.recommended !== "kishotenketsu-decisive") {
      throw Error(`Expected routerHint.recommended="kishotenketsu-decisive", got ${r.routerHint.recommended}`);
    }
  });

  // Fixture 9: Kishotenketsu + Decisive Ketsu with exploratory-only close -> MUST FAIL
  const tentativeDecisiveKisho = makeFixture("Exploratory Close in Funding Room", "kishotenketsu-decisive", [
    { ...kishoStory.beats[0] },
    { ...kishoStory.beats[1] },
    { ...kishoStory.beats[2] },
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — Open Question", cue: "Wonder together", visual: "Single question", delivery: "Unhurried",
      effect: "Reconcile portal and diffs gently", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: [],
      spoken: "Seen together, both the docs portal and those pull-request diff examples leave us with one question to sit with: what if we reflected on how engineers share craft?",
    },
  ]);

  checkCase("9. Rejects exploratory-only Ketsu under kishotenketsu-decisive", () => {
    const r = auditCausality(tentativeDecisiveKisho);
    if (r.ok) throw Error("Expected exploratory close to fail under kishotenketsu-decisive");
    if (!r.findings.some((f) => f.rule === "kisho-ketsu-missing-decision")) {
      throw Error("Missing kisho-ketsu-missing-decision error");
    }
  });

  // Fixture 10: Lexical Ketsu bridging warns by default and errors only on --strict
  const pronounBridgeKisho = makeFixture("Pronoun Coreference Ketsu", "kishotenketsu", [
    { ...kishoStory.beats[0] },
    { ...kishoStory.beats[1] },
    { ...kishoStory.beats[2] },
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — One Flow", cue: "Bring both together", visual: "Joined line", delivery: "Warm",
      effect: "Synthesize both habits into one flow", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: [],
      spoken: "Seen together, both habits belong in one flow—meet them where they already teach instead of forcing another manual rewrite.",
    },
  ]);

  checkCase("10. Lexical Ketsu bridge warns by default (PASS) and errors only on --strict (FAIL)", () => {
    const soft = auditCausality(pronounBridgeKisho, { strict: false });
    const bridgeWarn = soft.findings.find((f) => f.rule === "kisho-ketsu-unreconciled");
    if (!bridgeWarn || bridgeWarn.severity !== "warning") {
      throw Error(`Expected kisho-ketsu-unreconciled warning by default, got ${JSON.stringify(soft.findings)}`);
    }
    if (!soft.ok) {
      throw Error(`Expected non-strict pronoun bridge to PASS with warning: ${formatCausalityReport(soft)}`);
    }
    const hard = auditCausality(pronounBridgeKisho, { strict: true });
    const bridgeErr = hard.findings.find((f) => f.rule === "kisho-ketsu-unreconciled");
    if (hard.ok || !bridgeErr || bridgeErr.severity !== "error") {
      throw Error(`Expected --strict to escalate kisho-ketsu-unreconciled to error and FAIL`);
    }
  });

  const passed = results.filter((r) => r.ok).length;
  return {
    ok: passed === results.length,
    passed,
    total: results.length,
    results,
  };
}

// ---------------------------------------------------------------------------
// 9. CLI Entrypoint
// ---------------------------------------------------------------------------

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const argv = process.argv.slice(2);
    if (argv.includes("--help") || argv.includes("-h")) {
      console.log(HELP);
      process.exit(0);
    }

    if (argv.includes("--self-test")) {
      const json = argv.includes("--json");
      const suite = runSelfTest();
      if (json) {
        console.log(JSON.stringify(suite, null, 2));
      } else {
        console.log(`[${suite.ok ? "PASS" : "FAIL"}] check-causality self-test (${suite.passed}/${suite.total})`);
        for (const t of suite.results) {
          console.log(`  ${t.ok ? "PASS" : "FAIL"} ${t.name}${t.error ? " — " + t.error : ""}`);
        }
      }
      if (!suite.ok) process.exitCode = 1;
      process.exit(process.exitCode || 0);
    }

    let storyPath = null;
    let mode = "auto";
    let strict = false;
    let json = false;

    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === "--story") storyPath = argv[++i];
      else if (a === "--mode") mode = argv[++i];
      else if (a === "--strict") strict = true;
      else if (a === "--json") json = true;
      else if (!a.startsWith("--") && !storyPath) storyPath = a;
      else throw Error(`Unknown argument "${a}". Run with --help for usage.`);
    }

    if (!storyPath) {
      throw Error("Missing --story <story.json> path. Run with --help for usage.");
    }

    const resolved = path.resolve(storyPath);
    const story = JSON.parse(fs.readFileSync(resolved, "utf8"));
    const result = auditCausality(story, { mode, strict });

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatCausalityReport(result));
    }

    if (!result.ok) process.exitCode = 1;
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
