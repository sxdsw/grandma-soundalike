/* The sound-alike translator, running in the browser.
   The same steps as lookup.to_english in Python, using the tables build_online.py exports:
     1. traditional -> simplified            (data/t2s.json)
     2. split Chinese into words like jieba   (data/seg.json)
     3. look each word up                     (data/words.json, then data/chars.json)
     4. put the English back together with the punctuation */
(function (root) {
  const PUNCT = { "，": ",", "。": ".", "？": "?", "！": "!", "：": ":", "；": ";", "、": ",",
    "“": '"', "”": '"', "‘": "'", "’": "'", "（": "(", "）": ")", "《": '"', "》": '"',
    "【": "[", "】": "]", "…": "...", "—": "-", "～": "~" };
  const OPENING = new Set(["“", "‘", "（", "《", "【", "(", "["]);
  const HAN = /[一-鿿]/;

  function createTranslator({ words, chars, t2s, seg }) {
    const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);
    const freq = seg.freq, logtotal = seg.logtotal;
    let maxLen = 1;
    for (const w in freq) if (w.length > maxLen) maxLen = w.length;

    // jieba's split: every dictionary word that could start at each position (the DAG),
    // then the most likely path through them, chosen from the end backwards
    function cut(sentence) {
      const n = sentence.length, dag = [];
      for (let k = 0; k < n; k++) {
        const ends = [];
        for (let i = k; i < Math.min(n, k + maxLen); i++) {
          if (freq[sentence.slice(k, i + 1)] > 0) ends.push(i);
        }
        dag.push(ends.length ? ends : [k]);
      }
      const route = new Array(n + 1);
      route[n] = [0, 0];
      for (let idx = n - 1; idx >= 0; idx--) {
        let best = -Infinity, bestX = idx;
        for (const x of dag[idx]) {
          const f = freq[sentence.slice(idx, x + 1)] || 1;
          const score = Math.log(f) - logtotal + route[x + 1][0];
          if (score > best || (score === best && x > bestX)) { best = score; bestX = x; }
        }
        route[idx] = [best, bestX];
      }
      // Single characters in a row are held back: jieba guesses new words among them
      // (its HMM step). Here the run is kept as one piece, so known pairs inside it are still found.
      const pieces = [];
      let buf = "";
      const flush = () => {
        if (buf.length > 1 && !(freq[buf] > 0)) pieces.push(buf);
        else pieces.push(...buf);
        buf = "";
      };
      for (let x = 0; x < n;) {
        const y = route[x][1] + 1;
        if (y - x === 1) buf += sentence[x];
        else { flush(); pieces.push(sentence.slice(x, y)); }
        x = y;
      }
      flush();
      return pieces;
    }

    const charToEnglish = c => (has(chars, c) ? chars[c] : `[${c}]`);

    // a word from the table, or else pairs from the table, or else one character at a time
    function pieceToEnglish(p) {
      if (has(words, p)) return words[p].split(" ");
      const out = [];
      for (let i = 0; i < p.length;) {
        const pair = p.slice(i, i + 2);
        if (pair.length === 2 && has(words, pair)) { out.push(...words[pair].split(" ")); i += 2; }
        else { out.push(charToEnglish(p[i])); i += 1; }
      }
      return out;
    }

    function toEnglish(text) {
      text = Array.from(text, c => (has(t2s, c) ? t2s[c] : c)).join("");
      const out = [];
      for (const run of text.match(/[一-鿿]+|[A-Za-z0-9]+|\s+|./gu) || []) {
        if (HAN.test(run[0])) {
          for (const piece of cut(run)) for (const w of pieceToEnglish(piece)) out.push([w, "word"]);
        } else if (run.trim()) {
          const kind = /[A-Za-z0-9]/.test(run) ? "word" : OPENING.has(run) ? "open" : "punct";
          out.push([PUNCT[run] ?? run, kind]);
        }
      }
      let result = "", glueNext = true;
      for (const [tok, kind] of out) {
        if (kind === "punct") result += tok;
        else result += (glueNext || !result ? "" : " ") + tok;
        glueNext = kind === "open";
      }
      return result;
    }

    return { toEnglish, cut };
  }

  // In the browser: fetch the four tables next to this file, then translate
  async function loadTranslator(base = "data/") {
    const get = name => fetch(base + name).then(r => {
      if (!r.ok) throw new Error(`${name}: ${r.status}`);
      return r.json();
    });
    const [words, chars, t2s, seg] = await Promise.all(
      ["words.json", "chars.json", "t2s.json", "seg.json"].map(get));
    return createTranslator({ words, chars, t2s, seg });
  }

  const api = { createTranslator, loadTranslator };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SoundAlike = api;
})(typeof self !== "undefined" ? self : this);
