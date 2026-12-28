import { requireNativeModule } from 'expo';
import { createTTS } from './piper';
import { accept, releaseWaiting, settleCaption } from './filter';
export const api = requireNativeModule('Lyt');
export const delay = (n) => new Promise((r) => setTimeout(r, n));
let voice,
  active = null;
let serial = Promise.resolve();
let pronunciations = new Map();
let wordsVersion = 0;
// Danish Piper reads these spellings with sounds closer to the English
// name. Only match known, capitalized names and their Danish genitives.
// Leave ambiguous names such as Peter and Michael to the Danish voice.
const nameReadings = new Map([
  ['Bill','Bel'], ['Billy','Billie'], ['Bre','Bri'], ['Bree','Bri'],
  ['Bryan','Brien'], ['Gregg','Greg'], ['Harry','Hæri'], ['Kyle','Kajl'],
  ['Kylie','Kajli'], ['Mary','Mæri'], ['Ryan','Raj-an'], ['Shane','Shæjn'],
  ['Shawn','Shån'], ['Steve','Stivv'], ['Steven','Stephen'], ['Tyler','Tajler']
]);
export function setWords(version,words) {
  if (!Number.isSafeInteger(version) || version <= wordsVersion || !words) return;
  pronunciations = new Map(Object.entries(words));
  wordsVersion = version;
}
export function pronounce(text) {
  return text.replace(/[\p{L}\p{M}\p{N}_]+/gu, word => {
    const reading = pronunciations.get(word.toLowerCase()) ?? nameReadings.get(word);
    if (reading != null) return reading;
    const base = word.endsWith('s') && nameReadings.get(word.slice(0,-1));
    return base ? base+'s' : word;
  });
}
export function danishVoices(voices) {
  const unique = new Map();
  for (const v of voices) {
    if (v.identifier && /^da(?:[-_]|$)/i.test(v.language))
      unique.set(v.identifier, { id: v.identifier, name: v.name, quality: v.quality });
  }
  return [{ id: 'piper', name: 'Dansk Piper' },
    ...Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name, 'da'))];
}
export function availableVoice(voices, preferred) {
  return voices.some(v => v.id === preferred) ? preferred : 'piper';
}
async function generate(text, speed, id) {
  if (api.synthesize) return api.synthesize(id === 'piper' ? pronounce(text) : text, speed, id);
  if (id !== 'piper') return api.appleSpeech(text, speed, id);
  if (!voice)
    voice = createTTS({
      modelPath: { type: 'file', path: api.model() },
      modelType: 'vits',
      numThreads: 2,
      provider: 'cpu',
    }).catch((e) => {
      voice = null;
      throw e;
    });
  return (await voice).generateSpeech(pronounce(text), { sid: 0, speed });
}
export function stop() {
  active?.cancel();
  active = null;
  api.stop().catch(() => {});
}
// Vision returns normalized boxes. Prefer aligned light lettering over darker
// pixels, without assuming the subtitles stay at a fixed vertical position.
// A credit often pairs a person's name with a short English job title.
// Generic names alone cannot reliably be assigned a language.
const previewHeading = text => /^næste\s+gang[.:…!]*$/i.test(text.trim());
const narrativeStart = /^(?:HAN|HUN|DE|VI|JEG|DU) (?:ER|VAR|HAR|HAVDE|BLEV|KUNNE|SKULLE) [A-ZÆØÅ ,]{9,}$/;
function credit(text) {
  if (narrativeStart.test(text)) return false;
  if (/^(?:Reporter|Correspondent|Journalist),\s*[A-Z]{3,5}-TV$/i.test(text.trim())) return true;
  if (previewHeading(text) || /^[-–—]?(?:hvad|hvem|hvor|hvordan|hvorfor|hvornår) .*\b(?:du|vi|jeg|han|hun|det|de)\b/i.test(text)) return false;
  const title = text.trim().replace(/^[•*'’]\s*(?=[A-ZÆØÅ])/,'').replace(/[.,:]+$/,'');
  if (/^(?:[A-ZÆØÅ]+(?:EDE|TE|STOD|BLEV|ADT|ET)|BLEV|FIK|TOG|SAD|VAR|GIK) [A-ZÆØÅ ]{14,}$/.test(title) &&
      /\bOG\b/.test(title) && /\b(?:TIL|FRA|MED|FOR|AF|SIN|SIT|SINE)\b/.test(title)) return false;
  // Unpunctuated lower thirds can appear several frames before the role.
  if (/^[\p{L}'-]+,\s*\d{1,2}\s+[A-Z ]+['’]S (?:SON|DAUGHTER)$/u.test(title) ||
      /^(?:on the phone(?:\s*:.*)?|i telefonen\s*:.*)$/i.test(text.trim()) ||
      /['’]s (?:home|house|apartment)$/i.test(title) ||
      /^(?:[A-ZÆØÅ][a-zæøå'-]+ ){0,2}[A-ZÆØÅ][a-zæøå'-]+,\s*\d{1,2}$/.test(title)) return true;
  if (!/^[-–—]|[.!?…]$/.test(text.trim()) &&
      !/^(?:hej|ja|nej|tak|farvel|god|godt|mor|far|kom|stop|okay|jeg|du|vi|det|til|med|og|på|fra|for|er|har|kan|skal|hvad|hvor)\b/i.test(title) &&
      (/^[A-ZÆØÅÜÉ][A-ZÆØÅÜÉ ,&’'-]{3,}$/.test(title) ||
       /^[A-Za-zÆØÅæøå][a-zæøåé'-]{2,}(?: [A-ZÆØÅ][a-zæøåé'-]{1,}){1,3}$/.test(title))) return true;
  return /^(?:(?:executive|co[- ]?executive|associate|supervising|line|series|senior|assistant|casting|creative|art|production|film|music|sound|managing|co)[ -])*(?:producers?|directors?|editors?|writers?|designers?|supervisors?|managers?|assistants?|cinematographer|composer|photographer|creator|camera operator|director of photography|chief executive officer|founder|CEO|CFO|CTO|starring|special thanks|cast|end credits)$/i.test(title) ||
    /^(?:written|produced|directed|created|edited|music|screenplay|story|casting|based on a story) by(?: |$)/i.test(title) ||
    /^[a-z.'’ -]+['’]s (?:daughter|son|mom|dad|mum|mother|father|brother|sister|wife|husband|friend|manager)$/i.test(title) ||
    /^[A-Z.'’ -]+ (?:DAUGHTER|MOTHER|FATHER|WIFE|HUSBAND|MOM|DAD)$/.test(title);
}
// Match standalone camera overlays only. A time or date embedded in
// dialogue is not sufficient. Vision may combine the clock and date.
const clockStamp = /^(?:[ap]\.?\s*m\.?\s*)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?\s*m\.?)?(?:\s+|$)/i;
const dateStamp = /^(?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*\d{1,2}[,\s]+(?:19|20)\d{2,3}(?:\s*[a-z]{1,2})?|\d{1,4}[-/]\d{1,2}[-/]\d{2,4})$/i;
function videoStamp(text) {
  const value = text.trim();
  const rest = value.replace(clockStamp,'');
  return !rest || dateStamp.test(rest);
}
// Station graphics sometimes lose the left stroke of the A. Only
// exclude a standalone frequency, never a phrase containing one.
const frequency = /^(?:[AL]M\s*\d{3,4}|\d{3,4}\s*AM|FM\s*\d{2,3}(?:[.,]\d)?|\d{2,3}(?:[.,]\d)?\s*FM)$/;
function clearlyForeign(text) {
  if (text.length < 16 || text.split(/\s+/).length < 4 ||
      /[æøå]|\b(?:jeg|mig|dig|hun|det|og|ikke|til|hvad|hvor|eller|hej|tak|nej|du|din|skal|vores|han|hans|datter|vi|kan|med|har|der|som|sig)\b/i.test(text) ||
      /^(?:[A-Z][\p{L}'’-]+,?\s+)+[A-Z][\p{L}'’-]+[.,]?$/u.test(text)) return false;
  // Truncated newspaper columns can be too noisy for language detection.
  // A number at the start defeats the usual all-caps credit check.
  if (/^[A-Z0-9 ,.'’&:–—-]+$/.test(text) &&
      (text.match(/\b(?:YEAR|YEARS|OLD|HUSBAND|WIFE|MOTHER|FATHER|WOMAN|MANHUNT|SUSPECT|FOUND|GUILTY|MISSING|KILLED|MURDER|POLICE|CHARGED|ARRESTED|BREAKING|NEWS)\b/g)?.length || 0) >= 2)
    return true;
  if (/^(a|an|the) .+[-–]$/i.test(text) ||
      (text.match(/\b(?:the|were|was|with|this|that|from|their|and|she|they|would|which|his)\b/gi)?.length || 0) >= 2) return true;
  return api.foreignLanguage?.(text) === true;
}
// A newspaper behind the subtitle can leave isolated glyphs attached to
// the sentence. Only trim beside rejected print, never a normal "I ..." or number.
function trimPrint(text) {
  return text.replace(/^(?:[.,•]\s*[I1l]\s+|(?:[.,•]\s*)?[I1l][,.]?\s+[a-z•]\s+)(?=[A-ZÆØÅ][a-zæøå]+ .{10,}[.!?]$)/,'')
    .replace(/([.!?]) [a-z]{1,3} [a-z]{2,5} [a-hj-z]$/,'$1');
}
// Full frames preserve the TV width. Legacy text strips have already
// been cropped horizontally, so their midpoint says nothing about the TV.
function centered(x,right) {
  return Math.abs((x+right)/2-.5) <= .10 && x <= .55 && right >= .45;
}
function sameRow(row,box,full) {
  const gap = box.x-row.right;
  if (gap < -.015) return false;
  if (!full) return gap < Math.max(.07,box.h*3);
  if (gap >= .045 || Math.min(row.h,box.h) < .6*Math.max(row.h,box.h)) return false;
  // Avoid attaching a separate logo to an already centered phrase.
  // Keep normal word gaps and joins which bring the line closer to center.
  if (gap < .015) return true;
  const right = box.x+box.w;
  const drift = Math.abs((row.x+right)/2-.5);
  const standalone = (text,x,end,neighbor) => {
    const offset = Math.abs((x+end)/2-.5);
    const separateLabel = /\s/.test(neighbor) || /^[A-Z0-9]{2,}$/.test(neighbor);
    return offset <= .05 && drift > offset+(separateLabel ? .01 : .03) &&
      (/\s/.test(text) || /[.!?]$/.test(text));
  };
  return !standalone(row.text,row.x,row.right,box.text) && !standalone(box.text,box.x,right,row.text);
}
export function chooseCaption(frame, profile = {}) {
  if (!frame.observations) return frame;
  if (profile.full !== frame.full) {
    profile.samples = [];
    profile.top = profile.bottom = null;
    profile.full = frame.full;
  }
  const samples = profile.samples ??= [];
  const normal = samples.length >= 4 ? [...samples].sort((a,b)=>a-b)[samples.length >> 1] : 0;
  const largeLabels = [];
  const lines = [], excluded = [];
  function exclude(line,reason) {
    excluded.push({...line,reason});
  }
  const boxes = [];
  for (const o of frame.observations.slice().sort((a,b) => b.conf-a.conf)) {
    const contrast = o.light - o.background;
    if (frame.full && (o.light < 85 || contrast < 36 || o.h < .012 || o.h > .115)) continue;
    // Discard duplicate detections of the same pixels, not repeated words
    // in separate positions such as “Nej nej”.
    if (boxes.some(b => {
      const w = Math.min(b.x+b.w,o.x+o.w) - Math.max(b.x,o.x);
      const h = Math.min(b.y+b.h,o.y+o.h) - Math.max(b.y,o.y);
      return w > 0 && h > 0 && w*h > .8*Math.max(o.w*o.h,b.w*b.h);
    })) continue;
    boxes.push(o);
  }
  for (const o of boxes.sort((a,b) => a.x-b.x)) {
    const contrast = o.light - o.background;
    const cy = o.y + o.h/2;
    const row = lines.find(l => Math.abs(l.cy-cy) < .45*Math.min(l.h,o.h) && sameRow(l,o,frame.full));
    if (row) {
      row.text += ' ' + o.text;
      row.right = Math.max(row.right,o.x+o.w);
      row.conf = Math.min(row.conf,o.conf);
      row.h = Math.max(row.h,o.h);
      row.contrast = Math.max(row.contrast,contrast);
    } else {
      lines.push({ text:o.text, x:o.x, right:o.x+o.w, cy, h:o.h, conf:o.conf, contrast });
    }
  }
  // Center each complete row before considering pairs. A real long line
  // may start near the left border, and individual words need not be centered.
  const visible = lines.filter(l=>{
    l.mid = (l.x+l.right)/2;
    if (frame.full && !centered(l.x,l.right)) exclude(l,'side');
    else if (videoStamp(l.text)) exclude(l,'tidsstempel');
    else if (frequency.test(l.text.trim())) exclude(l,'frekvens');
    else if (normal && l.h > 1.65*normal && !previewHeading(l.text) &&
        !/^(?:næste|gang[.:…!]*)$/i.test(l.text.trim())) {
      largeLabels.push(l);
    } else return true;
    return false;
  });
  // Some preview cards stack the words instead of using a single line.
  const next = visible.find(l=>/^næste$/i.test(l.text));
  const below = next && visible.find(l=>/^gang[.:…!]*$/i.test(l.text) &&
    l.cy > next.cy && l.cy-next.cy < 2.5*Math.max(l.h,next.h) &&
    Math.abs(l.x+l.right-next.x-next.right) < .3);
  if (below) {
    next.text = 'Næste gang';
    next.conf = Math.min(next.conf,below.conf);
    visible.splice(visible.indexOf(below),1);
  }
  const candidates = [];
  for (const l of visible) {
    l.offset = Math.abs(l.mid-.5);
    l.score = l.conf/20 + Math.min(l.contrast,160)/22 + Math.min(7,l.text.length/3)
      - l.offset*18 - Math.abs(l.h-(normal || .038))*55;
    if (previewHeading(l.text)) {
      l.text = 'Næste gang';
      l.score = Math.max(7,l.score);
    }
  }
  // Two lines of Danish narration can look like a pair of credits.
  // Keep the second row only when it aligns with a Danish first row.
  const labels = visible.filter(l => credit(l.text) && !(
    /^[A-ZÆØÅ ]+ (?:I|PÅ|FRA|TIL|MED|OG|FOR) [A-ZÆØÅ ]+$/.test(l.text) &&
    visible.some(a=>narrativeStart.test(a.text) && l.cy>a.cy && l.cy-a.cy<2.35*Math.max(a.h,l.h) &&
      Math.abs(l.mid-a.mid)<.05 && /[ÆØÅ]/.test(a.text+l.text))));
  const usable = visible.filter(l => !labels.includes(l) && (previewHeading(l.text) || !labels.some(b =>
    Math.abs(l.cy-b.cy) < 2.5*Math.max(l.h,b.h) &&
    (Math.abs(l.mid-b.mid)<.16 || Math.abs(l.x-b.x)<.08) &&
    (/^[A-ZÆØÅÉÜ][A-Za-zÆØÅæøåÉéÜü.'’-]*(?:\s+[A-ZÆØÅÉÜ][A-Za-zÆØÅæøåÉéÜü.'’-]*){0,3}(?:,\s*\d+)?$/u.test(l.text) &&
     !/^(?:hej|ja|nej|tak|farvel|mor|far)\b/i.test(l.text))))).filter(l=>{
       if (!clearlyForeign(l.text)) return true;
       exclude(l,'sprog');
       return false;
     });
  for (const a of usable) {
    if (excluded.some(b=>b.reason !== 'tidsstempel' && Math.abs(a.cy-b.cy)<2.5*Math.max(a.h,b.h)))
      a.text = trimPrint(a.text);
    candidates.push([a.score,[a]]);
    for (const b of usable) {
      const gap = b.cy-a.cy, height = Math.max(a.h,b.h);
      if (gap < height*.53 || gap > height*2.35 || Math.min(a.h,b.h) < height*.54) continue;
      if (frame.full ? Math.abs(a.mid-b.mid) > .10 :
          Math.abs(a.mid-b.mid) > .15 && Math.abs(a.x-b.x) > .06) continue;
      candidates.push([a.score+b.score+3,[a,b]]);
    }
  }
  candidates.sort((a,b) => b[0]-a[0]);
  const top = candidates[0]?.[1] || [];
  const foreign = top.length === 2 && clearlyForeign(top.map(l => l.text).join(' '));
  const [score, selected] = (foreign ? candidates.find(([,ls]) =>
    ls.every(l => !top.includes(l)) && !clearlyForeign(ls.map(l => l.text).join(' '))) : candidates[0]) || [0,[]];
  const rows = frame.full && score < 6 ? [] : selected;
  // Learn from sentence-like rows only. A change of vertical position
  // is allowed. Location is a hint for waiting, never a rejection rule.
  const upper = rows.length === 1 && profile.top != null &&
    Math.abs(rows[0].cy-profile.top) < rows[0].h*.45;
  const lower = rows.length === 1 && profile.bottom != null &&
    Math.abs(rows[0].cy-profile.bottom) < rows[0].h*.45;
  // Relearn after a zoom change, even if all the new rows are larger.
  const oversized = largeLabels.length;
  profile.misses = oversized && !rows.length ? (profile.misses || 0)+1 : 0;
  if (profile.misses >= 5 && largeLabels.some(o =>
      o.conf >= 85 && /^(?:[-–—]?(?:jeg|vi|du|det|han|hun) )/i.test(o.text) && o.text.length > 18)) {
    samples.length = 0;
    profile.top = profile.bottom = null;
  }
  for (const l of rows) {
    if (l.conf >= 85 && l.text.split(/\s+/).length >= 4 && /[a-zæøå]/.test(l.text)) {
      samples.push(l.h);
      if (samples.length > 21) samples.shift();
    }
  }
  if (rows.length === 2) {
    profile.top = rows[0].cy;
    profile.bottom = rows[1].cy;
  }
  const filtered = oversized > 0 || foreign || labels.length > 0 || (!rows.length && excluded.length > 0);
  return { rejected:!rows.length ? (foreign ? top : labels).concat(excluded,largeLabels).map(l=>l.text).join(' ').slice(0,120) : '',
    ocr:frame.ocr, upper, lower, oversized, normal, heights:rows.map(l=>l.h), separate:rows.length === 2,
    filtered, rows:!rows.length && filtered ? 0 : Math.max(frame.expected || 0,rows.length),
    midte:frame.full && rows.length ? rows.map(l=>Math.round(l.mid*100)) : undefined,
    fravalgt:excluded.length ? excluded.slice(0,4).map(l=>({grund:l.reason,midte:frame.full?Math.round(l.mid*100):undefined})) : undefined,
    text:rows.map(l => l.text).join('\n'),
    conf:rows.length ? Math.round(rows.reduce((n,l) => n+l.conf,0)/rows.length) : 0 };
}
export function listen({ phone, rate, voiceId = () => 'piper', update, fail, log = () => {}, demo = false, sample, readyCue = false }) {
  stop();
  const j = (active = { parts: [], history: [], reserved: [], queue: [], end: 0, log });
  const live = () => active === j;
  const armed = api.armAudio?.().then(() => true, () => false);
  // A short answer can expire while its question is still being read.
  // Allow the exchange and the following queued line to drain, but only
  // behind actual audio. A stalled synthesizer gets no extra time.
  function limit(x,normal) {
    return x.exchange && j.end > x.t ? 4500 : normal;
  }
  function discard(x,reason) {
    if (!x?.cue?.waiting) return;
    settleCaption(j,x.cue,false);
    if (j.current === x) j.current = null;
    log('Kasseret',x.text,{replik:x.cue.id,årsag:reason,ventetMs:Date.now()-x.t});
  }
  j.cancel = () => {
    discard(j.current,'Stoppet før afspilning');
    for (const x of j.queue) discard(x,'Stoppet i kø');
    if (j.pending) log('Kasseret',j.best.line,{replik:j.id,årsag:'Stoppet før godkendelse',ventetMs:Date.now()-j.first});
  };
  const bail = (e) => {
    if (live()) {
      stop();
      fail(e);
    }
  };
  async function pump() {
    if (j.busy) return;
    j.busy = true;
    try {
      while (live() && j.queue.length) {
        const x = j.current = j.queue.shift();
        const start = Date.now();
        if (!x.demo && start - x.t > limit(x,2500)) {
          discard(x,'For gammel i kø');
          continue;
        }
        if (x.cue?.restore) x.text = x.cue.full;
        if (armed && !(await armed)) throw Error('audio');
        const task = serial.then(() => (live() ? generate(x.text, rate(), voiceId()) : null));
        serial = task.catch(() => {});
        const audio = await task;
        if (!live()) return;
        const frames = audio?.frames ?? audio?.samples?.length;
        if (!frames || !audio.sampleRate) throw Error('voice');
        const tts = Date.now() - start;
        while (live() && j.end - Date.now() > 180) await delay(35);
        if (!live()) return;
        if (!x.demo && Math.max(j.end,Date.now()) - x.t > limit(x,3400)) {
          discard(x,'For gammel før afspilning');
          update({ slow: true, tts });
          continue;
        }
        if (audio.clip != null) await api.playClip(audio.clip);
        else await api.play(audio.samples, audio.sampleRate);
        if (!live()) return;
        const at = Math.max(j.end, Date.now());
        if (!x.help) j.lastAudio = x;
        j.end = at + (1000 * frames) / audio.sampleRate;
        const latency = Math.round(at - (x.cue?.first ?? x.t));
        if (x.cue) {
          settleCaption(j,x.cue,true);
          log('Afspil',x.text,{replik:x.cue.id,ms:latency,taleMs:tts,køMs:start-x.t,
            lydVentMs:Math.round(at-start-tts),kø:j.queue.length});
        }
        j.current = null;
        update(x.help ? { speakingUntil: j.end } :
          { said: x.text, startsAt: at, speakingUntil: j.end, tts, latency, slow: false });
        if (x.demo) {
          await delay(Math.max(0, j.end - Date.now() + 140));
          if (live() && demo) {
            stop();
            update({ done: true });
          }
        }
      }
    } catch {
      if (live()) discard(j.current,'Stemmefejl');
      bail('voice');
    } finally {
      j.busy = false;
    }
  }
  function queue(x) {
    // Let brief bursts drain in order. Never build an unbounded backlog
    // or change the user's voice speed to keep up.
    while (j.queue.length && x.t-j.queue[0].t > limit(j.queue[0],2500)) discard(j.queue.shift(),'For gammel i kø');
    if (j.queue.length >= 4) discard(j.queue.shift(),'Køen er fuld');
    const previous = j.queue[j.queue.length-1] || j.current || (x.t < j.end && j.lastAudio);
    if (previous && x.t-previous.t <= 2400) {
      const short = x.text.length <= 24 && x.text.split(' ').length <= 4 && /[.!?]$/.test(x.text);
      x.reply = short && (/\?$/.test(previous.text) || (previous.reply && /\?$/.test(x.text)));
      x.exchange = x.reply || previous.reply;
    }
    j.queue.push(x);
    if (x.cue) log('I kø',x.text,{replik:x.cue.id,ventetMs:x.t-x.cue.first,kø:j.queue.length,
      aktiv:j.current?.cue?.id,lydTilbageMs:Math.max(0,Math.round(j.end-x.t))});
    pump();
  }
  if (demo) {
    queue({ text: sample || 'Hej. Jeg er klar til at læse underteksterne for dig.', t: Date.now(), demo: true });
    return;
  }
  async function read() {
    const profile = {};
    let lastRetry = -Infinity, lastPicture = Date.now(), announced = false;
    let failures = 0,
      last = 0;
    while (live()) {
      let r;
      const t = Date.now();
      try {
        const frame = await api.read(phone, t-lastRetry >= 650 || !!j.pending);
        r = chooseCaption(frame, profile);
        const net = frame.boxMs == null ? undefined :
          Math.max(0,frame.fetchMs-frame.queueMs-frame.boxMs);
        r.timing = { hentMs:frame.fetchMs, billedKøMs:frame.queueMs, blikMs:frame.boxMs,
          forbindelseMs:net, billedKb:frame.kb, visionMs:frame.ocr,
          midte:r.midte, fravalgt:r.fravalgt,
          ekstraMs:frame.retryMs, store:r.oversized || undefined, højde:r.heights?.map(h=>Math.round(h*1000)), normal:r.normal ? Math.round(r.normal*1000) : undefined, kilde:phone ? (api.synthesize ? 'Android' : 'iPhone') : 'Blik' };
        if (frame.threshold) {
          lastRetry = t;
          r.threshold = frame.threshold;
        }
        failures = 0;
      } catch {
        if (!live()) return;
        log('Billedfejl', '', { forsøg: failures + 1, ms:Date.now()-t, kilde:phone ? (api.synthesize ? 'Android' : 'iPhone') : 'Blik' });
        if (++failures >= 3 || Date.now()-lastPicture >= 6500) {
          bail('link');
          return;
        }
        if (phone || failures > 1 || Date.now()-t < 750) await delay(350);
        continue;
      }
      if (!live()) return;
      const now = Date.now();
      r.cycle = now - t;

      // A fresh image without a caption is a healthy camera. Empty bytes aren't.
      if (r.empty || r.cycle > 2150) {
        if (now-lastPicture >= 6500) {
          log('Intet billede','',{ms:now-lastPicture});
          bail('link');
          return;
        }
      } else {
        lastPicture = now;
        if (!announced && readyCue && !r.rows) queue({text:'Klar.',t:now,help:true});
        announced = true;
      }
      if (r.cycle > 2150) {
        log('Langsomt billede', r.text || '', { ms:r.cycle, linjer:r.rows, ...r.timing });
        update({ slow: true });
        continue;
      }
      const text = accept(j, r, now, r.rows);
      // A stalled fetch must not block a complete Danish line. Only the
      // same still-pending observation may be released by this timer.
      if (!phone && j.pending && j.best?.deadline &&
          ((j.hits === 1 && j.first === now) || j.best.verifyAt === now)) {
        const candidate = j.best;
        setTimeout(() => {
          if (!live()) return;
          const ready = releaseWaiting(j,candidate,Date.now());
          if (!ready) return;
          log('Godkendt under billedhentning',ready,{replik:j.accepted.id,ventetMs:Date.now()-j.accepted.first});
          queue({text:ready,t:Date.now(),cue:j.accepted});
          update({text:ready});
        }, candidate.deadline);
      }
      if (j.recovered) log('Godkendt efter billedskift', text, { replik:j.accepted.id,ventetMs:now-j.recovered.when });
      const current = j.pending ? j.id : j.duplicate?.id ??
        (j.decision === 'Gentagelse' || (text && !j.recovered) ? j.latest?.id : undefined);
      log(r.filtered && !r.rows ? 'Sprog eller titel' : j.decision, r.text || r.rejected || '',
        { replik:current, sikkerhed: r.conf, linjer: r.rows, ms: r.cycle, ...r.timing,
        nederst:r.lower || undefined, øverst:r.upper || undefined, aktiv:j.current?.cue?.id,
        venterPåTale:current === j.latest?.id && j.latest?.waiting || undefined,
        tærskel: r.threshold, kø: j.queue.length, ...(!j.recovered && text && text !== r.text ? { tilTale:text } : {}) });
      if (text) queue({ text, t:now, cue:j.accepted });
      if (now - last > 600 || text) {
        last = now;
        update({ ocr: r.ocr, frame: r.cycle, rows: r.rows, empty: !!r.empty, slow: false, ...(text ? { text } : {}) });
      }
      await delay(Math.max(24, 178 - r.cycle));
    }
  }
  read().catch(() => bail('link'));
  // Short prompts share the same audio queue as subtitles. A pause cancels both.
  return text => {
    if (!live() || j.queue.some(x=>x.help) || j.current?.help || j.queue.length >= 3) return;
    queue({text,t:Date.now(),help:true});
  };
}
// Only allow short, known diagnostic codes into the UI. Never display raw native errors.
const messages = new Map([
  ['setup', 'B01 · Kunne ikke starte parring. Scan igen.'],
  ['join', 'W01 · Wi-Fi fejlede. Tjek Bliks netværk.'],
  ['joinWait', 'W02 · Telefonen svarede ikke på Wi-Fi-valget.'],
  ['pin', 'T01 · Certifikatet passer ikke til koden. Scan koden på Blik.'],
  ['trust', 'T02 · Kunne ikke kontrollere Bliks certifikat.'],
  ['id', 'B02 · Forkert boks. Scan koden på Blik.'],
  ['response', 'B03 · Blik sendte et ugyldigt svar.'],
  ['timeout', 'N01 · Blik svarede ikke i tide.'],
  ['wifiPath', 'W03 · Kan ikke nå Blik via Wi-Fi. Tjek forbindelsen.'],
  ['denied', 'W04 · Tillad Lokalt netværk i Indstillinger.'],
  ['noAddress', 'W05 · Ingen IP-adresse fra Blik endnu.'],
  ['unreachable', 'W06 · Ingen rute til Blik.'],
  ['lookup', 'W07 · Fandt ikke Bliks lokale navn.'],
  ['connectTimeout', 'N06 · Forbindelsen tog for lang tid.'],
  ['refused', 'N07 · Blik afviste forbindelsen.'],
  ['closed', 'N08 · Forbindelsen blev afbrudt.'],
  ['wake', 'K01 · Bliks kamera startede ikke.'],
  ['store', 'B04 · Forbundet, men koden blev ikke gemt.'],
  ['url:-1022', 'T03 · iOS blokerede forbindelsen til Blik.'],
  ['url:-1009', 'N02 · Tjek Wi-Fi og Lokalt netværk i Indstillinger.'],
  ['url:-1004', 'N03 · Kan ikke åbne forbindelsen til Blik.'],
  ['url:-1001', 'N04 · Tiden løb ud hos Blik.'],
]);
export function blikMessage(error) {
  const code = error?.message || '';
  if (messages.has(code)) return messages.get(code);
  if (/^posix:\d{1,5}$/.test(code)) return 'N09 · Netværksfejl ' + code.slice(6);
  if (/^tls:-?\d{1,6}$/.test(code)) return 'TLS · Sikker forbindelse fejlede ' + code.slice(4);
  if (/^wifi:-?\d{1,6}$/.test(code)) return 'Wi-Fi · iOS-fejl ' + code.slice(5);
  if (/^http:\d{3}$/.test(code))
    return 'Blik ' + code.slice(5) + (['http:401','http:403'].includes(code)
      ? ' · Adgang afvist. Scan koden igen.' : ' · Fejl i svaret fra Blik.');
  if (/^url:-?\d{1,6}$/.test(code))
    return (code.startsWith('url:-12') ? 'TLS · Sikker forbindelse fejlede ' : 'Netværksfejl ') + code.slice(4);
  return 'N05 · Forbindelsen til Blik fejlede.';
}
async function bounded(work, ms, reason) {
  let timer;
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(reason)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}
export async function box(route = 'status', params = {}, ms = 8500) {
  const raw = await bounded(api.box(route, JSON.stringify(params)), ms, 'timeout');
  if (typeof raw !== 'string') throw Error('response');
  if (raw.startsWith('!')) throw Error(raw.slice(1));
  try {
    const s = JSON.parse(raw);
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw Error();
    return s;
  } catch {
    throw Error('response');
  }
}
function retryable(e) {
  return /^posix:\d{1,5}$/.test(e?.message) ||
    ['noAddress','unreachable','lookup','connectTimeout','refused','closed','wifiPath','timeout','url:-1001','url:-1003','url:-1004','url:-1005','url:-1009'].includes(e?.message);
}
export async function pair(keys, canceled, progress = () => {}) {
  async function configure(bonjour = false) {
    try {
      const setup = bonjour ? api.configureBonjour(keys.token, keys.pin)
                            : api.configure(keys.id, keys.token, keys.pin);
      await bounded(setup, 2000, 'setup');
    } catch { throw Error('setup'); }
  }
  async function verify(ms) {
    const s = await box('status', {}, ms);
    if (typeof s.id !== 'string' || !s.id) throw Error('response');
    if (s.id !== keys.id) throw Error('id');
    if (typeof s.awake !== 'boolean') throw Error('response');
    return s;
  }
  const local = () => api.onBoxNetwork();
  const startedLocal = local();
  progress('Tjekker Blik …');
  await configure();
  if (canceled()) return;
  try {
    return await verify(8000);
  } catch (e) {
    // A reply from the wrong box or a TLS failure cannot be fixed by retrying Wi-Fi.
    if (!retryable(e)) throw e;
  }
  if (canceled()) return;
  // A local address is only a routing hint. A successful pinned status
  // request is required before accepting any box.
  if (!local()) {
    progress('Tilslutter Wi-Fi …');
    let result;
    try {
      // iOS may finish DHCP before apply() calls its completion handler.
      // Observe the local interface without starting a second join.
      const joining = api.join(keys.ssid, keys.password);
      const waiting = Symbol('waiting');
      const until = Date.now() + 15000;
      do {
        result = await bounded(joining, Math.min(350, Math.max(1,until-Date.now())), 'tick')
          .catch(e => { if (e?.message === 'tick') return waiting; throw e; });
        if (canceled()) return;
        if (local()) { result = 'ok'; break; }
        if (result !== waiting) break;
      } while (Date.now() < until);
      if (result === waiting) throw Error('joinWait');
    } catch (e) {
      if (!local()) throw Error(e?.message === 'joinWait' ? 'joinWait' : 'join');
    }
    if (result && result !== 'ok') throw Error(result);
  }
  if (canceled()) return;
  progress('Venter på Blik …');
  // apply() may finish before DHCP. Never equate a local address with identity.
  for (let i = 0; i < 20 && !local(); i++) {
    if (canceled()) return;
    await delay(200);
  }
  // Retry only the idempotent status probe. Keep the successful endpoint
  // for camera requests. A failed name lookup must not hide an IP error.
  let directError;
  const attempts = startedLocal ? [true, false] : [false, true, false];
  for (const bonjour of attempts) {
    if (canceled()) return;
    if (bonjour && (!local() || typeof api.configureBonjour !== 'function')) continue;
    await configure(bonjour);
    if (canceled()) return;
    await delay(250);
    if (canceled()) return;
    try {
      return await verify(8000);
    } catch (e) {
      if (!retryable(e)) throw e;
      if (!bonjour) directError = e;
    }
  }
  if (!canceled()) throw directError || Error('noAddress');
}
