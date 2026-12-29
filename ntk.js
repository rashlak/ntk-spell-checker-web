/*!
 * NTK Spell Checker (web) — offline-in-browser Tamil spelling, sandhi and grammar checker.
 * Embed: <div id="ntk-app"></div><script src="https://cdn.jsdelivr.net/gh/rashlak/ntk-spell-checker-web@main/ntk.js"></script>
 * Word list sources: LibreOffice ta_IN (MPL 1.1), open-tamil (MIT), neechalkaran/Tamil-corpus (see README).
 */
(function () {
  'use strict';
  var BASE = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^\/]*$/, '') : 'https://cdn.jsdelivr.net/gh/rashlak/ntk-spell-checker-web@main/';
  })();
  var TAMIL_WORD = /[\u0B80-\u0BFF]+/g;
  var PULLI = '\u0BCD';

  /* ------------------------------------------------------------------ engine */
  var E = {
    blob: null, offs: null, count: 0,
    user: new Set(), blocked: new Set(),
    loaded: false,

    loadPrefs: function () {
      try {
        this.user = new Set(JSON.parse(localStorage.getItem('ntk_user') || '[]'));
        this.blocked = new Set(JSON.parse(localStorage.getItem('ntk_blocked') || '[]'));
      } catch (e) {}
    },
    savePrefs: function () {
      try {
        localStorage.setItem('ntk_user', JSON.stringify(Array.from(this.user)));
        localStorage.setItem('ntk_blocked', JSON.stringify(Array.from(this.blocked)));
      } catch (e) {}
    },

    load: function (onProgress) {
      var self = this;
      this.loadPrefs();
      return fetch(BASE + 'ta_words.txt.gz').then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var total = +r.headers.get('content-length') || 0, got = 0;
        var reader = r.body.getReader();
        var counted = new ReadableStream({
          pull: function (ctl) {
            return reader.read().then(function (res) {
              if (res.done) { ctl.close(); return; }
              got += res.value.length;
              if (onProgress && total) onProgress(got / total);
              ctl.enqueue(res.value);
            });
          }
        });
        // jsDelivr may already have decoded the gzip; check the magic bytes first
        return new Response(counted).arrayBuffer();
      }).then(function (buf) {
        var b = new Uint8Array(buf);
        if (b[0] === 0x1f && b[1] === 0x8b) {
          var ds = new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')));
          return ds.text();
        }
        return new TextDecoder('utf-8').decode(buf);
      }).then(function (text) {
        var n = 0, i;
        for (i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
        var offs = new Int32Array(n + 2), c = 0, start = 0;
        for (i = 0; i <= text.length; i++) {
          if (i === text.length || text.charCodeAt(i) === 10) {
            if (i > start) offs[c++] = start;
            start = i + 1;
          }
        }
        // each word i spans offs[i] .. (offs[i+1]-1) (minus the newline)
        self.blob = text; self.offs = offs; self.count = c;
        offs[c] = text.length + 1;
        self.loaded = true;
      });
    },

    wordAt: function (i) { return this.blob.substring(this.offs[i], this.offs[i + 1] - 1); },
    cmpAt: function (i, w) {
      var b = this.blob, s = this.offs[i], len = this.offs[i + 1] - 1 - s, m = Math.min(len, w.length);
      for (var k = 0; k < m; k++) {
        var d = b.charCodeAt(s + k) - w.charCodeAt(k);
        if (d) return d;
      }
      return len - w.length;
    },
    inDict: function (w) {
      var lo = 0, hi = this.count - 1;
      while (lo <= hi) {
        var mid = (lo + hi) >>> 1, c = this.cmpAt(mid, w);
        if (c === 0) return true;
        if (c < 0) lo = mid + 1; else hi = mid - 1;
      }
      return false;
    },
    known: function (w) { return !this.blocked.has(w) && (this.user.has(w) || this.inDict(w)); },

    SUFFIXES: ['களுடைய', 'களுக்கு', 'களிடம்', 'களால்', 'களில்', 'களின்', 'களை', 'களும்', 'கள்',
      'த்திற்கு', 'த்துக்கு', 'த்தில்', 'த்தின்', 'த்தால்', 'த்தை', 'த்தோடு', 'த்துடன்',
      'க்கு', 'உடைய', 'ுடைய', 'ுடன்', 'ோடு', 'ிடம்', 'ிலிருந்து', 'ிலும்', 'ில்', 'ின்', 'ால்',
      'ுக்கு', 'ிற்கு', 'ை', 'ும்', 'ோ', 'ே', 'ா', 'தான்', 'ாவது', 'ாக', 'ான', 'ிலே', 'ிடமிருந்து',
      'ாகவும்', 'ாகவே', 'ையும்', 'ையே', 'ிடத்தில்', 'ுக்குள்', 'ிற்குள்'],
    stemOk: function (s) {
      return s.length >= 2 && (this.known(s) || this.known(s + 'ம்') || this.known(s + 'ு') ||
        this.known(s + '்') || this.known(s + 'ி') || this.known(s + 'ை'));
    },
    morphKnown: function (w, depth) {
      depth = depth || 0;
      if (this.known(w)) return true;
      if (depth >= 2) return false;
      for (var i = 0; i < this.SUFFIXES.length; i++) {
        var suf = this.SUFFIXES[i];
        if (w.length > suf.length + 1 && w.slice(-suf.length) === suf) {
          var st = w.slice(0, -suf.length);
          if (this.stemOk(st)) return true;
          if (depth === 0 && st.length > 3 &&
            (this.morphKnown(st, 1) || this.morphKnown(st + 'ு', 1) || this.morphKnown(st + 'ம்', 1))) return true;
        }
      }
      return false;
    },
    isCorrect: function (w) {
      if (!this.loaded) return true;
      if (!/^[\u0B80-\u0BFF]+$/.test(w)) return true;
      if (this.blocked.has(w)) return false;
      if (this.morphKnown(w)) return true;
      if (w.length > 3 && w[w.length - 1] === PULLI && 'கசதப'.indexOf(w[w.length - 2]) >= 0)
        return this.morphKnown(w.slice(0, -2));
      return false;
    },

    CONS: 'கசடதபறஙஞணநமனயரலவழள',
    ALPHABET: 'அஆஇஈஉஊஎஏஐஒஓஔகஙசஞடணதநபமயரலவழளறனஜஷஸஹாிீுூெேைொோௌ்',
    REP: [['ன்ர', 'ன்ற'], ['ன்ட', 'ண்ட'], ['ரை', 'றை'], ['றை', 'ரை'], ['ரம்', 'றம்'], ['றம்', 'ரம்'],
      ['ன்', 'ண்'], ['ண்', 'ன்'], ['ன', 'ண'], ['ண', 'ன'], ['ந', 'ன'], ['ன', 'ந'],
      ['ல்', 'ள்'], ['ள்', 'ல்'], ['ல', 'ள'], ['ள', 'ல'], ['ழ', 'ள'], ['ள', 'ழ'], ['ழ', 'ல'], ['ல', 'ழ'],
      ['ர', 'ற'], ['ற', 'ர'], ['ர்', 'ற்'], ['ற்', 'ர்'],
      ['ொ', 'ோ'], ['ோ', 'ொ'], ['ெ', 'ே'], ['ே', 'ெ'], ['ி', 'ீ'], ['ீ', 'ி'], ['ு', 'ூ'], ['ூ', 'ு'],
      ['ை', 'ே'], ['ஐ', 'அய்'], ['ை', 'ய்'], ['ஔ', 'அவ்']],
    repVariants: function (w) {
      var out = new Set();
      for (var i = 0; i < this.REP.length; i++) {
        var a = this.REP[i][0], b = this.REP[i][1], idx = w.indexOf(a);
        while (idx >= 0) { out.add(w.slice(0, idx) + b + w.slice(idx + a.length)); idx = w.indexOf(a, idx + 1); }
      }
      out.delete(w); return out;
    },
    edits1: function (w) {
      var out = new Set(), A = this.ALPHABET;
      for (var i = 0; i <= w.length; i++) {
        var l = w.slice(0, i), r = w.slice(i);
        if (r) out.add(l + r.slice(1));
        if (r.length > 1) out.add(l + r[1] + r[0] + r.slice(2));
        for (var k = 0; k < A.length; k++) {
          if (r) out.add(l + A[k] + r.slice(1));
          out.add(l + A[k] + r);
        }
        // insert a joining consonant (e.g. வாழைபழம் → வாழைப்பழம்) or drop one
        for (var c = 0; c < this.CONS.length; c++) out.add(l + this.CONS[c] + '்' + r);
        if (r.length > 1 && r[1] === '்') out.add(l + r.slice(2));
      }
      out.delete(w); return out;
    },
    /* a candidate must be a well-formed Tamil letter sequence */
    wellFormed: function (w) {
      return !/^[\u0BBE-\u0BCD]/.test(w) && !/[\u0BBE-\u0BCD][\u0BBE-\u0BCD]/.test(w) &&
        !/[அ-ஔ][\u0BBE-\u0BCD]/.test(w);
    },
    suggest: function (word, max) {
      max = max || 6;
      var self = this, score = new Map();
      function add(c, s) { if (self.wellFormed(c) && self.isCorrect(c)) { s += self.known(c) ? 0.5 : 0; score.set(c, Math.max(score.get(c) || 0, s)); } }
      var rep = this.repVariants(word);
      rep.forEach(function (c) { add(c, 5); });
      rep.forEach(function (r) { self.repVariants(r).forEach(function (c) { add(c, 4); }); });
      this.edits1(word).forEach(function (c) { add(c, 3); });
      if (score.size < max) rep.forEach(function (r) { self.edits1(r).forEach(function (c) { add(c, 1); }); });
      return Array.from(score.entries()).sort(function (a, b) {
        return (b[1] - a[1]) || (Math.abs(a[0].length - word.length) - Math.abs(b[0].length - word.length)) ||
          ((self.known(a[0]) ? 0 : 1) - (self.known(b[0]) ? 0 : 1));
      }).slice(0, max).map(function (e) { return e[0]; });
    },

    addWord: function (w) { this.blocked.delete(w); if (!this.inDict(w)) this.user.add(w); this.savePrefs(); },
    removeWord: function (w) { this.user.delete(w); if (this.inDict(w)) this.blocked.add(w); this.savePrefs(); },
    restoreWord: function (w) { this.blocked.delete(w); this.savePrefs(); },
    search: function (q, max) {
      max = max || 200;
      if (!q || !this.loaded) return [];
      var out = new Set(), self = this;
      Array.from(this.user).filter(function (w) { return w.indexOf(q) >= 0; }).sort().forEach(function (w) { out.add(w); });
      var lo = 0, hi = this.count;
      while (lo < hi) { var mid = (lo + hi) >>> 1; if (this.cmpAt(mid, q) < 0) lo = mid + 1; else hi = mid; }
      for (var i = lo; i < this.count && out.size < max; i++) {
        var w = this.wordAt(i); if (w.indexOf(q) !== 0) break; out.add(w);
      }
      var from = 0;
      while (out.size < max) {
        var p = this.blob.indexOf(q, from); if (p < 0) break;
        var l = 0, h = this.count - 1;
        while (l < h) { var m = (l + h + 1) >>> 1; if (this.offs[m] <= p) l = m; else h = m - 1; }
        var end = this.offs[l + 1] - 1;
        if (p + q.length <= end) out.add(this.wordAt(l));
        from = Math.max(p + 1, end + 1);
      }
      return Array.from(out).slice(0, max);
    }
  };

  function words(text) {
    var out = [], m; TAMIL_WORD.lastIndex = 0;
    while ((m = TAMIL_WORD.exec(text))) out.push({ w: m[0], s: m.index, e: m.index + m[0].length });
    return out;
  }
  function endsAny(w, list) { for (var i = 0; i < list.length; i++) if (w.slice(-list[i].length) === list[i]) return true; return false; }

  /* ------------------------------------------------------------------ sandhi */
  var S = (function () {
    var VALL = 'கசதப';
    var DOUBLE_AFTER = new Set(['அந்த', 'இந்த', 'எந்த', 'அங்கு', 'இங்கு', 'எங்கு', 'அப்படி', 'இப்படி', 'எப்படி',
      'அப்போது', 'இப்போது', 'போய்', 'ஆய்', 'எனக்கு', 'உனக்கு', 'நமக்கு', 'தனக்கு', 'எனவும்', 'என', 'இனி', 'தனி', 'புதிய']);
    var base = ['அது', 'இது', 'எது', 'அவை', 'இவை', 'எவை', 'ஒரு', 'என்று', 'அன்று', 'இன்று', 'நாம்', 'நான்',
      'அவன்', 'அவள்', 'அவர்', 'சில', 'பல', 'மிக', 'எல்லா', 'வந்த', 'சென்ற'];
    var NO_DOUBLE = new Set(base.concat(base.map(function (w) { return w.replace(/ு$/, ''); })));
    var HARD_U = ['ச்சு', 'ட்டு', 'த்து', 'ப்பு', 'ற்று'], SOFT_U = ['ங்கு', 'ஞ்சு', 'ண்டு', 'ந்து', 'ம்பு', 'ன்று'];
    function need(w) {
      if (DOUBLE_AFTER.has(w)) return [true, 'சுட்டு/வினாச் சொல்லுக்குப் பின் வல்லினம் மிகும்'];
      if (/க்கு$/.test(w)) return [true, 'நான்காம் வேற்றுமை (கு) உருபுக்குப் பின் வல்லினம் மிகும்'];
      if (endsAny(w, HARD_U) && w.length > 3) return [true, 'வன்தொடர்க் குற்றியலுகரத்தின் பின் வல்லினம் மிகும் (எ.கா. படித்துப் பார்)'];
      if (/ாக$/.test(w) && w.length > 3) return [true, "'ஆக' என முடியும் சொல்லுக்குப் பின் வல்லினம் மிகும்"];
      if (/(க்க|ட்ட|ற்ற)$/.test(w) && w.length > 3) return [true, 'செய என்னும் வினையெச்சத்துக்குப் பின் வல்லினம் மிகும்'];
      if (/ை$/.test(w) && w.length > 3) return [false, 'இரண்டாம் வேற்றுமை (ஐ) உருபு எனில் வல்லினம் மிகும் — சரிபார்க்கவும்'];
      return null;
    }
    return function (text) {
      var t = words(text), out = [];
      for (var i = 0; i < t.length - 1; i++) {
        var cur = t[i], nxt = t[i + 1], gap = text.slice(cur.e, nxt.s);
        if (!gap || /\S|\n/.test(gap)) continue;
        var w = cur.w, n = nxt.w, f = n[0];
        if (VALL.indexOf(f) < 0 || n[1] === PULLI) continue;
        var ottru = f + PULLI;
        var endsO = w.length > 2 && w[w.length - 1] === PULLI && VALL.indexOf(w[w.length - 2]) >= 0;
        var b = endsO ? w.slice(0, -2) : w;
        if (endsO) {
          if (NO_DOUBLE.has(b) || endsAny(b, SOFT_U))
            out.push({ s: cur.s, e: cur.e, w: w, r: b, msg: 'இச்சொல்லுக்குப் பின் வல்லினம் மிகாது', sure: true });
          else if (w[w.length - 2] !== f)
            out.push({ s: cur.s, e: cur.e, w: w, r: b + ottru, msg: 'ஒற்று அடுத்த சொல்லின் முதல் எழுத்தோடு பொருந்த வேண்டும்', sure: true });
          continue;
        }
        if (NO_DOUBLE.has(w) || endsAny(w, SOFT_U)) continue;
        var nd = need(w); if (!nd) continue;
        out.push({ s: cur.s, e: cur.e, w: w, r: w + ottru, msg: nd[1], sure: nd[0] });
      }
      return out;
    };
  })();

  /* ------------------------------------------------------------------ grammar */
  var G = (function () {
    var GRANTHA = /[ஜஷஸஹஶ]/, VALL = 'கசடதபற';
    var ALLOWED = { 'க': 'க', 'ச': 'ச', 'த': 'த', 'ப': 'ப', 'ட': 'டகசப', 'ற': 'றகசப', 'ங': 'கங', 'ஞ': 'சஞய',
      'ந': 'தநய', 'ம': 'பமயவ', 'ண': 'டணகசஞபமயவ', 'ன': 'றனகசஞபமயவ', 'ய': 'கசதபஞநமவஙய',
      'ர': 'கசதபஞநமவஙய', 'ழ': 'கசதபஞநமவங', 'ல': 'லகசபவய', 'ள': 'ளகசபவய', 'வ': 'வ' };
    var FIX = [['ன்ட', 'ண்ட'], ['ன்ர', 'ன்ற'], ['ண்ற', 'ன்ற'], ['ண்த', 'ண்ட'], ['ன்த', 'ந்த'], ['ம்த', 'ந்த'],
      ['ங்ச', 'ஞ்ச'], ['ல்ற', 'ற்ற'], ['ள்ட', 'ட்ட']];
    function checkWord(w) {
      if (w[0] === 'ன') return ['ந' + w.slice(1), "மொழிமுதல்: 'ன' சொல்லின் முதலில் வராது — 'ந' ஆக இருக்கலாம்"];
      if ('ணறழளங'.indexOf(w[0]) >= 0) return [null, "மொழிமுதல்: '" + w[0] + "' சொல்லின் முதலில் வராது"];
      if (w[1] === PULLI) return [null, 'மொழிமுதல்: மெய்யெழுத்து சொல்லின் முதலில் வராது'];
      if (/ந்$/.test(w)) return [w.slice(0, -2) + 'ன்', "மொழியிறுதி: 'ந்' சொல்லின் இறுதியில் வராது — 'ன்' ஆக இருக்கலாம்"];
      for (var i = 1; i < w.length; i++)
        if (w[i] === 'ந' && w[i - 1] !== PULLI && w[i + 1] !== PULLI)
          return [w.slice(0, i) + 'ன' + w.slice(i + 1), "சொல்லின் இடையில் 'ந' வராது ('ந்த', 'ந்ந' தவிர) — 'ன' ஆக இருக்கலாம்"];
      for (var f = 0; f < FIX.length; f++) {
        var j = w.indexOf(FIX[f][0]);
        if (j >= 0) return [w.slice(0, j) + FIX[f][1] + w.slice(j + FIX[f][0].length),
          "மெய்ம்மயக்கம்: '" + FIX[f][0] + "' தவறு — '" + FIX[f][1] + "' எனத் திருத்தவும்"];
      }
      for (var k = 0; k < w.length - 2; k++) {
        if (w[k + 1] !== PULLI) continue;
        var c1 = w[k], c2 = w[k + 2];
        if (c2 === PULLI) continue;
        if (w[k + 3] === PULLI && 'யரழ'.indexOf(c1) < 0) return [null, "மெய்ம்மயக்கம்: '" + c1 + PULLI + c2 + PULLI + "' என மூன்று மெய்கள் தொடர்ந்து வராது"];
        var al = ALLOWED[c1];
        if (al && al.indexOf(c2) < 0) return [null, "மெய்ம்மயக்கம்: '" + c1 + PULLI + "' பின் '" + c2 + "' வராது"];
      }
      return null;
    }
    return function (text) {
      var out = [];
      words(text).forEach(function (t, idx, all) {
        var w = t.w;
        if (w.length < 2 || GRANTHA.test(w)) return;
        var r = E.isCorrect(w) ? null : checkWord(w);
        if (r) { out.push({ s: t.s, e: t.e, w: w, r: r[0], msg: r[1] }); return; }
        if (w.length > 2 && w[w.length - 1] === PULLI && VALL.indexOf(w[w.length - 2]) >= 0) {
          var nx = all[idx + 1], gap = nx ? text.slice(t.e, nx.s) : null;
          var ok = nx && gap && !/\S|\n/.test(gap) && nx.w[0] === w[w.length - 2];
          if (!ok) out.push({ s: t.s, e: t.e, w: w, r: w.slice(0, -2),
            msg: "மொழியிறுதி: வல்லின மெய் '" + w[w.length - 2] + PULLI + "' சொல்லின் இறுதியில் வராது (அடுத்த சொல் '" + w[w.length - 2] + "' எழுத்தில் தொடங்கினால் மட்டும் வரும்)" });
        }
      });
      return out;
    };
  })();

  function spellIssues(text) {
    return words(text).filter(function (t) { return !E.isCorrect(t.w); })
      .map(function (t) { return { s: t.s, e: t.e, w: t.w, sugg: E.suggest(t.w) }; });
  }
  function applyFixes(text, fixes) {
    fixes.sort(function (a, b) { return b.s - a.s; });
    var last = Infinity;
    fixes.forEach(function (f) { if (f.e <= last) { text = text.slice(0, f.s) + f.r + text.slice(f.e); last = f.s; } });
    return text;
  }
  function autoCorrect(text, sp, sd, gr) {
    var n = 0, f;
    if (gr) { f = G(text).filter(function (i) { return i.r; }); text = applyFixes(text, f); n += f.length; }
    if (sp) { f = spellIssues(text).filter(function (i) { return i.sugg.length; }).map(function (i) { return { s: i.s, e: i.e, r: i.sugg[0] }; }); text = applyFixes(text, f); n += f.length; }
    if (sd) { f = S(text).filter(function (i) { return i.sure; }); text = applyFixes(text, f); n += f.length; }
    return [text, n];
  }

  /* ------------------------------------------------------------------ UI */
  var FONTS = [['இயல்பு', ''], ['Mukta Malar', 'Mukta Malar'], ['Hind Madurai', 'Hind Madurai'], ['Catamaran', 'Catamaran'],
    ['Meera Inimai', 'Meera Inimai'], ['Pavanam', 'Pavanam'], ['Kavivanar', 'Kavivanar'], ['Noto Serif Tamil', 'Noto Serif Tamil']];

  var CSS = '.ntk{font-family:"Noto Sans Tamil","Latha",sans-serif;max-width:900px;margin:0 auto;color:#222;box-sizing:border-box}' +
    '.ntk *{box-sizing:border-box}' +
    '.ntk-bar{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:6px 0;font-size:13px}' +
    '.ntk-bar label{display:inline-flex;align-items:center;gap:4px;cursor:pointer}' +
    '.ntk button{font:inherit;font-size:13px;padding:6px 10px;border-radius:6px;border:1px solid #b71c1c;background:#fff;color:#b71c1c;cursor:pointer}' +
    '.ntk button.ntk-p{background:#b71c1c;color:#fff}.ntk button:disabled{opacity:.5;cursor:default}' +
    '.ntk select{font:inherit;font-size:13px;padding:4px}' +
    '.ntk-wrap{position:relative;height:300px;border:1px solid #9e9e9e;border-radius:6px;background:#fffdf7;overflow:hidden;resize:vertical}' +
    '.ntk-back,.ntk-ta{position:absolute;inset:0;margin:0;padding:10px;border:0;font:inherit;font-size:18px;line-height:1.7;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:break-word;overflow:auto;letter-spacing:normal}' +
    '.ntk-back{color:transparent;pointer-events:none}' +
    '.ntk-ta{background:transparent;color:#1a1a1a;resize:none;outline:none;width:100%;height:100%}' +
    '.ntk-back mark{color:transparent;border-radius:2px;padding:0}' +
    '.ntk-back mark.sp{background:rgba(229,57,53,.28);box-shadow:inset 0 -2px #c62828}' +
    '.ntk-back mark.sd{background:rgba(251,140,0,.28);box-shadow:inset 0 -2px #ef6c00}' +
    '.ntk-back mark.sd2{background:rgba(253,216,53,.30);box-shadow:inset 0 -2px #f9a825}' +
    '.ntk-back mark.gr{background:rgba(171,71,188,.22);box-shadow:inset 0 -2px #8e24aa}' +
    '.ntk-sum{font-size:13px;margin:4px 0;min-height:18px}.ntk-st{font-size:11px;color:#777}' +
    '.ntk-pop{position:fixed;z-index:99999;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.3);padding:14px;min-width:260px;max-width:92vw;max-height:80vh;overflow:auto;font-size:15px;color:#222}' +
    '.ntk-pop h4{margin:0 0 8px;font-size:17px}.ntk-pop p{margin:4px 0 10px;font-size:13px;color:#444}' +
    '.ntk-pop .ntk-opt{display:block;width:100%;text-align:left;margin:4px 0;border-color:#ddd;color:#222}' +
    '.ntk-shade{position:fixed;inset:0;background:rgba(0,0,0,.25);z-index:99998}' +
    '.ntk-dict input{width:100%;padding:8px;font-size:16px;border:1px solid #9e9e9e;border-radius:6px}' +
    '.ntk-dict ul{list-style:none;padding:0;margin:6px 0;max-height:45vh;overflow:auto}' +
    '.ntk-dict li{padding:6px 4px;border-bottom:1px solid #eee;cursor:pointer}.ntk-dict li.rm{opacity:.5;text-decoration:line-through}' +
    '.ntk-cr{font-size:11px;color:#888;margin-top:8px}.ntk-cr a{color:#888}';

  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) { return s.replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }

  function mount(root) {
    if (!document.getElementById('ntk-css')) {
      var st = el('style', { id: 'ntk-css' }); st.textContent = CSS; document.head.appendChild(st);
      var gf = el('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+Tamil&family=Mukta+Malar&family=Hind+Madurai&family=Catamaran&family=Meera+Inimai&family=Pavanam&family=Kavivanar&family=Noto+Serif+Tamil&display=swap' });
      document.head.appendChild(gf);
    }
    root.classList.add('ntk');
    root.innerHTML =
      '<div class="ntk-bar">' +
      '<label><input type="checkbox" class="o-sp" checked>எழுத்துப்பிழை</label>' +
      '<label><input type="checkbox" class="o-sd" checked>சந்திப்பிழை</label>' +
      '<label><input type="checkbox" class="o-gr">விரிவான (இலக்கணம்)</label>' +
      '</div><div class="ntk-bar">எழுத்துரு: <select class="o-font"></select>' +
      '<button class="b-sm" title="சிறிய எழுத்து">A−</button><button class="b-bg" title="பெரிய எழுத்து">A+</button>' +
      '<button class="b-dict">📖 அகராதி</button></div>' +
      '<div class="ntk-wrap"><div class="ntk-back"></div>' +
      '<textarea class="ntk-ta" spellcheck="false" placeholder="தமிழ் உரையை இங்கே தட்டச்சு செய்யவும் அல்லது ஒட்டவும்"></textarea></div>' +
      '<div class="ntk-sum"></div>' +
      '<div class="ntk-bar"><button class="ntk-p b-chk" disabled>திருத்துக</button><button class="ntk-p b-auto" disabled>சுயதிருத்தம்</button>' +
      '<button class="b-copy">நகலெடு</button><button class="b-clr">அழி</button></div>' +
      '<div class="ntk-st">அகராதி ஏற்றப்படுகிறது…</div>' +
      '<div class="ntk-cr">NTK Spell Checker · சொற்கள்: LibreOffice ta_IN (MPL 1.1), open-tamil (MIT), ' +
      '<a href="https://github.com/neechalkaran/Tamil-corpus" target="_blank" rel="noopener">Neechalkaran Tamil-corpus</a> (CC BY / BY-SA) · ' +
      '<a href="https://github.com/rashlak/ntk-spell-checker-web" target="_blank" rel="noopener">மூலக் குறியீடு</a></div>';

    function q(c) { return root.querySelector(c); }
    var ta = q('.ntk-ta'), back = q('.ntk-back'), sum = q('.ntk-sum'), stat = q('.ntk-st');
    var oSp = q('.o-sp'), oSd = q('.o-sd'), oGr = q('.o-gr'), fontSel = q('.o-font');
    var issues = [], timer = null;

    function pref(k, d) { try { var v = localStorage.getItem('ntk_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
    function setPref(k, v) { try { localStorage.setItem('ntk_' + k, JSON.stringify(v)); } catch (e) {} }

    oSp.checked = pref('sp', true); oSd.checked = pref('sd', true); oGr.checked = pref('gr', false);
    [oSp, oSd, oGr].forEach(function (c) { c.addEventListener('change', function () {
      setPref('sp', oSp.checked); setPref('sd', oSd.checked); setPref('gr', oGr.checked); check();
    }); });

    FONTS.forEach(function (f, i) { var o = el('option', { value: i }, f[0]); fontSel.appendChild(o); });
    var size = pref('size', 18);
    function applyFont() {
      var f = FONTS[+fontSel.value] || FONTS[0];
      var fam = (f[1] ? '"' + f[1] + '",' : '') + '"Noto Sans Tamil","Latha",sans-serif';
      [ta, back].forEach(function (x) { x.style.fontFamily = fam; x.style.fontSize = size + 'px'; });
    }
    fontSel.value = pref('font', 0); applyFont();
    fontSel.addEventListener('change', function () { setPref('font', +fontSel.value); applyFont(); });
    q('.b-sm').onclick = function () { size = Math.max(12, size - 1); setPref('size', size); applyFont(); };
    q('.b-bg').onclick = function () { size = Math.min(34, size + 1); setPref('size', size); applyFont(); };

    function render() {
      var text = ta.value, html = '', pos = 0;
      issues.sort(function (a, b) { return a.s - b.s; });
      issues.forEach(function (i) {
        if (i.s < pos) return;
        html += esc(text.slice(pos, i.s)) + '<mark class="' + i.cls + '">' + esc(text.slice(i.s, i.e)) + '</mark>';
        pos = i.e;
      });
      back.innerHTML = html + esc(text.slice(pos)) + '\n';
      back.scrollTop = ta.scrollTop;
    }
    function check(loud) {
      if (!E.loaded) return;
      var text = ta.value, list = [], taken = {};
      function addAll(arr, cls, kind) { arr.forEach(function (i) { if (taken[i.s]) return; taken[i.s] = 1;
        list.push({ s: i.s, e: i.e, w: i.w, cls: typeof cls === 'function' ? cls(i) : cls, kind: kind, d: i }); }); }
      var gr = oGr.checked ? G(text) : [], sp = oSp.checked ? spellIssues(text) : [], sd = oSd.checked ? S(text) : [];
      addAll(gr.filter(function (i) { return i.r; }), 'gr', 'gr');
      addAll(sp, 'sp', 'sp');
      addAll(sd, function (i) { return i.sure ? 'sd' : 'sd2'; }, 'sd');
      addAll(gr.filter(function (i) { return !i.r; }), 'gr', 'gr');
      issues = list; render();
      var parts = [];
      if (oSp.checked) parts.push('எழுத்து: ' + sp.length);
      if (oSd.checked) parts.push('சந்தி: ' + sd.length);
      if (oGr.checked) parts.push('இலக்கணம்: ' + gr.length);
      sum.innerHTML = list.length ? parts.join(' &nbsp; ') + ' — <span style="color:#c62828">சிவப்பு: எழுத்து</span>, <span style="color:#ef6c00">ஆரஞ்சு: சந்தி</span>, <span style="color:#8e24aa">ஊதா: இலக்கணம்</span> (சொல்லைத் தொட்டுத் திருத்தவும்)'
        : (text.trim() ? 'பிழைகள் இல்லை ✓' : '');
    }

    ta.addEventListener('input', function () {
      issues = issues.filter(function () { return false; }); render();
      clearTimeout(timer); timer = setTimeout(check, 900);
    });
    ta.addEventListener('scroll', function () { back.scrollTop = ta.scrollTop; });

    function replaceAt(i, r) {
      if (ta.value.slice(i.s, i.e) !== i.w) return;
      ta.value = ta.value.slice(0, i.s) + r + ta.value.slice(i.e);
      check();
    }

    function popup(title, msg, opts) {
      var shade = el('div', { 'class': 'ntk-shade' }), box = el('div', { 'class': 'ntk-pop ntk' });
      box.appendChild(el('h4', null, esc(title)));
      if (msg) box.appendChild(el('p', null, msg));
      function close() { shade.remove(); box.remove(); }
      opts.forEach(function (o) {
        var b = el('button', { 'class': 'ntk-opt' + (o.main ? ' ntk-p' : '') }, esc(o.t));
        b.onclick = function () { close(); if (o.f) o.f(); };
        box.appendChild(b);
      });
      shade.onclick = close;
      document.body.appendChild(shade); document.body.appendChild(box);
      return box;
    }

    function showIssue(i) {
      if (i.kind === 'sp') {
        var opts = i.d.sugg.map(function (s) { return { t: s, main: true, f: function () { replaceAt(i, s); } }; });
        if (!opts.length) opts.push({ t: '(பரிந்துரை இல்லை)' });
        opts.push({ t: '➕ அகராதியில் சேர்', f: function () { E.addWord(i.w); check(); } });
        opts.push({ t: 'புறக்கணி', f: function () { issues = issues.filter(function (x) { return x !== i; }); render(); } });
        popup('“' + i.w + '” — பரிந்துரைகள்', null, opts);
      } else {
        var o = [];
        if (i.d.r) o.push({ t: 'மாற்று: ' + i.d.r, main: true, f: function () { replaceAt(i, i.d.r); } });
        o.push({ t: 'புறக்கணி', f: function () { issues = issues.filter(function (x) { return x !== i; }); render(); } });
        popup(i.kind === 'sd' ? 'சந்திப்பிழை' : 'இலக்கணம்', esc(i.d.msg) + (i.d.r ? '<br><br>' + esc(i.w) + ' → ' + esc(i.d.r) : ''), o);
      }
    }
    ta.addEventListener('click', function () {
      setTimeout(function () {
        if (ta.selectionStart !== ta.selectionEnd) return;
        var p = ta.selectionStart;
        for (var k = 0; k < issues.length; k++) {
          var i = issues[k];
          if (p >= i.s && p <= i.e) { showIssue(i); return; }
        }
      }, 60);
    });

    q('.b-chk').onclick = function () { check(true); };
    q('.b-auto').onclick = function () {
      var r = autoCorrect(ta.value, oSp.checked, oSd.checked, oGr.checked);
      ta.value = r[0]; check(); stat.textContent = r[1] + ' திருத்தங்கள் செய்யப்பட்டன';
    };
    q('.b-copy').onclick = function () {
      ta.select();
      try { navigator.clipboard.writeText(ta.value); } catch (e) { document.execCommand('copy'); }
      stat.textContent = 'நகலெடுக்கப்பட்டது';
    };
    q('.b-clr').onclick = function () { ta.value = ''; issues = []; render(); sum.textContent = ''; };

    q('.b-dict').onclick = function () {
      var box = popup('அகராதி — தேடு / சேர் / நீக்கு', null, [{ t: 'மூடு' }]);
      var d = el('div', { 'class': 'ntk-dict' },
        '<input placeholder="சொல்லைத் தேடவும் (எ.கா. படி)"><div class="ntk-bar"><button class="ntk-p d-add">➕ சேர்</button>' +
        '<button class="d-mine">என் சொற்கள்</button><button class="d-rm">நீக்கியவை</button></div><div class="ntk-st d-info"></div><ul></ul>');
      box.insertBefore(d, box.lastChild);
      var inp = d.querySelector('input'), ul = d.querySelector('ul'), info = d.querySelector('.d-info'), t2 = null;
      function show(list, msg) {
        ul.innerHTML = ''; info.textContent = msg;
        list.forEach(function (w) {
          var rm = E.blocked.has(w), mine = E.user.has(w);
          var li = el('li', rm ? { 'class': 'rm' } : null, esc(w) + (mine ? ' <small>• என் சொல்</small>' : ''));
          li.onclick = function () {
            if (rm) { E.restoreWord(w); } else if (confirm('“' + w + '” ஐ அகராதியிலிருந்து நீக்கவா?')) { E.removeWord(w); }
            run(); check();
          };
          ul.appendChild(li);
        });
      }
      var mode = 'search';
      function run() {
        if (mode === 'mine') return show(Array.from(E.user).sort(), 'நீங்கள் சேர்த்தவை (தொட்டால் நீக்கப்படும்)');
        if (mode === 'rm') return show(Array.from(E.blocked).sort(), 'நீக்கியவை (தொட்டால் மீட்டெடுக்கப்படும்)');
        var v = inp.value.trim();
        if (!v) return show([], 'மொத்தம் ' + E.count + ' சொற்கள்');
        var r = E.search(v);
        show(r, r.length ? r.length + ' முடிவுகள் (சொல்லைத் தொட்டால் நீக்கப்படும்)' : '“' + v + '” அகராதியில் இல்லை — ➕ சேர்');
      }
      inp.oninput = function () { mode = 'search'; clearTimeout(t2); t2 = setTimeout(run, 250); };
      d.querySelector('.d-add').onclick = function () {
        var v = inp.value.trim();
        if (!/^[\u0B80-\u0BFF]+$/.test(v)) { info.textContent = 'தமிழ்ச் சொல்லை மட்டும் உள்ளிடவும் (இடைவெளி இல்லாமல்)'; return; }
        E.addWord(v); info.textContent = '“' + v + '” சேர்க்கப்பட்டது'; check();
      };
      d.querySelector('.d-mine').onclick = function () { mode = 'mine'; run(); };
      d.querySelector('.d-rm').onclick = function () { mode = 'rm'; run(); };
      run(); inp.focus();
    };

    E.load(function (p) { stat.textContent = 'அகராதி ஏற்றப்படுகிறது… ' + Math.round(p * 100) + '%'; })
      .then(function () {
        stat.textContent = 'அகராதி: ' + E.count + ' சொற்கள் • பிழையான சொல்லைத் தொட்டுத் திருத்தவும்';
        q('.b-chk').disabled = false; q('.b-auto').disabled = false;
        if (ta.value) check();
      })
      .catch(function (e) { stat.textContent = 'அகராதியை ஏற்ற முடியவில்லை: ' + e.message; });
  }

  window.NTK = { engine: E, sandhi: S, grammar: G, autoCorrect: autoCorrect, mount: mount };
  function boot() {
    var nodes = document.querySelectorAll('#ntk-app, .ntk-app');
    for (var i = 0; i < nodes.length; i++) if (!nodes[i].dataset.ntk) { nodes[i].dataset.ntk = 1; mount(nodes[i]); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
