// Pure helpers for Rhyme Builder: no DOM, no network.
// Kept separate so they can be tested with Node (see the bottom of the file).

// Datamuse returns definitions as "pos<TAB>text".
function parseDef(raw) {
  const [pos, ...rest] = String(raw).split("\t");
  return rest.length ? { pos, text: rest.join("\t") } : { pos: "", text: String(raw) };
}

// ARPAbet vowels carry stress digits: 1 = primary, 2 = secondary, 0 = unstressed.
// Collapse to a pattern of "1" (stressed) and "0" (unstressed), e.g. "happy" -> "10".
function stressPattern(pron) {
  if (!pron) return null;
  const vowels = pron.split(" ").filter((p) => /\d/.test(p));
  if (!vowels.length) return null;
  return vowels.map((v) => (v.endsWith("0") ? "0" : "1")).join("");
}

// Turn a raw Datamuse item (requested with md=psfd or md=p) into a friendly object.
function parseEntry(item) {
  const tags = item.tags || [];
  const find = (prefix) => {
    const tag = tags.find((t) => t.startsWith(prefix));
    return tag === undefined ? null : tag.slice(prefix.length);
  };
  const syl = find("syl:");
  const pron = find("pron:");
  const freq = find("f:");
  return {
    word: item.word,
    syllables: syl === null ? null : Number(syl),
    stress: stressPattern(pron),
    phonemes: pron ? pron.split(" ").filter(Boolean) : null,
    frequency: freq === null ? 0 : Number(freq),
    defs: (item.defs || []).map(parseDef),
  };
}

const VOWELS = "aeiouy";
const isVowel = (c) => VOWELS.includes(c);

// Approximate syllable split based on spelling (Datamuse gives only a count).
// Rules: a single consonant between vowels starts the next syllable; a cluster of
// two or more consonants splits after its first letter; a final "-e" after a
// consonant is silent and joins the previous syllable.
function splitSyllables(word) {
  const w = spellingForm(word);
  if (!w) return [];

  const runs = [];
  for (let i = 0; i < w.length; ) {
    if (isVowel(w[i])) {
      let j = i;
      while (j < w.length && isVowel(w[j])) j++;
      runs.push([i, j]);
      i = j;
    } else {
      i++;
    }
  }
  if (runs.length <= 1) return [w];

  const cuts = [];
  for (let r = 0; r < runs.length - 1; r++) {
    const consonants = runs[r + 1][0] - runs[r][1];
    cuts.push(consonants === 1 ? runs[r][1] : runs[r][1] + 1);
  }

  const parts = [];
  let start = 0;
  for (const cut of cuts) {
    parts.push(w.slice(start, cut));
    start = cut;
  }
  parts.push(w.slice(start));

  // Silent final "e" (cake, table): fold the last piece into the previous one.
  const last = parts[parts.length - 1];
  if (parts.length > 1 && /^[^aeiouy]e$/.test(last)) {
    parts.splice(parts.length - 2, 2, parts[parts.length - 2] + last);
  }
  return parts;
}

// Lowercase letters only, with a leading "y" before a vowel treated as a consonant
// ("years" -> "ears", "yes" -> "es"), so it isn't mistaken for part of the vowel group.
function spellingForm(word) {
  return String(word).toLowerCase().replace(/[^a-z]/g, "").replace(/^y(?=[aeiou])/, "");
}

// The part of a word that carries its rhyme, by spelling: "light" -> "ight", "cake" -> "ake".
function rhymeKey(word) {
  const w = spellingForm(word);
  const match = w.match(/[aeiouy]+[^aeiouy]*e?$/);
  return match ? match[0] : w;
}

// Last word of a line, cleaned up for lookups.
function lastWord(line) {
  const words = String(line).trim().split(/\s+/).filter(Boolean);
  return words.length ? words[words.length - 1].replace(/[^a-zA-Z']/g, "").toLowerCase() : "";
}

// Rhyme signature from a sequence of ARPAbet phonemes (for one word or several joined).
//  - Stress is ignored (digits removed), so "light" and "night" match, and the stressed
//    vowel and everything after it are kept.
//  - depth "syllable" starts at the second-to-last stressed vowel, so the match covers
//    two stressed syllables (multisyllable rhymes).
//  - Other depths start at the last stressed vowel.
// Returns null when there are no vowels at all.
// Close vowels: when "close vowels" is on, these front vowels count as the same sound,
// so "tears," "years," and "fears" can rhyme even though their vowels differ slightly.
// Kept narrow on purpose: AE ("have") and EY ("pray") are different enough from IH/EH/IY
// that they shouldn't match ("give" with "have," "pray" with "me").
const CLOSE_VOWEL_CLASS = { IH: "CLOSE", EH: "CLOSE", IY: "CLOSE" };

function rhymeSignature(phones, depth = "word", closeVowels = false, closeEndings = false) {
  const isVowelPhone = (p) => /\d$/.test(p);
  const stressed = [];
  phones.forEach((p, i) => {
    if (/[12]$/.test(p)) stressed.push(i);
  });

  let start;
  if (stressed.length === 0) {
    const vowels = [];
    phones.forEach((p, i) => {
      if (isVowelPhone(p)) vowels.push(i);
    });
    if (!vowels.length) return null;
    start = vowels[vowels.length - 1];
  } else if (depth === "syllable" && stressed.length >= 2) {
    start = stressed[stressed.length - 2];
  } else {
    start = stressed[stressed.length - 1];
  }

  const raw = phones.slice(start);
  let out = raw.map((p) => p.replace(/\d$/, ""));
  if (closeEndings) {
    // Close endings: a final T or D after a consonant is optional ("-st" matches "-s"),
    // and Z counts as S ("lose" matches "loss").
    const n = out.length;
    const vowelAt = (i) => /\d$/.test(raw[i]);
    if (n >= 2 && (out[n - 1] === "T" || out[n - 1] === "D") && !vowelAt(n - 2)) {
      out = out.slice(0, n - 1);
    }
    out = out.map((p) => (p === "Z" ? "S" : p));
  }
  if (closeVowels && CLOSE_VOWEL_CLASS[out[0]]) out[0] = CLOSE_VOWEL_CLASS[out[0]];
  return out.join(" ");
}

// The main stressed vowel of a word, without its stress digit ("blessed" -> "EH").
// Used for assonance: words that share a vowel sound but end differently.
function stressedVowel(phones) {
  let vowel = null;
  for (const p of phones) {
    if (/[12]$/.test(p)) vowel = p.replace(/\d$/, "");
  }
  return vowel;
}

// Frequency label; Datamuse frequency is occurrences per million words.
function frequencyLabel(f) {
  if (f >= 20) return "very common";
  if (f >= 2) return "common";
  if (f > 0) return "uncommon";
  return "rare or not listed";
}

// Syllable filter: 0 = any, 1-3 = exact, 4 = four or more.
function syllableOk(entry, filter) {
  if (!filter) return true;
  if (entry.syllables === null) return false;
  return filter === 4 ? entry.syllables >= 4 : entry.syllables === filter;
}

function posName(pos) {
  const names = { n: "noun", v: "verb", adj: "adjective", adv: "adverb", prep: "preposition" };
  return names[pos] || pos;
}

function byFrequency(a, b) {
  return b.frequency - a.frequency;
}

if (typeof module !== "undefined") {
  module.exports = {
    parseDef,
    stressPattern,
    parseEntry,
    splitSyllables,
    rhymeKey,
    lastWord,
    rhymeSignature,
    stressedVowel,
    frequencyLabel,
    syllableOk,
    posName,
    byFrequency,
  };
}
