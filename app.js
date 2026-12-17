// Rhyme Builder: browser UI. Pure helpers live in lib.js (loaded first).

const API = "https://api.datamuse.com/words";
const SUGGEST_API = "https://api.datamuse.com/sug";
const SONG_KEY = "rhyme-builder-song";
const OLD_VERSE_KEY = "rhyme-builder-verse";
const LIMIT = 80;
const COLOR_COUNT = 20;
const WORD_RE = /[A-Za-z']+/g;
const DEPTH_WINDOW = { word: 1, phrase: 2, syllable: 3 };

const $ = (id) => document.getElementById(id);

const el = {
  labForm: $("lab-form"),
  wordInput: $("word-input"),
  syllableFilter: $("syllable-filter"),
  labStatus: $("lab-status"),
  spelling: $("spelling"),
  analysis: $("analysis"),
  rhymes: $("rhymes"),
  wordplay: $("wordplay"),
  detail: $("detail"),
  editor: $("editor"),
  backdrop: $("backdrop"),
  colorMode: $("color-mode"),
  scope: $("scope"),
  depth: $("depth"),
  closeVowels: $("close-vowels"),
  closeEndings: $("close-endings"),
  sharedMode: $("shared-mode"),
  assonance: $("assonance"),
  checkSpelling: $("check-spelling"),
  copySong: $("copy-song"),
  clearSong: $("clear-song"),
  spellReport: $("spell-report"),
};

// ---------- Network ----------

async function dm(params) {
  const res = await fetch(`${API}?${new URLSearchParams(params)}`);
  if (!res.ok) throw new Error(`Datamuse request failed (${res.status})`);
  return (await res.json()).map(parseEntry);
}

// Like dm, but returns [] on failure so one failed lookup doesn't empty the whole panel.
async function soft(params) {
  try {
    return await dm(params);
  } catch {
    return [];
  }
}

async function spellSuggest(word) {
  const [fromSuggest, fromSound] = await Promise.all([
    fetch(`${SUGGEST_API}?${new URLSearchParams({ s: word })}`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []),
    soft({ sl: word, max: 8 }),
  ]);
  const suggested = fromSuggest.map((x) => x.word);
  const sounded = fromSound.map((x) => x.word);
  return [...new Set([...suggested, ...sounded])].filter((w) => w && w !== word).slice(0, 8);
}

// ---------- DOM helper ----------

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const muted = (text) => h("p", { class: "muted" }, text);
const chipRow = (chips) => h("div", { class: "chips" }, chips);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function section(title, description, body) {
  return h(
    "div",
    { class: "group" },
    h("h4", {}, title),
    description ? h("p", { class: "hint" }, description) : null,
    body
  );
}

function wordChip(entry, { badges = [] } = {}) {
  return h(
    "button",
    {
      type: "button",
      class: "chip",
      title: `${entry.word}: ${usageText(entry.frequency)}`,
      onclick: () => openDetail(entry.word),
    },
    entry.word,
    badges.map((b) => h("small", { class: "badge" }, b))
  );
}

function listOrEmpty(entries, emptyMessage) {
  return entries.length ? chipRow(entries.map((e) => wordChip(e))) : muted(emptyMessage);
}

function uniqueWords(list) {
  const seen = new Set();
  return list.filter((e) => (seen.has(e.word) ? false : seen.add(e.word)));
}

function usageText(frequency) {
  const label = frequencyLabel(frequency);
  return frequency ? `${label} (${frequency.toFixed(1)} per million words)` : label;
}

function defsList(defs) {
  if (!defs.length) return muted("No definition listed.");
  return h(
    "ul",
    { class: "defs" },
    defs.slice(0, 5).map((d) => h("li", {}, d.pos ? h("em", {}, `${posName(d.pos)}: `) : null, d.text))
  );
}

function kv(pairs) {
  return h("dl", { class: "kv" }, pairs.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
}

function popCultureLinks(word) {
  const q = encodeURIComponent(word);
  return chipRow([
    h("a", { class: "chip link", href: `https://en.wikipedia.org/w/index.php?search=${q}`, target: "_blank", rel: "noopener" }, "Wikipedia"),
    h("a", { class: "chip link", href: `https://genius.com/search?q=${q}`, target: "_blank", rel: "noopener" }, "Lyrics (Genius)"),
    h("a", { class: "chip link", href: `https://knowyourmeme.com/search?q=${q}`, target: "_blank", rel: "noopener" }, "Memes (Know Your Meme)"),
  ]);
}

function setLabStatus(message) {
  el.labStatus.textContent = message;
}

// ---------- Word Lab ----------

el.labForm.addEventListener("submit", (e) => {
  e.preventDefault();
  analyze(el.wordInput.value);
});

el.syllableFilter.addEventListener("change", () => {
  if (current) renderRhymes();
});

let current = null; // results for the word being analyzed

function clearLab() {
  for (const panel of [el.spelling, el.analysis, el.detail, el.rhymes, el.wordplay]) {
    panel.hidden = true;
    panel.innerHTML = "";
  }
}

async function analyze(raw) {
  const word = raw.trim().toLowerCase();
  if (!word) return;

  el.wordInput.value = word;
  clearLab();
  current = null;
  setLabStatus(`Analyzing "${word}"…`);

  try {
    // Exact-match lookup doubles as the dictionary check for spelling.
    const [entry] = await dm({ sp: word, md: "rsfd", max: 1 });
    if (!entry || entry.word !== word) {
      setLabStatus("");
      renderSpelling(word, await spellSuggest(word));
      return;
    }

    const key = rhymeKey(word);
    const [perfect, close, distant, hidden, starts, ends, assoc, ant, homs] = await Promise.all([
      soft({ rel_rhy: word, md: "rsfd", max: LIMIT }),
      soft({ rel_nry: word, md: "rsfd", max: LIMIT }),
      soft({ rel_cns: word, md: "rsfd", max: LIMIT }),
      key.length >= 3 ? soft({ sp: `*${key}*`, md: "rsfd", max: LIMIT }) : [],
      soft({ sp: `${word}*`, md: "rsfd", max: 40 }),
      soft({ sp: `*${word}`, md: "rsfd", max: 40 }),
      soft({ rel_trg: word, md: "f", max: 30 }),
      soft({ rel_ant: word, md: "f", max: 20 }),
      soft({ rel_hom: word, md: "f", max: 20 }),
    ]);

    current = { word, entry, key, perfect, close, distant, hidden, starts, ends, assoc, ant, homs };
    setLabStatus("");
    renderAnalysis();
    renderRhymes();
    renderWordplay();
  } catch (err) {
    setLabStatus(`Something went wrong: ${err.message}. Please try again.`);
  }
}

function renderSpelling(word, suggestions) {
  el.spelling.hidden = false;
  el.spelling.append(
    h("p", {}, `"${word}" isn't in the dictionary, so it may be misspelled.`),
    suggestions.length
      ? h("p", { class: "hint" }, "Did you mean:")
      : muted("No suggestions found. It may be a name or a newer word."),
    suggestions.length
      ? chipRow(suggestions.map((s) => h("button", { type: "button", class: "chip", onclick: () => analyze(s) }, s)))
      : null
  );
}

function renderAnalysis() {
  const { word, entry } = current;
  const parts = splitSyllables(word);
  const beat = entry.stress ? [...entry.stress].map((s) => (s === "1" ? "●" : "○")).join(" ") : "not listed";

  el.analysis.hidden = false;
  el.analysis.append(
    h("h3", {}, word),
    kv([
      ["Syllables", `${entry.syllables ?? parts.length} · ${parts.join(" · ")} (split is approximate)`],
      ["Beat", `${beat}  (● stressed, ○ unstressed)`],
      ["Usage", usageText(entry.frequency)],
    ]),
    h("h4", {}, "Definition"),
    defsList(entry.defs)
  );
}

function renderRhymes() {
  const { word, entry, perfect, close, distant } = current;
  const filter = Number(el.syllableFilter.value);
  const keep = (e) => e.word !== word && syllableOk(e, filter);
  const badgesFor = (e) => {
    const badges = [];
    if (e.syllables) badges.push(`${e.syllables}s`);
    if (entry.stress && e.stress === entry.stress) badges.push("✓ beat");
    return badges;
  };

  const tiers = [
    ["Perfect", "Same ending sound, like light and night.", perfect],
    ["Close", "Nearly the same ending.", close],
    ["Distant", "Slant rhymes that echo some of the sounds.", distant],
  ];

  el.rhymes.hidden = false;
  el.rhymes.append(h("h3", {}, "Rhymes"));
  for (const [title, description, list] of tiers) {
    const items = uniqueWords(list.filter(keep)).sort(byFrequency);
    el.rhymes.append(
      section(
        `${title} (${items.length})`,
        description,
        items.length
          ? chipRow(items.map((e) => wordChip(e, { badges: badgesFor(e) })))
          : muted(`No ${title.toLowerCase()} rhymes found.`)
      )
    );
  }
  el.rhymes.append(
    h(
      "p",
      { class: "hint" },
      "✓ beat means the same stress pattern as your word. Sorted by popularity. Click any word for its definition, opposite and associations."
    )
  );
}

function renderWordplay() {
  const { word, key, hidden, starts, ends, assoc, ant, homs } = current;
  const notSelf = (e) => e.word !== word;

  el.wordplay.hidden = false;
  el.wordplay.append(
    h("h3", {}, "Wordplay"),
    section(
      "Hidden rhymes",
      key.length >= 3 ? `Words with "${key}" inside them, which you can play off.` : "The ending is too short to search for hidden rhymes.",
      listOrEmpty(uniqueWords(hidden.filter(notSelf)).sort(byFrequency), "None found.")
    ),
    section(
      "Built around it",
      `Words that start or end with "${word}".`,
      listOrEmpty(uniqueWords([...starts, ...ends].filter(notSelf)).sort(byFrequency), "None found.")
    ),
    section(
      "Associations",
      "Words people tend to link with it.",
      listOrEmpty(uniqueWords(assoc.filter(notSelf)).sort(byFrequency), "None listed.")
    ),
    section("Opposite", "", listOrEmpty(uniqueWords(ant.filter(notSelf)), "No opposite listed.")),
    section(
      "Homophones and puns",
      "Words that sound the same, useful for puns.",
      listOrEmpty(uniqueWords(homs.filter(notSelf)), "None listed.")
    ),
    section("Pop culture", "Datamuse has no pop-culture data, so these open searches for the word.", popCultureLinks(word))
  );
}

async function openDetail(word) {
  el.detail.hidden = false;
  el.detail.innerHTML = "";
  el.detail.append(h("p", { class: "status" }, `Loading "${word}"…`));

  const [[entry], ant, assoc] = await Promise.all([
    soft({ sp: word, md: "rsfd", max: 1 }),
    soft({ rel_ant: word, md: "f", max: 10 }),
    soft({ rel_trg: word, md: "f", max: 12 }),
  ]);

  el.detail.innerHTML = "";
  if (!entry || entry.word !== word) {
    el.detail.append(muted(`"${word}" isn't in the dictionary.`));
    return;
  }

  el.detail.append(
    h(
      "div",
      { class: "detail-head" },
      h("h3", {}, word),
      h("button", { type: "button", class: "ghost small", onclick: () => analyze(word) }, "Analyze this word")
    ),
    kv([
      ["Syllables", String(entry.syllables ?? "not listed")],
      ["Beat", entry.stress ? [...entry.stress].map((s) => (s === "1" ? "●" : "○")).join(" ") : "not listed"],
      ["Usage", usageText(entry.frequency)],
    ]),
    h("h4", {}, "Definition"),
    defsList(entry.defs),
    section("Opposite", "", listOrEmpty(uniqueWords(ant.filter((e) => e.word !== word)), "No opposite listed.")),
    section("Associations", "", listOrEmpty(uniqueWords(assoc.filter((e) => e.word !== word)).sort(byFrequency), "None listed.")),
    section("Pop culture", "", popCultureLinks(word))
  );
  el.detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- Song editor ----------

const pronCache = new Map(); // lowercase word -> phonemes array, or null if not in the dictionary
const pronPending = new Set();
let renderTimer = null;
let lookupTimer = null;

function loadSong() {
  const saved = localStorage.getItem(SONG_KEY);
  if (saved !== null) return saved;
  // Migrate the earlier line-by-line verse, if there is one.
  try {
    const old = JSON.parse(localStorage.getItem(OLD_VERSE_KEY));
    if (Array.isArray(old)) return old.join("\n");
  } catch {
    // Ignore unreadable storage.
  }
  return "";
}

function saveSong() {
  try {
    localStorage.setItem(SONG_KEY, el.editor.value);
  } catch {
    // Storage may be blocked; the song still works for this session.
  }
}

// Pronunciation for one word, if known. Uses the cache only.
function phonemesFor(word) {
  return pronCache.get(word) || null;
}

// Rhyme key for a run of words: their joined pronunciations when all are known,
// otherwise their spelling. Returns null when the run is too weak to rhyme on.
function unitKey(words, depth, close = false, closeEnd = false, allowSpelling = true) {
  const cleaned = words.map((w) => w.replace(/'/g, "").toLowerCase());
  const prons = cleaned.map(phonemesFor);
  if (prons.every(Boolean)) {
    const phones = prons.flat();
    // A rhyme needs a stressed vowel; without one the sound is too weak to match on.
    if (phones.some((p) => /[12]$/.test(p))) {
      const sig = rhymeSignature(phones, depth, close, closeEnd);
      if (sig) return sig;
    }
  }
  // Phrases need pronunciations: a spelling fallback would just repeat the last word's own key.
  if (!allowSpelling) return null;
  const key = rhymeKey(cleaned[cleaned.length - 1]);
  return key.length >= 3 ? `~${key}` : null;
}

// Multisyllable: of the words at a line's end, keep only those that carry a stressed syllable,
// starting from the word that holds the second-to-last stressed syllable.
// Unstressed filler like "for" in "die for less" is left out of the highlight.
function stressedSpan(tokens) {
  const stressed = tokens.map((t) => {
    const phones = phonemesFor(t.text.replace(/'/g, "").toLowerCase());
    return phones ? phones.filter((p) => /[12]$/.test(p)).length : 0;
  });
  const total = stressed.reduce((a, b) => a + b, 0);
  if (total < 2) {
    // Only one stressed syllable: keep just the word(s) that carry it.
    const onlyStressed = tokens.filter((_, i) => stressed[i] > 0);
    return onlyStressed.length ? onlyStressed : tokens;
  }

  const target = total - 2; // index of the second-to-last stressed syllable
  let before = 0;
  let startWord = 0;
  for (let w = 0; w < tokens.length; w++) {
    if (before + stressed[w] > target) {
      startWord = w;
      break;
    }
    before += stressed[w];
  }
  return tokens.slice(startWord).filter((_, k) => stressed[startWord + k] > 0);
}

// Find rhyming words anywhere in the song, group them by sound, and assign a color per sound.
// Every word is checked against the others (so "light" inside a line can rhyme with "night").
// When the rhyme type covers more than one word, the line's ending phrase is checked as well.
function analyzeSong(text) {
  const depth = el.depth.value;
  const windowSize = DEPTH_WINDOW[depth] || 1;
  const bySection = el.scope.value === "section";
  const close = el.closeVowels.checked;
  const closeEnd = el.closeEndings.checked;
  const assonance = el.assonance.checked;

  let offset = 0;
  let sectionId = 0;
  const lines = text.split("\n").map((raw, index) => {
    const start = offset;
    offset += raw.length + 1;
    const isHeader = /^\s*\[.*\]\s*$/.test(raw);
    if (isHeader) sectionId++;
    const tokens = isHeader
      ? []
      : [...raw.matchAll(WORD_RE)].map((m) => ({ text: m[0], start: start + m.index, end: start + m.index + m[0].length }));
    return { index, raw, sectionId, tokens };
  });

  // Each unit is a word (priority 1) or a line-ending phrase (priority 2) that shares a sound key.
  const groups = new Map(); // key -> { words: Set, units: [...] }
  const addUnit = (key, tokens, line, label, priority) => {
    if (!groups.has(key)) groups.set(key, { words: new Set(), units: [] });
    const g = groups.get(key);
    g.words.add(label);
    g.units.push({ tokens, line, priority });
  };

  for (const line of lines) {
    if (!line.tokens.length) continue;
    const prefix = bySection ? `${line.sectionId}|` : "";
    for (const t of line.tokens) {
      // Single-word rhymes run in "Last word" and "Multisyllable" (which adds to them).
      // "Last two words" shows only phrase endings.
      const key = depth !== "phrase" ? unitKey([t.text], "word", close, closeEnd) : null;
      if (key) addUnit(prefix + key, [t], line, t.text.toLowerCase(), 1);
      // Assonance: same stressed vowel, any ending. Priority 0 so full rhymes keep their own color.
      if (assonance) {
        const phones = phonemesFor(t.text.replace(/'/g, "").toLowerCase());
        const vowel = phones ? stressedVowel(phones) : null;
        if (vowel) addUnit(`${prefix}V:${vowel}`, [t], line, t.text.toLowerCase(), 0);
      }
    }
    if (windowSize > 1) {
      const win = line.tokens.slice(-windowSize);
      const key = unitKey(win.map((t) => t.text), depth, close, closeEnd, false);
      if (key) {
        const shown = depth === "word" ? win : stressedSpan(win);
        addUnit(prefix + key, shown, line, shown.map((t) => t.text.toLowerCase()).join(" "), 2);
      }
    }
  }

  // A group is a rhyme only if it has two or more different words; the same word repeated doesn't count.
  // Groups are numbered in the order they first appear, so colors are stable as you type.
  const valid = [...groups.values()]
    .filter((g) => g.words.size >= 2)
    .map((g) => ({ ...g, first: Math.min(...g.units.map((u) => u.tokens[0].start)) }))
    .sort((a, b) => a.first - b.first);

  const colored = new Map(); // token start -> { token, color, priority }
  const summary = [];
  valid.forEach((g, i) => {
    const color = i % COLOR_COUNT;
    const lineNums = new Set();
    for (const unit of g.units) {
      lineNums.add(unit.line.index + 1);
      for (const t of unit.tokens) {
        const prev = colored.get(t.start);
        if (!prev || unit.priority >= prev.priority) colored.set(t.start, { token: t, color, priority: unit.priority });
      }
    }
    summary.push({ color, words: [...g.words].slice(0, 8), lines: [...lineNums].sort((a, b) => a - b) });
  });

  return { lines, colored: [...colored.values()], summary };
}

// Colored ranges: either the rhyming part of each word, or the whole word.
function highlightsFor(analysis) {
  const wholeWord = el.colorMode.value === "word";
  return analysis.colored.map(({ token: t, color, priority }) => {
    if (wholeWord) return { start: t.start, end: t.end, cls: `c${color}` };
    if (priority === 0) {
      // Vowel-only match: highlight the shared vowel letters, not the ending.
      const vowel = t.text.match(/[aeiouy]+/i);
      const start = t.start + (vowel ? vowel.index : 0);
      return { start, end: start + (vowel ? vowel[0].length : t.text.length), cls: `c${color}` };
    }
    return { start: t.end - Math.min(t.text.length, rhymeKey(t.text).length), end: t.end, cls: `c${color}` };
  });
}

// Shared sound pieces: two different words that both contain the same letters (at least two,
// including a vowel) are linked, and that piece is underlined in each word.
// Mode "last" looks only at each word's last syllable; "any" looks at the whole word.
function sharedPiece(a, b) {
  let best = null;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let k = 0;
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
      if (k >= 2 && (!best || k > best.len) && /[aeiouy]/.test(a.slice(i, i + k))) {
        best = { len: k, ia: i, ib: j };
      }
    }
  }
  return best;
}

function piecesFor(analysis, mode) {
  if (mode === "off") return [];

  // Each distinct word, with every place it appears in the song.
  const occurrences = new Map();
  for (const line of analysis.lines) {
    for (const t of line.tokens) {
      if (t.text.includes("'")) continue; // apostrophes shift positions; skip those words
      const word = t.text.toLowerCase();
      if (!/^[a-z]+$/.test(word)) continue;
      if (!occurrences.has(word)) occurrences.set(word, []);
      occurrences.get(word).push(t);
    }
  }

  // The part of each word that pieces can come from, and where it starts in the word.
  const segments = new Map();
  for (const word of occurrences.keys()) {
    const seg = mode === "last" ? splitSyllables(word).slice(-1)[0] : word;
    segments.set(word, { seg, offset: word.length - seg.length });
  }

  const words = [...occurrences.keys()];
  const hits = new Map(); // word -> [{ pos, len, color }]
  const colorOfPiece = new Map();
  const addHit = (word, pos, len, piece) => {
    if (!colorOfPiece.has(piece)) colorOfPiece.set(piece, colorOfPiece.size % COLOR_COUNT);
    if (!hits.has(word)) hits.set(word, []);
    hits.get(word).push({ pos, len, color: colorOfPiece.get(piece) });
  };

  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const a = segments.get(words[i]);
      const b = segments.get(words[j]);
      const m = sharedPiece(a.seg, b.seg);
      if (!m) continue;
      const piece = a.seg.slice(m.ia, m.ia + m.len);
      // A piece that is a whole syllable of either word ("in" in "in" vs "ing") is just a coincidence.
      if (piece === a.seg || piece === b.seg) continue;
      addHit(words[i], a.offset + m.ia, m.len, piece);
      addHit(words[j], b.offset + m.ib, m.len, piece);
    }
  }

  const out = [];
  for (const [word, list] of hits) {
    for (const t of occurrences.get(word)) {
      for (const hit of list) {
        const start = t.start + hit.pos;
        out.push({ start, end: start + hit.len, cls: `p${hit.color} piece` });
      }
    }
  }
  return out;
}

function buildBackdrop(text, highlights) {
  let html = "";
  let pos = 0;
  for (const hl of [...highlights].sort((a, b) => a.start - b.start)) {
    if (hl.start < pos) continue;
    html += esc(text.slice(pos, hl.start)) + `<mark class="${hl.cls}">` + esc(text.slice(hl.start, hl.end)) + "</mark>";
    pos = hl.end;
  }
  html += esc(text.slice(pos));
  // A trailing newline collapses in a div; add a space so the last empty line keeps its height.
  return html + (text.endsWith("\n") ? " " : "");
}

function renderEditor() {
  const text = el.editor.value;
  const analysis = analyzeSong(text);
  const rhyme = highlightsFor(analysis);
  // Shared pieces never overlap a rhyme highlight; the rhyme wins.
  const pieces = piecesFor(analysis, el.sharedMode.value).filter(
    (p) => !rhyme.some((r) => p.start < r.end && r.start < p.end)
  );
  el.backdrop.innerHTML = buildBackdrop(text, [...rhyme, ...pieces]);
  el.backdrop.scrollTop = el.editor.scrollTop;
  saveSong();
}

function scheduleLookups() {
  clearTimeout(lookupTimer);
  lookupTimer = setTimeout(async () => {
    const words = new Set();
    for (const m of el.editor.value.matchAll(WORD_RE)) {
      const w = m[0].replace(/'/g, "").toLowerCase();
      if (w && !pronCache.has(w) && !pronPending.has(w)) words.add(w);
    }
    const list = [...words].slice(0, 300);
    list.forEach((w) => pronPending.add(w));
    for (let i = 0; i < list.length; i += 8) {
      await Promise.all(list.slice(i, i + 8).map(lookupPron));
      renderEditor();
    }
  }, 500);
}

async function lookupPron(word) {
  try {
    const [entry] = await dm({ sp: word, md: "r", max: 1 });
    pronCache.set(word, entry && entry.word === word && entry.phonemes ? entry.phonemes : null);
  } catch {
    // Leave it uncached so the next edit retries.
  } finally {
    pronPending.delete(word);
  }
}

el.editor.addEventListener("input", () => {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderEditor, 120);
  scheduleLookups();
});

el.editor.addEventListener("scroll", () => {
  el.backdrop.scrollTop = el.editor.scrollTop;
});

for (const control of [el.colorMode, el.scope, el.depth, el.closeVowels, el.closeEndings, el.sharedMode, el.assonance]) {
  control.addEventListener("change", renderEditor);
}

el.clearSong.addEventListener("click", () => {
  if (!confirm("Clear the whole song?")) return;
  el.editor.value = "";
  el.spellReport.innerHTML = "";
  renderEditor();
});

el.copySong.addEventListener("click", () => {
  const text = el.editor.value.trim();
  if (!text || !navigator.clipboard) return;
  navigator.clipboard.writeText(text).then(() => {
    const original = el.copySong.textContent;
    el.copySong.textContent = "Copied!";
    setTimeout(() => (el.copySong.textContent = original), 900);
  });
});

// ---------- Spelling check for the song ----------

el.checkSpelling.addEventListener("click", checkSongSpelling);

async function checkSongSpelling() {
  const words = [
    ...new Set([...el.editor.value.matchAll(WORD_RE)].map((m) => m[0].replace(/'/g, "").toLowerCase())),
  ].filter((w) => w.length > 1);

  el.spellReport.innerHTML = "";
  if (!words.length) {
    el.spellReport.append(muted("Write something first."));
    return;
  }

  el.checkSpelling.disabled = true;
  el.spellReport.append(muted(`Checking ${words.length} word(s)…`));
  try {
    const unknown = [];
    for (let i = 0; i < words.length; i += 10) {
      const batch = words.slice(i, i + 10);
      const results = await Promise.all(
        batch.map((w) =>
          dm({ sp: w, max: 1 })
            .then((r) => ({ w, found: r.some((e) => e.word === w) }))
            .catch(() => ({ w, found: true })) // don't flag words we couldn't check
        )
      );
      unknown.push(...results.filter((r) => !r.found).map((r) => r.w));
    }

    el.spellReport.innerHTML = "";
    if (!unknown.length) {
      el.spellReport.append(muted("No spelling issues found."));
      return;
    }

    const shown = unknown.slice(0, 30);
    const suggestions = await Promise.all(shown.map(spellSuggest));
    el.spellReport.append(
      h("p", { class: "hint" }, "Possibly misspelled. Names, slang and newer words may be flagged too."),
      ...shown.map((w, i) =>
        h(
          "p",
          { class: "spell-item" },
          h("strong", {}, w),
          " → ",
          suggestions[i].length ? suggestions[i].slice(0, 5).join(", ") : "no suggestions"
        )
      )
    );
  } finally {
    el.checkSpelling.disabled = false;
  }
}

// ---------- Init ----------

el.editor.value = loadSong();
renderEditor();
if (el.editor.value.trim()) scheduleLookups();
