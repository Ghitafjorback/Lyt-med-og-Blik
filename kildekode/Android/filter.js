const { key, clean, reply } = require('./captionText');
const { canonical, pronouns, quantities, prepositions, contrastWord, protectedWords, strokeVariant, modelName, withoutModelDigit, sameModel, similar, changedRow, oneWordChanged, sameCaption, shortWord, vowelVariant, changedRing } = require('./captionMatch');

// A newspaper can add a short English prefix to one of two otherwise
// identical rows. Only compare with observed text, never edit speech.
function printPrefix(text) {
  return text.replace(/^(?:the|with|from|and|of|for the|to the) /,'');
}
// Require the other row and the rest of this row to match. Never
// reconstruct speech from a fragment, keep the already spoken version.
function damagedRow(before,after,raw) {
  if (before === after || before.match(/\d+/g)?.join(' ') !== after.match(/\d+/g)?.join(' ')) return false;
  const words = after.split(' ');
  if (before.startsWith(after+' ') && words.length >= 2 &&
      prepositions.has(words[words.length-1]) && !/[.!?…]$/.test(raw) &&
      !protectedWords(before.slice(after.length+1))) return true;
  if (words.length < 3 || after.length < 10) return false;
  const intact = before.split(' ');
  if (intact.length >= 3 && before.length >= 12 && /^[a-zæøå]/.test(raw) &&
      printPrefix(after) === before) return true;
  if (words.length !== intact.length) return false;
  const lost = before.length-after.length;
  if (lost > 0 && lost <= Math.max(3, after.length/4)) {
    if (before.endsWith(after) && !shortWord(words[0])) return true;
    if (before.startsWith(after) && !/[.!?…]$/.test(raw) && !shortWord(words[words.length-1])) return true;
  }
  // One damaged letter in a short function word, with an identical tail.
  if (lost || words.length < 4 || !shortWord(intact[0]) || shortWord(words[0]) ||
      intact[0].length > 3 || before.slice(intact[0].length) !== after.slice(intact[0].length)) return false;
  return [...words[0]].filter((c,i) => c !== intact[0][i]).length === 1;
}

// A dash at the end of an interrupted utterance sometimes turns into
// one extra letter. Only use this clue beside an unchanged second row.
function interruptedRow(before,after,original,raw,conf) {
  return conf < 90 && /^[-–—]/.test(raw) && /[-–—…]$/.test(original) &&
    /^[a-zæøå]{2,6}$/.test(before) && after.startsWith(before) &&
    after.length === before.length+1 && /^[a-zæøå]$/.test(after.slice(-1)) &&
    !shortWord(after) && !/[.!?]$/.test(raw);
}

// A fade may leave the last few words of either row with a new,
// unreliable beginning. Don't use that overlap as sole evidence for
// speech. A genuinely new sentence can still be confirmed normally.
function sharesEnding(previous, current) {
  const words = current.split(' ');
  if (words.length < 4) return false;
  const tail = words.slice(-3).join(' ');
  return tail.length >= 12 && previous.some(p => p.length > current.length && p.endsWith(' '+tail));
}

// A single patch of missing letters can cross a space. Require intact
// words on both sides and a part-word at the gap. A whole word removed
// from a sentence, a changed quantity or a negation can be new dialogue.
function missingMiddle(full, sample) {
  const lost = full.length - sample.length;
  if (lost <= 0 || lost > Math.min(12,full.length/3) || sample.length < 15 ||
      protectedWords(full) !== protectedWords(sample)) return false;
  const a = full.split(' '), b = sample.split(' ');
  let left = 0, right = 0;
  while (left < b.length && a[left] === b[left]) left++;
  while (right < b.length-left && a[a.length-1-right] === b[b.length-1-right]) right++;
  if (!left || !right || left+right !== b.length-1) return false;
  const piece = b[left], original = a.slice(left,a.length-right);
  if (shortWord(piece) || original.some(w => quantities.has(w) || /\d/.test(w))) return false;
  const span = original.join(' ');
  let start = 0;
  while (start < piece.length && span[start] === piece[start]) start++;
  return span.endsWith(piece.slice(start));
}

// A punctuated single word immediately after a question can disappear
// before a second clear frame. Keep the original OCR and size checks so
// cleaning a label or symbol cannot turn it into a one-frame answer.
function isBriefAnswer(j,r,now,rows) {
  if (rows !== 1 || r.conf < 99 || r.filtered) return false;
  const h = r.heights?.[0];
  if (r.normal && h && (h < .72*r.normal || h > 1.35*r.normal)) return false;
  const pair = r.text.trim().match(/^([A-ZÆØÅ][a-zæøå]+)\s*[.!?]\s+([a-zæøåA-ZÆØÅ]+)[.!?]$/);
  if (pair && reply.test(pair[1]) && reply.test(pair[2])) return true;
  if (!j.lastLine || now-j.seen >= 2600 || !/\?["”]?$/.test(j.lastLine) ||
      !/^[-–—]?[A-ZÆØÅ][a-zæøåéü]+[.!?]$/.test(r.text.trim())) return false;
  const word = key(r.text);
  return (word.length >= 3 || reply.test(word)) && !j.old.endsWith(' '+word);
}

// A merged observation may later be returned as either individual row.
// Learn the split without replacing the complete subtitle by a fragment.
function splitObservation(full, fragment) {
  const words = full.split(' ');
  const n = fragment.split(' ').length;
  if (n >= words.length) return null;
  for (const cut of [n, words.length - n]) {
    const pair = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    if (pair.some((part,i) => similar(part,fragment) &&
        !protectedWords(pair[1-i]) && !/\d/.test(pair[1-i]))) return pair;
  }
  return null;
}
// Check the pending caption before switching to a new one.
function canRecover(j, r, now, rows) {
  if (!j.pending || r.empty || now-j.first > 2100) return false;
  const parts = rows ? clean(r.text).split('\n').map(key) : [];
  // Two frames agree outside the gap. If the intact one came first,
  // it is corroborated. Otherwise don't release the broken one on exit.
  if (r.conf >= 85 && rows === parts.length && rows === j.best.parts.length) {
    const i = rows === 1 ? 0 : changedRow(j.best.parts,parts);
    if (i >= 0) {
      if (missingMiddle(parts[i],j.best.parts[i])) return false;
      if (!j.held && !j.waitForTop && j.best.quality >= 97 &&
          missingMiddle(j.best.parts[i],parts[i])) return true;
    }
  }
  // The other row of this same cue may be the only one visible now.
  if (j.best.lower && r.upper && rows === 1) return false;
  if (!j.held) {
    if (j.hits !== 1 || !j.best.recoverable) return false;
    if (!rows && !r.filtered && !r.oversized && !j.misses && j.best.afterStall && now-j.first < 650) return true;
    // A long Danish continuation ending in an ellipsis can change
    // directly into a new question between two fast frames.
    const transition = r.conf >= 97 && rows === 1 && /^[A-ZÆØÅ].+\?$/.test(r.text) &&
      /^(hvor|fordi|hvis|når|mens) .+(?:\.\.\.|…)$/.test(j.best.line) &&
      j.pending.split(' ').length >= 5;
    if (!transition && !j.best.answer && !j.best.dialogue && !j.best.confirmedLower &&
        Math.max(j.best.cycle, r.cycle) < 700) return false;
  }
  if (!rows) return true;
  const next = parts.join(' ');
  if (!next || r.conf < 75 || similar(next,j.pending)) return false;
  // One line may have grown into two, or shrunk while fading.
  return !j.best.parts.some(p => similar(next,p)) &&
    !next.includes(j.pending) && !j.pending.includes(next) &&
    !parts.some(l => j.best.parts.some(p => similar(l,p)));
}

// Vision sometimes loses the left edge while the rest stays identical.
// Never drop numbers, a negation or a short answer when comparing suffixes.
function lostStart(full,tail) {
  if (tail.length < 21 || full.length <= tail.length || full.length-tail.length > 16 ||
      !full.endsWith(tail) || tail.split(' ').length < 4) return false;
  const prefix = full.slice(0,full.length-tail.length);
  return !/\d|\b(?:ikke|aldrig|ingen|intet|uden|kun|ja|nej)\b/.test(prefix) &&
    /^(?:i |på |fra |til |det |jeg |han |hun |vi |du |de )/.test(prefix);
}

// Several intact trailing words plus a cut through an earlier word or
// two minor letter errors. Protect changed speakers, quantities and negation.
function fadingTail(full,sample) {
  if (sample.length < 20 || full.length <= sample.length || full.length-sample.length > 18 ||
      protectedWords(full) !== protectedWords(sample) || /\d/.test(full+sample)) return false;
  const b = sample.split(' '), words = full.split(' '), a = words.slice(-b.length);
  if (words.slice(0,-b.length).some(w=>quantities.has(w))) return false;
  if (b.length < 5 || a.length !== b.length || a.slice(-4).join(' ') !== b.slice(-4).join(' ')) return false;
  if (a[0].endsWith(b[0]) && a[0] !== b[0] && !shortWord(b[0]) &&
      a.slice(1).join(' ') === b.slice(1).join(' ')) return true;
  return a[0] !== b[0] && !shortWord(b[0]) && !shortWord(a[0]) && similar(a.join(' '),sample);
}

// A row losing its left edge moves to the right. With no position
// evidence, require two shortened rows and a cut through a word.
function clippedPair(before,after,oldMid,mid) {
  if (before.length !== 2 || after.length !== 2) return false;
  const fold = s => s.replace(/[åæ]/g,'a').replace(/ø/g,'o');
  const shifted = i => mid?.[i] - oldMid?.[i] >= 3;
  const both = shifted(0) && shifted(1);
  let partial = false, shortened = 0, moved = 0, errors = 0;
  for (let i=0;i<2;i++) {
    const full=before[i], tail=after[i], lost=full.length-tail.length;
    if (full === tail && tail.length >= 10) continue;
    if (lost < 1 || lost > 16 || tail.length < Math.max(10,full.length*.55) ||
        tail.split(' ').length < 3 || protectedWords(full) !== protectedWords(tail) ||
        /\d/.test(full+tail) || /^(medmindre|undtagen) /.test(full)) return false;
    const prefix=full.slice(0,lost).trim().split(' ');
    if (prefix.some(w=>quantities.has(w) &&
        !(both && prefix.length > 1 && /^(en|et)$/.test(w)))) return false;
    const a=fold(full.slice(lost)), b=fold(tail);
    if (a !== b) {
      // Only tolerate a final m/n mix-up if both rows are cropped and
      // the other suffix is intact. Whole rows may change pronouns.
      if (!both || errors || a.replace(/m$/,'n') !== b.replace(/m$/,'n')) return false;
      errors++;
    }
    shortened++;
    if (shifted(i)) moved++;
    if (full[lost-1] !== ' ') partial = true;
  }
  return shortened === 2 ? partial || both : shortened === 1 && moved === 1 && !errors;
}

// Keep an observed intact line when its right edge fades. A loss of
// whole words also needs evidence that the letters have shrunk.
function clippedEnd(full,sample,r) {
  if (sample.length < 12 || !full.startsWith(sample) || full.length <= sample.length ||
      /[.!?…]$/.test(r.text) || protectedWords(full) !== protectedWords(sample)) return false;
  const tail=full.slice(sample.length);
  if (/\d/.test(tail) || tail.split(' ').some(w=>quantities.has(w))) return false;
  const words=sample.split(' '), last=words[words.length-1];
  if (words.length < 3 || shortWord(last)) return false;
  if (tail.length === 1 && words.length >= 5 && last.length >= 2 &&
      !shortWord(last+tail) && /^[a-zæøå]$/.test(tail)) return true;
  return tail.length <= 10 && sample.length >= .65*full.length && r.normal > 0 &&
    r.heights?.[0] < .8*r.normal;
}

// Keep a single observation ID across OCR variations and separate the
// previous cue (possibly rescued here) from the incoming frame.
function accept(j,r,now,rows) {
  const before = j.pending && j.id, previous = j.best, first = j.first;
  j.accepted = null;
  j.duplicate = null;
  const result = readFrame(j,r,now,rows);
  j.frameAt = now;
  if (before && before !== j.accepted?.id && (!j.pending || before !== j.id)) {
    const reason = j.duplicate ? j.decision :
      !rows ? (r.filtered ? 'Titel afbrød bekræftelse' : 'Forsvandt før bekræftelse') :
      r.conf < 62 ? 'Usikker aflæsning' : before !== j.id && j.pending ?
        (j.expired ? 'Tiden til bekræftelse udløb' : 'Erstattet af anden tekst') : j.decision;
    j.log?.('Kasseret',previous.line,{replik:before,årsag:reason,ventetMs:now-first});
  }
  return result;
}

function readFrame(j, r, now, rows) {
  j.recovered = null;
  if (!rows) j.stable = 0;
  let recovered = '';
  // A digit in an abbreviated model name can briefly disappear. Only
  // upgrade the pending text if the complete code is observed twice.
  if (rows === 1 && j.pending && j.best.checkCode && r.conf >= 97 && r.lower &&
      !r.upper && !r.filtered && Math.abs(r.midte?.[0]-j.best.midte?.[0]) <= 1 &&
      now-j.best.verifyAt <= j.best.deadline) {
    const line = clean(r.text);
    if (line !== j.best.line && withoutModelDigit(line) === j.best.line) {
      if (!j.best.numbered) {
        j.best = {...j.best,numbered:line,verifyAt:now,deadline:260};
        j.decision = 'Afventer';
        return '';
      }
      if (j.best.numbered === line) {
        const k = key(line);
        j.best = {...j.best,line,k,parts:[k]};
        return commitCaption(j,now);
      }
    }
  }
  // A cut inside the first word of a short question can leave one or
  // two letters. Wait for a second intact reading instead of replacing it.
  if (rows === 1 && j.pending && j.best.parts.length === 1 && !j.waitForTop &&
      r.lower && !r.upper && !r.filtered && r.conf >= 85 && j.best.quality >= 97 &&
      now-j.first < 650 && /^[A-ZÆØÅ].+\?$/.test(j.best.line) &&
      /^[a-zæøå]{1,2} .+ .+\?$/.test(r.text) && r.midte?.[0]-j.best.midte?.[0] >= 2 &&
      j.best.line.endsWith(r.text) && /^[A-ZÆØÅ][a-zæøå]{0,3}$/.test(j.best.line.slice(0,-r.text.length))) {
    j.decision = 'Afventer';
    return '';
  }
  if (rows === 1 && j.pending && !j.waitForTop && j.best.parts.length === 1 &&
      j.best.quality >= 97 && r.conf >= 85 && !r.filtered && now-j.first < 1200 &&
      !/[.!?…]$/.test(j.best.line) && clippedEnd(j.best.k,key(clean(r.text)),r)) {
    return commitCaption(j,now);
  }
  // Briefly ignore unreadable text after a strong answer. A following
  // pair can still absorb the word, or a blank can release it once.
  if (j.pending && j.best.answer && rows && r.conf < 62 && now-j.first < 650) {
    j.decision = 'Usikker';
    return '';
  }
  // A credit or a blank can briefly hide both rows. It is not a
  // confirmation, and must not extend the original observation window.
  if (!rows && j.pending && !j.held && j.hits === 1 && j.best.quality >= 97 &&
      j.pending.length >= 20 && (j.best.parts.length === 2 || /^[A-ZÆØÅ]/.test(j.best.line) ||
        (j.best.follows && !r.filtered) || (j.best.upper && / i (?:19|20)\d\d\.$/.test(j.best.line))) &&
      now-j.first < 1200 && j.misses < 2 &&
      !r.oversized && !canRecover(j,r,now,rows)) {
    j.misses++;
    j.decision = 'Tomt';
    return '';
  }
  // A confirmed continuation can flicker before its leading row appears.
  // Require two matching comma-ended readings at the learned upper position.
  if (j.pending && j.held && j.best.parts.length === 1 && now-j.first < 1750 && /^[a-zæøå]/.test(j.best.line)) {
    if (!rows && !r.filtered && now-j.lastLower < (/^(som|end|fordi|der|at|hvis|når) /.test(j.best.line) ? 1350 : 700)) {
      j.decision = 'Tomt';
      return '';
    }
    if (r.upper && !r.lower && r.conf >= 97 && /^[A-ZÆØÅ].+,$/.test(r.text) &&
        r.text.split(' ').length >= 3 && now-j.lastLower < 650) {
      if (j.top !== r.text) {
        j.top = r.text;
        j.decision = 'Afventer';
        return '';
      }
      const line = clean(r.text)+'\n'+j.best.line;
      j.best = {line,k:key(line),parts:line.split('\n').map(key)};
      return commitCaption(j,now);
    }
  }
  if (rows === 1 && j.pending && j.best.parts.length === 1 && j.best.quality >= 97 &&
      now-j.first < 1350 && !j.waitForTop && !r.filtered && r.conf >= 85 &&
      /[.!?]$/.test(j.best.line) && !/[.!?]$/.test(r.text)) {
    const sample = key(clean(r.text));
    // Keep an intact, punctuated line while the right edge is clipped
    // inside a word. Avoid stitching words from unrelated captions.
    const prefix = j.pending.slice(0,sample.length);
    if (sample.length >= Math.max(12,j.pending.length*.65) && sample.length < j.pending.length &&
        j.pending[sample.length] !== ' ' && sample.split(' ').length >= 3 &&
        !/\d/.test(j.pending.slice(sample.length)) && protectedWords(j.pending) === protectedWords(sample) &&
        similar(prefix,sample)) {
      // Use the observed verb from an otherwise identical prefix.
      if (prefix !== sample && canonical(prefix) === sample && / or /.test(prefix)) {
        const line = j.best.line.replace(' or ',' er ');
        j.pending = key(line);
        j.best = {...j.best,line,k:j.pending,parts:[j.pending],quality:qualityOf(j.best.conf,line,1)};
      }
      j.decision = 'Afventer';
      return '';
    }
  }
  if (rows === 1 && j.pending && j.best.parts.length === 1 && j.best.quality >= 97 &&
      now-j.first < 1350 && r.conf >= 45 && /^[a-zæøå]/.test(r.text) &&
      (lostStart(j.pending,key(clean(r.text))) ||
       (/^[A-ZÆØÅ].+[.!?]$/.test(j.best.line) && fadingTail(j.pending,key(clean(r.text)))))) {
    if (r.conf >= 85) return commitCaption(j,now);
    j.decision = 'Afventer';
    return '';
  }
  // A single row between two complete frames must not reset the pair.
  // Only keep it across matching fragments, never across a scene cut.
  if (j.pending && j.best.parts.length === 2 && now-j.first <= 2600 &&
      r.conf >= 62 && rows && !r.text.includes('\n')) {
    const single = key(clean(r.text));
    const index = j.best.parts.findIndex(p => similar(p,single));
    if (index >= 0) {
      // Both distinct rows have now also been seen individually.
      if (j.fragment != null && j.fragment !== index) return commitCaption(j,now);
      // The first complete frame included a short answer. Require two
      // matching top rows before trusting that pair at lower confidence.
      if (j.best.questionReply && index === 0) {
        const clearTop = r.upper && !r.lower && !r.filtered && r.conf >= 97 &&
          (single === j.best.parts[0] || strokeVariant(single,j.best.parts[0]));
        if (clearTop && j.fragment === 0 && j.confirmedTop) return commitCaption(j,now);
        j.confirmedTop = clearTop;
      }
      if (j.best.quality >= 97 && r.conf >= 97 && j.best.recoverable &&
          (j.fragment === index || now-j.first >= 1050)) return commitCaption(j,now);
      j.fragment = index;
      j.decision = 'Afventer';
      return '';
    }
    if (similar(single, j.best.parts.slice().reverse().join(' '))) {
      r = {...r, text:j.best.line, separate:true};
      rows = 2;
    }
  }
  // Wait for the intact version when Vision clips a leading pronoun.
  if (j.pending && j.best.parts.length === 2 && rows === 2 && now-j.first < 850 &&
      /^(vi|du|jeg|han|hun|de) er /.test(j.best.parts[0]) &&
      j.pending.slice(j.pending.indexOf(' ')+1) === key(clean(r.text))) {
    j.decision = 'Afventer';
    return '';
  }
  if (canRecover(j,r,now,rows)) {
    const when = j.first;
    recovered = commitCaption(j,now);
    if (recovered) j.recovered = { when, text:recovered };
  }
  // Still process this frame as the first observation of the next cue.
  const text = observe(j,r,now,rows);
  return recovered || text;
}
// A short garbled label sometimes bleeds into a complete sentence.
// Only discard it with an intact matching observation for comparison.
function trimNoise(line,previous) {
  if (!previous || !/[.!?…]$/.test(previous) || !line.startsWith(previous+' ')) return line;
  const last = line.slice(previous.length+1);
  return /^[a-z]\p{L}{1,5}$/u.test(last) && /[^a-zæøåé]/i.test(last) ? previous : line;
}

function continuation(text) {
  const words = text.split(' ');
  let pos = 0;
  if (/^(og|men|eller|så)$/.test(words[pos])) {
    pos++;
    if (words[pos] === 'at') pos++;
  }
  if (/^(er|har|vil|kan|skal|må|bliver|var)$/.test(words[pos])) pos++;
  return pos > 0 && words.length >= pos+3 &&
    /^(jeg|vi|det|de|du|han|hun|man|hvad|hvor|hvordan|hvem)$/.test(words[pos]);
}

// Inversion often means the condition is still missing above this line,
// e.g. “Hvis vi skynder os, / kan vi nå det sidste tog.”
const invertedClause = /^(?:kan|kunne|skal|skulle|vil|ville|er|var|har|havde|må|måtte|bliver|blev) (?:jeg|vi|det|de|du|han|hun|man|I) /;

// Two OCR readings separated by a dropout can disagree in the middle.
// Require the same numbered subject, both ends of a long second line
// and an improvement in Danish lettering. Use only the entire new frame.
function clearerPair(before,parts,line) {
  if (before.parts.length !== 2 || parts.length !== 2 || !/^[A-ZÆØÅ]/.test(line) ||
      before.k.length < 40 || parts[0].length < 10 || parts[1].length < 24) return false;
  const [a,b]=before.parts, [x,y]=parts;
  const start=a.match(/^[a-zæøå]+ \d+ /)?.[0];
  if (!start || !x.startsWith(start) || b === y || b.length !== y.length ||
      a.split(' ').length !== x.split(' ').length ||
      before.k.match(/\d+/g).join(' ') !== parts.join(' ').match(/\d+/g).join(' ')) return false;
  const words=b.split(' '), next=y.split(' ');
  if (words.length < 7 || words.length !== next.length ||
      words.some((w,i)=>w !== next[i] &&
        (i<2 || i>=words.length-3 || w.length !== next[i].length || contrastWord(w) || contrastWord(next[i]))) ||
      b.split('').filter((c,i)=>c!==y[i]).length>2) return false;
  const letters = s => s.match(/[æøå]/gi)?.length || 0;
  return letters(line) >= letters(before.line)+2 &&
    parts.every((p,i)=>protectedWords(p) === protectedWords(before.parts[i]));
}

function qualityOf(conf,line,rows) {
  const ending = /[.!?]$/.test(line) ? .2 : /,$/.test(line) ? .1 : 0;
  const letters = Math.min(5,line.match(/[æøå]/gi)?.length || 0);
  // Prefer an unbroken sentence when only one frame adds a full stop
  // before a lower-case continuation. Never strip punctuation outright.
  const broken = /[a-zæøå]{3,}\.\n[a-zæøå]/.test(line);
  return conf + ending + letters*.25 + rows*.1 -
    (broken ? .5 : 0) -
    (/\b0[a-zæøå]|[\u1ea0-\u1ef9]/i.test(line) ? 5 : 0) - (/^(det|han|hun|jeg|vi|du|de) or /i.test(line) ? .5 : 0);
}
function observe(j, r, now, rows) {
  // A missed frame is not a new subtitle. A sustained blank starts a new cue.
  j.decision = 'Tomt';
  if (!rows) {
    j.pending = '';
    j.rejectedLarge = r.oversized && r.rejected ? {key:key(r.rejected),at:now} : null;
    j.empty ??= now;
    return '';
  }
  // A slow fetch does not prove that the screen stayed blank.
  const fetchGap = j.old?.length >= 16 ? (r.cycle || 0) : 0;
  const previous = j.pending ? j.best.line : (now-j.seen < 2600 ? j.lastLine : '');
  const lines = trimNoise(clean(r.text), previous).split('\n');
  const answer = isBriefAnswer(j,r,now,rows);
  const returningRow = lines.length === 1 && now-j.seen < 4800 && j.parts?.length === 2 &&
    j.parts.some(p => p.length >= 24 && p === key(lines[0]));
  if (j.empty != null && now - j.empty - fetchGap >= 1500 && !returningRow) {
    j.old = '';
    j.lastLine = '';
    j.parts = [];
    j.history = [];
    j.latest = null;
    j.scene = (j.scene || 0) + 1;
  }
  const rejectedLarge = j.rejectedLarge;
  j.rejectedLarge = null;
  if (j.empty != null && j.latest?.model) delete j.latest.model;
  j.empty = null;
  if (!r.separate && lines.length === 2 && key(lines[0]) === key(lines[1])) {
    lines.pop();
    rows = 1;
  }
  let line = lines.join('\n'), k = key(line), parts = lines.map(key);
  j.decision = 'Usikker';
  if (!k || parts.length > 2 || r.conf < 62 || !/[a-zæøå]{2}/i.test(k)) { j.pending = ''; return ''; }
  j.decision = 'Gentagelse';
  const recent = j.old && (returningRow || now - j.seen < 2600);
  if (recent && rows === 1 && sameModel(j.latest,line,r)) {
    j.seen = now;
    j.pending = '';
    return '';
  }
  const changed = recent ? changedRow(j.parts,parts) : -1;
  const ring = changed >= 0 && changedRing(j.parts[changed],parts[changed]);
  const gap = recent && (changed >= 0 ? missingMiddle(j.parts[changed],parts[changed]) :
    parts.length === 1 && j.parts.some(p => missingMiddle(p,k)));
  // Shrinking letters as well as an internal gap indicate a fading
  // subtitle. At normal height allow a genuine change on confirmation.
  const fadingGap = gap && r.normal > 0 && r.heights?.[Math.max(0,changed)] < .8*r.normal;
  // Blik can start speech before Vision recovers a clipped preposition.
  // Only ignore a restored link on a long continuation with the same upper
  // row. Replacing a preposition, a number or a negation still matters.
  const previousLower = changed === 1 && j.latest?.early ? j.parts[1].split(' ') : [];
  const restored = previousLower.length >= 3 && j.parts[1].length >= 16 &&
    /[a-zæøå]$/.test(lines[0]) && /^[a-zæøå]/.test(lines[1]) &&
    !prepositions.has(previousLower[0]) && !quantities.has(previousLower[0]) && !/^\d/.test(previousLower[0]) &&
    printPrefix(parts[1]).replace(/^(?:i|på|om) /,'') === j.parts[1];
  const clipped = changed >= 0 && (damagedRow(j.parts[changed],parts[changed],lines[changed]) ||
    (!ring && vowelVariant(j.parts[changed],parts[changed])) ||
    interruptedRow(j.parts[changed],parts[changed],j.lastLine.split('\n')[changed],
      r.text.split('\n')[changed],r.conf) ||
    (changed === 0 && parts[0].split(' ').length >= 3 &&
     j.parts[0].replace(/^(den|det|de|en|et) /,'') === parts[0]));
  const fading = recent && (clippedPair(j.parts,parts,j.latest?.midte,r.midte) ||
    (parts.length === 1 && j.parts.length === 1 &&
      (clippedEnd(j.old,k,r) || /^[a-zæøå]/.test(line) && (lostStart(j.old,k) || fadingTail(j.old,k)))));
  if (fading || fadingGap || clipped || restored || (j.old && sameCaption(k,parts,{k:j.old,parts:j.parts}))) {
    if (parts.length === 2 && j.parts.length === 1) j.parts = parts;
    j.seen = now;
    j.pending = '';
    return '';
  }
  if (j.parts.length === 2 && j.parts[0] === j.parts[1] && j.parts[0] === k) {
    j.seen = now;
    j.pending = '';
    return '';
  }
  // A fading subtitle may leave just the first sentence of row one.
  if (recent && parts.length === 1 && j.parts.length === 2 &&
      k.split(' ').length >= 4 && j.parts[0].startsWith(k+' ') &&
      /[.!?…]$/.test(line) && j.firstSentence === k) {
    j.pending = '';
    return '';
  }
  if (recent && parts.length === 1) {
    if (j.parts.length === 1 && (k.includes(' ') || k.length >= 5) && now - j.saidAt < 1600) {
      j.parts = splitObservation(j.old, k) || j.parts;
    }
    if (j.parts.some(p => similar(k, p))) {
      j.seen = now;
      j.pending = '';
      return '';
    }
  }
  if (parts.length === 1 && j.parts.length === 2 && recent &&
      similar(k, j.parts.slice().reverse().join(' '))) {
    j.pending = '';
    return '';
  }
  // Prefer the spatially separated reading over a merged reverse scan.
  if (parts.length === 2 && j.pending && j.best.parts.length === 1 &&
      similar(j.pending, [...parts].reverse().join(' '))) {
    j.pending = k;
    j.best = null;
    j.held = false;
  }
  // The missing row finally appeared. Only use the complete observation
  // itself for the words and their order, never splice unrelated frames.
  const confirmedLower = parts.length === 2 && j.pending && j.held && j.hits >= 2 &&
    j.best?.parts.length === 1 && j.best.quality >= 97 && !j.unstable &&
    now-j.lastLower < 650 && j.pending === parts[1] && !r.filtered && r.conf >= 97;
  const windowMs = j.fragment != null ? 2600 : j.held ? 1750 : j.misses ? 1550 : 1200;
  const expired = now-j.first > Math.min(4500, Math.max(windowMs, 2 * (r.cycle || 0) + 200));
  // A damaged second sample can corroborate an intact pending pair,
  // but must never replace it as the text sent to speech.
  if (!expired && j.pending && j.best && j.best.quality >= 97 && r.conf >= 85) {
    const row = changedRow(j.best.parts,parts);
    if (row >= 0 && damagedRow(j.best.parts[row],parts[row],lines[row])) return commitCaption(j,now);
    if (j.misses && r.separate && !r.filtered && r.conf >= 99 && clearerPair(j.best,parts,line)) {
      j.best = {line,k,parts,midte:r.midte};
      return commitCaption(j,now);
    }
  }
  if (!j.pending || expired || (j.best && !sameCaption(k,parts,j.best))) {
    j.id = (j.id || 0) + 1;
    j.expired = !!j.pending && expired;
    j.misses = 0;
    j.stable = 0;
    j.top = null;
    j.held = false;
    // Give incomplete pairs and short lower continuations a chance
    // to acquire their upper row, even when OCR confidence is high.
    j.waitForTop = parts.length === 1 && (rows > 1 ||
      (r.lower && !r.upper && /^[a-zæøå]/.test(line) && k.length < 12 && k.includes(' ')) ||
      (rejectedLarge && now-rejectedLarge.at < 650 && rejectedLarge.key === k) ||
      /^(desto|des) /.test(line));
    j.dotted = rows === 1 && r.lower && !r.upper && !r.filtered && r.conf >= 97 &&
      /^(?:\.{3}|…)\s*[a-zæøå].+[.!?]$/.test(r.text) ? r.text : '';
    j.unstable = false;
    j.confirmedTop = false;
    j.fragment = null;
    j.pending = k;
    j.first = now;
    j.hits = 0;
    j.best = null;
  }
  // Prefer higher confidence, then intact rows and fewer OCR artefacts.
  const sameVowels = j.hits === 1 && j.stable === 1 && j.best?.lower && !j.best.upper &&
    rows === 1 && r.lower && !r.upper && !r.filtered && r.conf >= 97 && !j.waitForTop &&
    now-j.first >= 320 && /^[A-ZÆØÅ].+[.!?]$/.test(r.text) && vowelVariant(j.pending,k);
  const sameSample = j.stable && (j.sample === k || strokeVariant(j.sample,k) || strokeVariant(k,j.sample));
  if (!sameSample && canonical(j.pending) !== canonical(k)) j.unstable = true;
  j.stable = r.conf >= 97 && !r.filtered ? (sameSample ? j.stable+1 : 1) : 0;
  j.sample = k;
  const quality = qualityOf(r.conf,line,parts.length);
  // Keep the dash of a genuine interruption unless the same dialogue
  // and a completed short reply were also observed in another frame.
  if (j.best?.k === k && r.separate && parts.length === 2 && reply.test(parts[1]) &&
      r.conf >= 75 && !r.filtered && lines[1].endsWith('.') && /[-–—]$/.test(j.best.line)) {
    j.best.line = j.best.line.replace(/\s*[-–—]$/,'.');
  }
  const correctedStroke = j.best && strokeVariant(j.best.k,k);
  const newStroke = j.best && strokeVariant(k,j.best.k);
  const conditionSeen = recent && j.endsInComma && /^(?:hvis|når|da|selvom|selv om|medmindre) /.test(j.old);
  const waitForCondition = invertedClause.test(line) && !conditionSeen;
  const addedDash = j.best && line.includes('-') && line.replace(/-/g,' ') === j.best.line;
  if (!j.best || correctedStroke || (!newStroke && parts.length >= j.best.parts.length &&
      (quality > j.best.quality || (quality === j.best.quality && !addedDash)))) {
    const shortDialogue = r.separate && parts.length === 2 &&
      parts.every(p => /^(ja|nej|jo|tak|hej|farvel|okay)$/.test(p)) &&
      r.text.split('\n').every(l => /^\s*[-–—]/.test(l));
    const newTop = parts.length === 2 && recent && j.parts.some(p=>similar(p,parts[1])) &&
      /[.!?]$/.test(lines[0]) && /^(?:han|hun|vi|jeg|du|det|hvad|hvor) /.test(parts[0]) &&
      parts[0].split(' ').length >= 4;
    const question = /^(hvad|hvem|hvor|hvornår|hvordan|hvorfor) /.test(k) &&
      /\b(du|vi|jeg|han|hun|det|de)\b/.test(k) && k.split(' ').length >= 4 && /\?$/.test(line);
    const heading = k === 'næste gang';
    const speakers = r.separate && parts.length === 2 && /^[-–—].+[.!?]\n[-–—]/.test(r.text);
    const echo = speakers && /\?$/.test(line) && parts[1].length >= 10 &&
      parts[1].includes(' ') && parts[0].endsWith(' '+parts[1]);
    // Documentary captions can be all caps, with the original English
    // title alternating between frames. Require a Danish date clause or
    // a punctuated sentence with multiple Danish grammatical markers.
    const narrative = rows === 1 && r.lower && !r.upper && r.conf >= 99 && !r.filtered &&
      Math.abs(r.midte?.[0]-50) <= 5 && r.normal > 0 &&
      r.heights?.[0] >= .75*r.normal && r.heights[0] <= 1.3*r.normal &&
      (/^I (?:19|20)\d{2},? (?:[A-ZÆØÅ]+|\d+) (?:ÅR|MÅNEDER|UGER|DAGE) (?:EFTER|FØR) [A-ZÆØÅ ]{4,}$/.test(line) ||
       (/^[A-ZÆØÅ ,]{22,}[.!?]$/.test(line) && /[ÆØÅ]/.test(line) && k.split(' ').length >= 5 &&
        (k.match(/\b(?:som|den|det|sig|jeg|hun|han|ikke|til|vi|blev|var|har)\b/g)?.length || 0) >= 2));
    // At a fast cut, a statement and a brief reply may only appear
    // together once. Require two centered, normally sized dialogue rows.
    const centeredReply = r.separate && parts.length === 2 && rows === 2 && r.conf >= 75 && !r.filtered &&
      /^(?:ja|nej|jo|tak|okay|fint)$/.test(parts[1]) && /[.!?]$/.test(line) &&
      parts[0].split(' ').length >= 4 &&
      /\b(?:jeg|du|vi|han|hun|det|havde|var|har|skal|ville|ikke)\b/.test(parts[0]) &&
      r.midte?.length === 2 && r.midte.every(m=>Math.abs(m-50)<=5) &&
      Math.abs(r.midte[0]-r.midte[1]) <= 2 && r.normal > 0 && r.heights?.length === 2 &&
      r.heights.every(h=>h >= .7*r.normal && h <= 1.3*r.normal);
    const briefReply = centeredReply && speakers && /^[A-ZÆØÅ][a-zæøå ,.?!'-]+[.!?]$/.test(lines[0]);
    const questionReply = centeredReply && /^[-–—][A-ZÆØÅ][A-Za-zæøå ,.']+\?[ =]*\n[-–—]/.test(r.text);
    const datedEvent = rows === 1 && r.conf >= 99 && !r.filtered && Math.abs(r.midte?.[0]-50) <= 5 &&
      /^(?:FØDT|DØD|ANHOLDT|DØMT|LØSLADT|PRØVELØSLADT|OVERFØRT|FRIKENDT|FÆNGSLET|ARRESTERET|UDDANNET) I (?:19|20)\d{2}$/.test(line);
    const dialogue = datedEvent || narrative || briefReply || r.conf >= 97 && parts.length >= rows &&
      (newTop || heading || question || /^[-–—][A-ZÆØÅ][a-zæøå]+ [A-ZÆØÅ][a-zæøå]+[!?]$/.test(r.text) ||
       /^godt (?:gået|klaret|gjort)[.!]$/i.test(line) ||
       (speakers && (echo || /\b(?:det|jeg|du|vi|han|hun)\b/i.test(k))));
    const recoverable = dialogue || r.conf >= 97 && parts.length >= rows && (shortDialogue || (
      (k.split(' ').length >= 4 || /^(?:han|hun|jeg|vi|du) [a-zæøå]{3,} [a-zæøå]+$/.test(k)) &&
      /[.!?…]$/.test(line) &&
      /[a-zæøå]/.test(line) && /[æøå]|(?:^| )(?:du|jeg|mig|dig|hun|han|vi|det|ikke|kan|skal|hvad|hvordan|hvorfor|skulle|kunne|vil|har|med|til)(?: |$)/.test(k)));
    const complete = /^[A-ZÆØÅ]/.test(line) && /[.!?]$/.test(line) &&
      (recoverable || /^[A-ZÆØÅ][a-zæøå]+ [a-zæøå]{4,}(?:dag|erne|heden|else|ning)[.!?]$/.test(line));
    // When just one word changes beside an unchanged row, require
    // confirmation instead of letting the fetch timer speak a glitch.
    const verifyChange = gap || recent && (changed >= 0
      ? oneWordChanged(j.parts[changed],parts[changed])
      : parts.length === 1 && sharesEnding(j.parts,k));
    // A perfectly spelled sentence may still be the lower speaker.
    // Wait for a second observation in this case, not a longer fixed delay.
    const words = k.split(' ');
    const shortSentence = words.length <= 3 && pronouns.has(words[0]);
    const mayBeLower = parts.length === 1 && !heading && (r.lower || shortSentence ||
      (r.normal > 0 && r.heights?.[0] < .85*r.normal));
    const continuationPair = parts.length === 2 && recent && !/[.!?…]["”]?$/.test(j.lastLine) && recoverable &&
      /^(?:hvis|når|da|selvom|fordi|at|er|og) [a-zæøå]+ [a-zæøå ,]+$/.test(lines[0]) &&
      /^[a-zæøå ,]+[.!?]$/.test(lines[1]) && parts.every(p=>p.split(' ').length >= 4);
    const clear = !j.waitForTop && r.conf >= 99 && rows === parts.length && !r.filtered &&
      (heading || (complete && !/^[-–—]/.test(r.text) && !r.upper) || (parts.length === 2 && dialogue) || continuationPair);
    // A long gap directly after a question can leave only one frame of
    // the answer. Require a centered, complete statement and a clean cut.
    const afterStall = clear && rows === 1 && r.lower && !r.oversized && !verifyChange &&
      j.seen === j.frameAt && now-j.frameAt > 2150 && now-j.frameAt < 3600 && /\?$/.test(j.lastLine) &&
      words.length >= 5 && k.length >= 20 && /[æøå]/i.test(r.text) &&
      /^(?:Det|Han|Hun|Jeg|Vi|De) (?:er|var|har|havde|blev) [a-zæøå ,]+[.!]$/.test(r.text) &&
      Math.abs(r.midte?.[0]-50) <= 5 && r.normal > 0 &&
      r.heights?.[0] >= .85*r.normal && r.heights[0] <= 1.25*r.normal;
    // A lower line can finish the previous subtitle or belong to a
    // still invisible upper line. Require an open sentence for the former.
    const strongLower = rows === 1 && parts.length === 1 && r.lower && !r.upper &&
      !j.waitForTop && !r.filtered && r.conf >= 97 && !verifyChange && words.length >= 4 &&
      k.length >= 15 && !/^[-–—]/.test(r.text);
    const follows = strongLower && !waitForCondition && recent && j.old.length >= 16 &&
      j.first-j.seen < 1350 && !/[.!?…]["”]?$/.test(j.lastLine) &&
      (/^[a-zæøå].+[.!?]$/.test(line) ||
       (j.endsInComma && /^[a-zæøå].+,$/.test(line) && prepositions.has(words[0])));
    // A long wait for the next image should not block an entire clause
    // in the usual type size. A blank frame cancels this fallback.
    const commaClause = r.cycle >= 400 && /^[A-ZÆØÅ]\S* (?:ville|skulle|kunne|havde|var|blev) .+[\p{L}]{3,},$/u.test(line);
    const shortStatement = rows === 1 && parts.length === 1 && r.conf >= 99 && !r.filtered &&
      !j.waitForTop && !verifyChange && !r.upper && r.cycle >= 700 &&
      Math.abs(r.midte?.[0]-50) <= 5 && /^Det (?:er|var) [a-zæøå]{5,}[.!]$/.test(line);
    const slowClause = r.normal > 0 && r.heights?.[0] >= .85*r.normal && r.heights[0] <= 1.25*r.normal &&
      (shortStatement || (strongLower && recent && r.conf >= 99 && words.length >= 5 &&
        /^(Jeg|Vi|De|Han|Hun|Det|Du) /.test(line) && (commaClause || /[a-zæøå]{4,}$/.test(line)) &&
        /[.!?]["”]?$/.test(j.lastLine) && r.heights[0] >= .9*r.normal));
    const deadline = ring ? 0 : clear && !verifyChange && !mayBeLower ? (parts.length === 2 ? 260 : 420) :
      slowClause ? (commaClause ? 480 : 780) : 0;
    const ambiguous = rows === 1 && r.upper && r.lower && /^[-–—]/.test(r.text);
    j.best = {quality,conf:r.conf,line,k,parts,dialogue,answer,recoverable:(recoverable || answer) && !verifyChange && !ambiguous,
      upper:r.upper,lower:r.lower,cycle:r.cycle,deadline,confirmedLower,clear,follows,slowClause,midte:r.midte,
      questionReply,afterStall};
  }
  j.hits++;
  j.decision = 'Afventer';
  if (j.hits < 2 || (ring && j.stable < 3)) return '';
  // Only short, centered acronyms with a Danish suffix need this check.
  // The fetch timer releases the original if a new frame is delayed.
  if (j.hits === 2 && j.stable === 2 && j.best.clear && rows === 1 && r.lower && !r.upper &&
      now-j.first < 300 && Math.abs(r.midte?.[0]-50) <= 5 && k.length >= 20 &&
      modelName.test(line)) {
    j.held = true;
    j.best = {...j.best,verifyAt:now,deadline:190,checkCode:true};
    return '';
  }
  // With conflicting spellings in several words, give Vision one extra
  // frame to supply an intact pair. Keep the best complete observation.
  if (j.hits === 2 && parts.length === 2 && j.best.parts.length === 2 &&
      k.length >= 40 && j.unstable && j.best.quality >= 97 && r.conf >= 97 &&
      !oneWordChanged(j.pending,k) && now-j.first <= 1200) {
    j.held = true;
    j.best = {...j.best,verifyAt:now,deadline:380};
    return '';
  }
  // Two explicit ellipses mark a continuation even when the previous
  // cue has expired. Ordinary lower fragments still wait for their top row.
  if (j.hits === 2 && j.stable === 2 && j.dotted === r.text && rows === 1 &&
      r.lower && !r.upper && k.split(' ').length >= 3) return commitCaption(j,now);
  if (j.waitForTop && parts.length === 1 && now-j.first < 650) {
    j.held = true;
    j.lastLower = now;
    return '';
  }
  // A continuation or fluctuating lower row may precede the upper one.
  // Release confirmed singles at a scene change even during this wait.
  // A dash appearing as the crop settles often means the second speaker
  // is visible alone, even when the learned baseline no longer matches.
  if (parts.length === 1 && rows === 1 && /^[-–—]/.test(r.text) &&
      k.includes(' ') && now-j.first < 340) {
    j.held = true;
    j.lastLower = now;
    return '';
  }
  // Single subtitles share the lower baseline. A recent open sentence
  // plus a stable, punctuated continuation can resolve this ambiguity.
  if (rows === 1 && parts.length === 1 && recent && j.endsInComma &&
      j.first-j.seen < 850 && !j.unstable && !r.upper && !r.filtered &&
      r.conf >= 97 && j.best.quality >= 97 && /[.!?]$/.test(r.text) &&
      continuation(r.text)) {
    return commitCaption(j,now);
  }
  if (j.best.clear && parts.length === 1 &&
      (!j.unstable || (j.stable >= 2 && j.best.k === k))) return commitCaption(j,now);
  if (sameVowels) return commitCaption(j,now);
  // Two matching short questions or negated statements can stand on
  // their own. Avoid promoting a lone speaker from a dialogue pair.
  if (rows === 1 && r.lower && !r.upper && !j.waitForTop && !j.unstable &&
      j.stable >= 2 && j.best.k === k && k.split(' ').length === 3 &&
      (/^(?:Er|Har|Vil|Kan|Skal|Må|Var|Hvad|Hvor|Hvem) (?:du|vi|jeg|han|hun|de|det) [a-zæøå]+\?$/.test(r.text) ||
       /^(?:Det|Jeg|Vi|Du|Han|Hun|De) [a-zæøå]+ ikke[.!]$/.test(r.text)))
    return commitCaption(j,now);
  // Two matching readings can span short OCR dropouts. Otherwise
  // require three consecutive readings before relaxing the lower-row wait.
  if (rows === 1 && parts.length === 1 && r.lower && !r.filtered && !j.waitForTop && !waitForCondition &&
      r.conf >= 97 && j.best.quality >= 97 && !/^[-–—]/.test(r.text)) {
    if (j.best.follows && !r.upper && !j.unstable && (j.stable >= 2 || (j.misses && j.pending === k)))
      return commitCaption(j,now);
    if (j.stable >= 3 && now-j.first >= 360 && k.length >= 15 && k.split(' ').length >= 4 &&
        /[.!?,]$/.test(line) && j.best.k === k && (!r.upper || now-j.first >= 700))
      return commitCaption(j,now);
  }
  // Require a stable run before releasing a likely continuation. Keep
  // the longer wait for subordinate clauses whose upper row arrives late.
  if (parts.length === 1 && rows === 1 && !j.waitForTop && !r.upper &&
      /^[a-zæøå]/.test(line) && k.length >= 12 && j.stable >= 3 &&
      !/^(som|end|fordi|der|at|hvis|når|kan) /.test(k) && !waitForCondition &&
      now-j.first >= (/^(og|men|eller) /.test(k) || prepositions.has(k.split(' ')[0]) ? 450 : 1000)) {
    return commitCaption(j,now);
  }
  if ((r.lower || (!r.upper && /^(som|end at) /.test(r.text))) && parts.length === 1 && rows === 1 && k.length >= 12 &&
      now-j.first < (/^(?:[a-zæøå]|1 min )/.test(line) ? 1500 : j.unstable ? 1100 : 320)) {
    j.top = null;
    j.lastLower = now;
    j.held = true;
    return '';
  }
  if (rows > parts.length && now - j.first < 300) return '';
  if (k.length <= 3 && r.conf < 73 && j.hits < 3) return '';
  return commitCaption(j,now);
}
function commitCaption(j,now) {
  j.held = false;
  const {line,k,parts} = j.best;
  const recent = j.old && now - j.seen < 2600;
  j.decision = 'Tidligere læst';
  j.history = j.history.filter((h) => now - h.when < (h.k.length < 8 ? 1050 : 4800));
  const matches = h => h.scene === j.scene && (sameCaption(k,parts,h) ||
      (parts.length === 1 && h.parts.some(p => p.length >= 8 && similar(k, p))));
  // Two independent, confirmed turns may both be the same short reply.
  const newTurn = parts.length === 1 && reply.test(k) && j.stable >= 2 && j.old && j.old !== k;
  const duplicate = !newTurn && (j.reserved?.find(matches) || j.history.find(matches));
  if (duplicate) {
    j.duplicate = duplicate;
    if (duplicate.waiting) j.decision = 'Venter på tale';
    j.pending = '';
    return '';
  }
  let remaining = line.split('\n');
  const full = remaining.join(' ');
  if (recent) {
    // A one-word answer can legitimately recur in the next cue.
    const previous = j.parts.filter(p => p.length >= 8 || now - j.saidAt < 1050);
    const words = full.split(/\s+/);
    const n = j.old.split(' ').length;
    if (parts.length === 2 && j.parts.length === 2 && j.old.length >= 16 &&
        words.length > n && key(words.slice(0,n).join(' ')) === j.old) {
      // Text grew inside the second row, or wrapped at a new position.
      remaining = [words.slice(n).join(' ')];
    } else if (parts.length === 2) {
      // Match each previously spoken row at most once: two speakers
      // can say the very same thing, even if one row arrived first.
      remaining = remaining.filter((_, i) => {
        const match = previous.findIndex(p => similar(parts[i],p));
        if (match < 0) return true;
        previous.splice(match,1);
        return false;
      });
    } else if (previous.length) {
      // Vision sometimes merges both lines into a single observation.
      if (words.length > n && similar(key(words.slice(0, n).join(' ')), j.old)) {
        remaining = [words.slice(n).join(' ')];
        parts.splice(0, 1, j.old, key(remaining[0]));
      } else if (j.parts.length === 1 && words.length > n && j.old.length >= 8 &&
                 similar(key(words.slice(-n).join(' ')), j.old)) {
        remaining = [words.slice(0, -n).join(' ')];
        parts.splice(0, 1, key(remaining[0]), j.old);
      }
    }
  }
  j.pending = '';
  j.decision = remaining.length ? 'Godkendt' : 'Gentagelse';
  if (!remaining.length) return '';
  const cue = { id:j.id, first:j.first, when:now, k, parts, scene:j.scene, full, midte:j.best.midte,
    base:remaining.join(' ') !== full && j.latest?.waiting ? j.latest.id : undefined };
  if (parts.length === 1 && j.best.lower && !j.best.upper && j.best.clear &&
      k.length >= 20 && Math.abs(cue.midte?.[0]-50) <= 5) {
    const plain = withoutModelDigit(line);
    if (modelName.test(plain)) cue.model = {plain,numbered:plain === line ? null : line};
  }
  j.endsInComma = line.endsWith(',');
  j.firstSentence = key(line.match(/^[^.!?\n]+[.!?]/)?.[0] || '');
  j.old = k;
  j.lastLine = line;
  j.seen = now;
  j.saidAt = now;
  j.parts = parts;
  j.latest = j.accepted = cue;
  // Filter-only callers consume speech immediately. Live sessions
  // reserve the cue until the audio module accepts it or it is dropped.
  if (j.reserved) {
    cue.waiting = true;
    j.reserved.push(cue);
  } else j.history.push(cue);
  if (remaining.length === 2 && parts[0] === parts[1] && !/[.!?]$/.test(remaining[0]))
    remaining[0] += '.';
  return remaining.join(' ').trim();
}
function settleCaption(j,cue,played) {
  if (!cue?.waiting) return;
  cue.waiting = false;
  j.reserved = j.reserved.filter(h => h !== cue);
  if (played) {
    if (cue.scene === j.scene) j.history.push(cue);
    return;
  }
  // A queued extension may have omitted the row we just lost.
  for (const next of j.reserved) {
    if (next.base === cue.id) next.restore = true;
  }
  if (j.latest === cue) {
    j.latest = null;
    j.old = j.lastLine = j.firstSentence = '';
    j.parts = [];
    j.endsInComma = false;
    j.seen = j.saidAt = -Infinity;
  }
}
function releaseWaiting(j,candidate,now) {
  if (!j.pending || j.best !== candidate || !candidate.deadline) return '';
  if (candidate.slowClause && j.misses) return '';
  const elapsed = now-(candidate.verifyAt ?? j.first);
  if (elapsed < candidate.deadline || elapsed > 950 ||
      (candidate.verifyAt != null ? j.hits !== 2 : j.hits !== 1 || j.unstable)) return '';
  const result = commitCaption(j,now);
  if (result && candidate.verifyAt == null) j.accepted.early = true;
  if (!result) j.log?.('Kasseret',candidate.line,{replik:j.id,årsag:j.decision,ventetMs:now-j.first});
  return result;
}
module.exports = { accept, releaseWaiting, settleCaption };
