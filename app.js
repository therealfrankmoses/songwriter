// Rhyme Builder: browser UI. Pure helpers live in lib.js (loaded first).

const API = "https://api.datamuse.com/words";
const SUGGEST_API = "https://api.datamuse.com/sug";
const STORAGE_KEY = "rhyme-builder-verse";
const LIMIT = 80;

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
  lines: $("lines"),
  addLine: $("add-line"),
  clearVerse: $("clear-verse"),
  copyVerse: $("copy-verse"),
  checkSpelling: $("check-spelling"),
  spellReport: $("spell-report"),
  scheme: $("scheme"),
};

let verse = loadVerse();
let current = null; // results for the word being analyzed

// ---------- Network ----------

async function dm(params) {
  const res = await fetch(`${API}?${new URLSearchParams(params)}`);
  if (!res.ok) throw new Error(`Datamuse request failed (${res.status})`);
  return (await res.json()).map(parseEntry);
}

// Like dm, but returns [] on failure so one failed lookup doesn't empty the whole page.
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
    defs.slice(0, 5).map((d) =>
      h("li", {}, d.pos ? h("em", {}, `${posName(d.pos)}: `) : null, d.text)
    )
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
    const [entry] = await dm({ sp: word, md: "psfd", max: 1 });
    if (!entry || entry.word !== word) {
      setLabStatus("");
      renderSpelling(word, await spellSuggest(word));
      return;
    }

    const key = rhymeKey(word);
    const [perfect, close, distant, hidden, starts, ends, assoc, ant, homs] = await Promise.all([
      soft({ rel_rhy: word, md: "psfd", max: LIMIT }),
      soft({ rel_nry: word, md: "psfd", max: LIMIT }),
      soft({ rel_cns: word, md: "psfd", max: LIMIT }),
      key.length >= 3 ? soft({ sp: `*${key}*`, md: "psfd", max: LIMIT }) : [],
      soft({ sp: `${word}*`, md: "psfd", max: 40 }),
      soft({ sp: `*${word}`, md: "psfd", max: 40 }),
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
  const beat = entry.stress
    ? [...entry.stress].map((s) => (s === "1" ? "●" : "○")).join(" ")
    : "not listed";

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
      key.length >= 3
        ? `Words with "${key}" inside them, which you can play off.`
        : "The ending is too short to search for hidden rhymes.",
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
    section(
      "Pop culture",
      "Datamuse has no pop-culture data, so these open searches for the word.",
      popCultureLinks(word)
    )
  );
}

async function openDetail(word) {
  el.detail.hidden = false;
  el.detail.innerHTML = "";
  el.detail.append(h("p", { class: "status" }, `Loading "${word}"…`));

  const [[entry], ant, assoc] = await Promise.all([
    soft({ sp: word, md: "psfd", max: 1 }),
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
    section(
      "Associations",
      "",
      listOrEmpty(uniqueWords(assoc.filter((e) => e.word !== word)).sort(byFrequency), "None listed.")
    ),
    section("Pop culture", "", popCultureLinks(word))
  );
  el.detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- Verse builder ----------

function loadVerse() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {
    // Corrupt or unavailable storage: start fresh.
  }
  return ["", "", "", ""];
}

function saveVerse() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(verse));
  } catch {
    // Storage may be blocked; the verse still works for this session.
  }
}

function replaceLastWord(line, newWord) {
  const trimmed = line.trimEnd();
  const idx = trimmed.search(/\S+$/);
  return idx === -1 ? newWord : trimmed.slice(0, idx) + newWord;
}

function renderLines() {
  el.lines.innerHTML = "";
  verse.forEach((text, i) => {
    const input = h("input", { type: "text", placeholder: `Line ${i + 1}`, "aria-label": `Line ${i + 1}` });
    input.value = text;
    input.addEventListener("input", () => {
      verse[i] = input.value;
      saveVerse();
      updateScheme();
    });

    const suggestions = h("div", { class: "line-suggestions" });
    const rhymesBtn = h(
      "button",
      { type: "button", class: "ghost small", onclick: () => suggestForLine(i, input, suggestions) },
      "Rhymes"
    );
    const removeBtn = h(
      "button",
      { type: "button", class: "ghost small remove", "aria-label": `Remove line ${i + 1}`, onclick: () => removeLine(i) },
      "✕"
    );

    el.lines.append(h("div", { class: "line" }, h("span", { class: "line-no" }, i + 1), input, rhymesBtn, removeBtn, suggestions));
  });
  updateScheme();
}

async function suggestForLine(index, input, container) {
  const word = lastWord(verse[index]);
  container.innerHTML = "";
  if (!word) {
    container.append(muted("Write a word on this line first."));
    return;
  }

  container.append(muted(`Finding rhymes for "${word}"…`));
  const rhymes = uniqueWords((await soft({ rel_rhy: word, md: "psf", max: 40 })).filter((e) => e.word !== word));
  container.innerHTML = "";
  if (!rhymes.length) {
    container.append(muted(`No rhymes found for "${word}".`));
    return;
  }

  container.append(
    chipRow(
      rhymes.map((e) =>
        h(
          "button",
          {
            type: "button",
            class: "chip",
            onclick: () => {
              verse[index] = replaceLastWord(verse[index], e.word);
              input.value = verse[index];
              saveVerse();
              updateScheme();
              container.innerHTML = "";
            },
          },
          e.word
        )
      )
    )
  );
}

function removeLine(index) {
  verse.splice(index, 1);
  if (!verse.length) verse.push("");
  saveVerse();
  renderLines();
}

el.addLine.addEventListener("click", () => {
  verse.push("");
  saveVerse();
  renderLines();
  el.lines.querySelector(".line:last-child input")?.focus();
});

el.clearVerse.addEventListener("click", () => {
  if (!confirm("Clear the whole verse?")) return;
  verse = ["", "", "", ""];
  saveVerse();
  renderLines();
  el.spellReport.innerHTML = "";
});

el.copyVerse.addEventListener("click", () => {
  const text = verse.filter((l) => l.trim()).join("\n");
  if (!text || !navigator.clipboard) return;
  navigator.clipboard.writeText(text).then(() => {
    const original = el.copyVerse.textContent;
    el.copyVerse.textContent = "Copied!";
    setTimeout(() => (el.copyVerse.textContent = original), 900);
  });
});

// ---------- Spelling check for the verse ----------

el.checkSpelling.addEventListener("click", checkVerseSpelling);

async function checkVerseSpelling() {
  const words = [
    ...new Set(
      verse.flatMap((line) => (line.toLowerCase().match(/[a-z']+/g) || []).map((w) => w.replace(/'/g, "")))
    ),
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

// ---------- Scheme ----------

function updateScheme() {
  const groups = new Map();
  const labels = verse.map((line) => {
    const word = lastWord(line);
    if (!word) return "·";
    const key = rhymeKey(word);
    if (!groups.has(key)) groups.set(key, groups.size < 26 ? String.fromCharCode(65 + groups.size) : "*");
    return groups.get(key);
  });

  const hasContent = verse.some((l) => l.trim());
  el.scheme.textContent = hasContent ? `Scheme (approx.): ${labels.join(" ")}` : "";
}

// ---------- Init ----------
renderLines();
