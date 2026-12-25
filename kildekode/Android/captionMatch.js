const { key, reply } = require('./captionText');
// OCR can change word spacing and confuse a printed m with rn.
// Use these aliases only for comparison, never for speech.
function visual(s) {
  return s.replace(/ /g, '').replace(/rn/g, 'm').replace(/l/g, 'i');
}
// Compare complete captions even if Vision split words differently.
// Preserve numbers, negations and short replies. A zero inside a word
// ("0g") is distinct from a standalone numeric amount.
function canonical(text) {
  return text.replace(/\b0(?=[a-zæøå])/g, 'o').replace(/é/g,'e')
    .replace(/^(det|han|hun|jeg|vi|du|de) or /,'$1 er ');
}
// With a long shared sentence, even a one-letter change can be a new
// speaker, owner, direction or quantity. Compare these as whole words.
const pronouns = new Set(('jeg mig dig sig han hun ham dem den det man min mit mine din dit dine '+
  'sin sit sine jer os hans hendes vores jeres deres du vi de').split(' '));
const quantities = new Set(('nul en et to tre fire fem seks syv otte ni ti elleve tolv tretten '+
  'fjorten femten seksten sytten atten nitten tyve tredive fyrre halvtreds hundrede tusind').split(' '));
const prepositions = new Set(('på for til med af om i fra ved mod imod gennem mellem over under '+
  'efter før uden bag hos blandt inden indtil langs').split(' '));
const contrastWord = w => pronouns.has(w) || quantities.has(w) || prepositions.has(w) ||
  /^(?:her|der|ind|ud|op|ned|højre|venstre)$/.test(w);
const protectedWords = s => s.split(' ').filter(w =>
    /^(ikke|ingen|intet|aldrig|ja|nej|uden|kun)$/.test(w)).join(' ');
function strokeVariant(number,letter) {
  return number !== letter && number.length >= 12 &&
    number.replace(/(^| )1 (?=[a-zæøå]{2})/g,'$1i ') === letter;
}
const modelName = /\ben [A-Z]{2,4}['’]er\b/;
function withoutModelDigit(line) {
  return line.replace(/\b(en [A-Z]{2,4})\d(?=['’]er\b)/,'$1');
}
// The fetch deadline can expire before the first digit appears. Keep
// one spelling pair only for this uninterrupted, centered subtitle.
function sameModel(cue,line,r) {
  if (!cue?.model || !r.lower || r.upper || r.filtered || r.midte?.[0] == null ||
      Math.abs(r.midte[0]-cue.midte[0]) > 1) return false;
  const model = cue.model;
  if (line === model.plain || line === model.numbered) return true;
  if (model.numbered || r.conf < 97 || withoutModelDigit(line) !== model.plain) return false;
  model.numbered = line;
  return true;
}
// Two valid Danish words can differ only by a ring (male / måle).
function changedRing(a,b) {
  return a !== b && a.length === b.length && a.replace(/å/g,'a') === b.replace(/å/g,'a');
}
function similarity(a, b) {
  if (a === b) return 1;
  if (changedRing(a,b)) return 0;
  if (Math.min(a.length,b.length) < 6) return 0;
  a = canonical(a);
  b = canonical(b);
  if (a === b) return 1;
  // Only fold Ah/Åh inside a longer, otherwise identical line.
  if (Math.min(a.length,b.length) >= 12 &&
      a.replace(/(^| )åh(?= |$)/g,'$1ah') === b.replace(/(^| )åh(?= |$)/g,'$1ah')) return 1;
  // Ignore a stray vertical stroke only before a full Danish question.
  if (Math.min(a.length,b.length) >= 18 &&
      a.replace(/^1 (?=(?:skal|vil|kan|må) (?:vi|du|jeg) )/,'') ===
      b.replace(/^1 (?=(?:skal|vil|kan|må) (?:vi|du|jeg) )/,'')) return 1;
  if (a.match(/\d+/g)?.join(' ') !== b.match(/\d+/g)?.join(' ')) {
    // Only reconcile 1/i when the rest of both observations agrees.
    // Two different amounts never match, even in very long sentences.
    return strokeVariant(a,b) || strokeVariant(b,a) ? 1 : 0;
  }
  if (a.replace(/ /g,'') === b.replace(/ /g,'')) return 1;
  if (protectedWords(a) !== protectedWords(b)) return 0;
  // A real extra word can be well within the edit budget of a long line.
  const [short,long] = a.length < b.length ? [a,b] : [b,a];
  if (long.startsWith(short+' ') && long.length-short.length >= 3) return 0;
  if (visual(a) === visual(b)) return 1;
  if (Math.min(a.length,b.length) < 13) return 0;
  const x = a.split(' '), y = b.split(' ');
  if (x.length === y.length && x.some((w,i) => w !== y[i] &&
      ((contrastWord(w) && contrastWord(y[i])) || /\d/.test(w+y[i]) ||
       Math.min(w.length,y[i].length) <= 2 ||
       (i === x.length-1 && w.length <= 4 && w.slice(1) === y[i].slice(1))))) return 0;
  // Bound both runtime and the number of differences allowed on long signs.
  const length = Math.max(a.length,b.length);
  const limit = Math.min(4, Math.floor(length * .08));
  if (length > 240 || Math.abs(a.length-b.length) > limit) return 0;
  const row = Array.from({length:b.length+1}, (_,i) => i);
  for (let i=1; i<=a.length; i++) {
    let diag = row[0], min = row[0] = i;
    for (let q=1; q<=b.length; q++) {
      const prev = row[q];
      row[q] = Math.min(prev+1,row[q-1]+1,diag+Number(a[i-1] !== b[q-1]));
      diag = prev;
      min = Math.min(min,row[q]);
    }
    if (min > limit) return 0;
  }
  return row[b.length] <= limit ? 1-row[b.length]/length : 0;
}
const similar = (a,b) => similarity(a,b) >= .92;

// A shared row is evidence of continuity, but shouldn't inflate the
// similarity of two different short replies.
function changedRow(a,b) {
  if (a.length !== 2 || b.length !== 2) return -1;
  if (a[0] === b[0]) return 1;
  if (a[1] === b[1]) return 0;
  return -1;
}
function oneWordChanged(a,b) {
  const x = a.split(' '), y = b.split(' ');
  return x.length === y.length && x.filter((word,i) => word !== y[i]).length === 1;
}
function sameCaption(k,parts,other) {
  const i = changedRow(parts,other.parts);
  return i < 0 ? similar(k,other.k) : similar(parts[i],other.parts[i]);
}

const shortWord = w => contrastWord(w) || reply.test(w) ||
  /^(?:så|må|gå|få|se|nå|lå|dø|er|og|at|ad|da|nu|ny|by|år|kan|vil|har|var|kom|gav|gør|går|får|som|men|når|hvis|dog|end|alt|kun|lidt)$/.test(w);

// Compare short rows with lost Danish vowel marks only in a known
// context. Do not equate changed quantities, pronouns or short replies.
function vowelVariant(a,b) {
  if (a === b || a.length !== b.length || a.length < 10 || protectedWords(a) !== protectedWords(b)) return false;
  const words = a.split(' '), other = b.split(' ');
  if (words.length < 3 || words.length !== other.length) return false;
  let errors = 0;
  return words.every((word,i) => {
    const old = other[i];
    if (word === old) return true;
    if (shortWord(old) || shortWord(word) || old.length !== word.length || /\d/.test(word+old)) return false;
    for (let n=0; n<word.length; n++) {
      if (word[n] === old[n]) continue;
      if (++errors > 2 || !/^(?:æ[ae]|[ae]æ|øo|oø|åa|aå)$/.test(word[n]+old[n])) return false;
    }
    return true;
  });
}


module.exports = { canonical, pronouns, quantities, prepositions, contrastWord, protectedWords, strokeVariant, modelName, withoutModelDigit, sameModel, similar, changedRow, oneWordChanged, sameCaption, shortWord, vowelVariant, changedRing };
