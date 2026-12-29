# NTK Spell Checker — web version (தமிழ் எழுத்துப்பிழை திருத்தி)

Tamil spelling, sandhi (சந்திப்பிழை) and grammar checker that runs entirely in the browser.
Works inside a Blogger/Blogspot post or any web page. No server needed.

## Add to a Blogger post
In the post editor switch to **HTML view** and paste:

```html
<div id="ntk-app"></div>
<script src="https://cdn.jsdelivr.net/gh/rashlak/ntk-spell-checker-web@main/ntk.js"></script>
```

## Features
- Spelling check with suggestions (Tamil confusion pairs ல/ள/ழ, ன/ண/ந, ர/ற, vowel length, joining consonants)
- Sandhi check (வல்லினம் மிகும் / மிகா) and extensive grammar mode (மொழிமுதல், மொழியிறுதி, மெய்ம்மயக்கம்)
- Self-correct, tap a highlighted word to fix it
- Font choice and size, personal dictionary (add / remove / restore words; saved in the reader's browser)

## Files
- `ntk.js` — the checker and its user interface
- `ta_words.txt.gz` — word list (~700k forms), built by `.github/workflows/build-dictionary.yml`
- `scripts/build_words.py` — word-list builder
- `demo.html` — test page

## Word-list sources and licences
- LibreOffice / Thamizha `ta_IN` Hunspell dictionary — MPL 1.1
- [open-tamil](https://github.com/Ezhil-Language-Foundation/open-tamil) TamilVU word list, nouns and corpus frequencies — MIT
- [neechalkaran/Tamil-corpus](https://github.com/neechalkaran/Tamil-corpus) — root words, Tamil Lexicon, Winslow, Fabricius,
  Kadirvelu, McAlpin, Wiktionary, TVA terminology, Sorkuvai, and Creative Commons blog texts
  (badriseshadri.in CC BY 2.5 IN, gnutamil CC BY 3.0, vaiyan CC BY-SA 4.0, tech.neechalkaran.com copyleft).
  The non-commercial and unlicensed blog lists in that corpus are not used.
Licence texts are in `licenses/` after the word list is built.
