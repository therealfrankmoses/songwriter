# Rhyme Builder

A static web app for finding rhymes, breaking words into syllables, playing with words, checking spelling, and building verses line by line. No build step and no backend.

## Features

**Word Lab**
- **Spelling check:** if a word isn't in the dictionary, it suggests "Did you mean" corrections.
- **Syllables and beat:** a syllable count, an approximate syllable split (for example `ca-ke` or `lit-tle`), and the stress pattern (● stressed, ○ unstressed).
- **Usage:** a popularity label and frequency, plus a short definition.
- **Rhymes in three tiers:** perfect (same ending), close (nearly the same ending), and distant (slant rhymes). Each word shows a ✓ beat badge when its stress pattern matches yours. Filter by syllable count.
- **Wordplay:** hidden rhymes (words with the rhyme sound inside them), compounds and words built around your word, associations, opposites, and homophones for puns.
- **Word details:** click any word to see its definition, opposite, associations, and search links.
- **Pop culture:** Datamuse has no pop-culture data, so this section links to Wikipedia, Genius, and Know Your Meme searches for the word.

**Verse builder**
- Write lines, press **Rhymes** on a line to swap in a rhyme for its last word, and press **Check spelling** to flag words that may be misspelled.
- The rhyme scheme (AABB-style) is approximate, based on word endings.
- The verse is saved in your browser and can be copied as text.

## Data sources

- Rhymes, definitions, frequency, stress, associations, opposites, homophones, spelling suggestions: [Datamuse API](https://www.datamuse.com/api/), called from the browser.
- Syllable splits and the rhyme scheme are heuristics based on spelling, so they can be wrong for some words.

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Test the helpers

The spelling-based logic lives in `lib.js` and can be checked with Node:

```bash
node -e 'const L=require("./lib.js"); console.log(L.splitSyllables("castle"), L.rhymeKey("light"))'
```

## Deploy on GitHub Pages

1. Create a new repository on GitHub (for example `rhyme-builder`) and push these files to its `main` branch.
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*, choose `main` and `/ (root)`, then save.
4. The site will be live at `https://<your-username>.github.io/rhyme-builder/` after a minute or two.

```bash
git init
git add .
git commit -m "Initial rhyme builder"
git branch -M main
git remote add origin https://github.com/<your-username>/rhyme-builder.git
git push -u origin main
```

## Files

| File         | Purpose                                              |
| ------------ | ---------------------------------------------------- |
| `index.html` | Page structure                                       |
| `style.css`  | Styling                                              |
| `lib.js`     | Pure helpers: parsing, syllable split, rhyme keys    |
| `app.js`     | API calls, Word Lab, verse builder, spelling check   |
| `README.md`  | This file                                            |
