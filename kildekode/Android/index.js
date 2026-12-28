import React, { useEffect, useRef, useState } from 'react';
import { Platform, BackHandler, PermissionsAndroid, AppState, Alert, Linking, View, Text, Pressable, Modal, StyleSheet } from 'react-native';
import { registerRootComponent } from 'expo';
import { Camera, CameraView } from 'expo-camera';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import appConfig from './app.json';
import * as Speech from 'expo-speech';
import * as Store from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Screen } from './Screen';
import { parsePair } from './pair';
import { api, setWords, pair, blikMessage, listen, stop, box, delay, danishVoices, availableVoice } from './session';
import { remedy } from './guide';
const android = Platform.OS === 'android';
const phoneName = android ? 'Android' : 'iPhone';
async function connectBlik(keys, canceled, progress) {
  if (android) {
    const permissions = Platform.Version >= 33 ? ['android.permission.NEARBY_WIFI_DEVICES'] :
      ['android.permission.ACCESS_COARSE_LOCATION','android.permission.ACCESS_FINE_LOCATION'];
    if (Platform.Version >= 37 && api.needsLocalPermission?.()) permissions.push('android.permission.ACCESS_LOCAL_NETWORK');
    const result = await PermissionsAndroid.requestMultiple(permissions);
    if (permissions.some(p => result[p] !== 'granted')) throw Error('denied');
    if (canceled()) return;
  }
  return pair(keys,canceled,progress);
}
const initial = {
  guidance: true, helping: false, recovery: null, wordsNote: '', boxNote: '',
  phone: true,
  tab: 'listen',
  status: null,
  picture: '',
  problem: '',
  rate: 1.3,
  voices: danishVoices([]),
  voiceId: 'piper',
  setting: null,
  metrics: {},
  showCaptions: true,
  marking: null,
  logging: false,
  logStatus: '',
  release: 0, dictionary: 0, checking: false, installing: false, updateNote: "", known: null,
  paired: false,
  busy: false,
  listening: false,
  shutdownAccepted: false,
  demo: false,
};
const storage = { keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const projectURL = 'https://github.com/Ghitafjorback/Lyt-med-og-Blik';
function App() {
  const insets = useSafeAreaInsets();
  const [a, set] = useState(initial),
    live = useRef(initial),
    key = useRef(null),
    preferred = useRef(null),
    generation = useRef(0),
    scanLock = useRef(false);
  const state = () => live.current;
  const prompts = useRef(0), guideDuringFilm = useRef(null), previewing = useRef(false);
  const captionTimer = useRef(null);
  const captionsChanged = useRef(false);
  const pausing = useRef(null), startingPhone = useRef(false);
  const permissionDialog = useRef(false);
  function stopHelp() {
    prompts.current++;
    if (state().helping) {
      put({helping:false});
      if (android) { stop(); return; }
      return Speech.stop().catch(()=>{});
    }
  }
  function speak(text, automatic = false) {
    if (!text || state().background || (automatic && (!state().guidance || state().listening ||
        ['headphonesLost','interrupted'].includes(state().recovery?.code)))) return;
    if (state().listening) return guideDuringFilm.current?.(text);
    if (state().demo || typeof Speech === 'undefined') return;
    const token = ++prompts.current;
    const done = () => { if (prompts.current === token) put({helping:false}); };
    put({helping:true});
    if (android) {
      // The bundled Danish voice also works when Android only has English voices.
      listen({demo:true, sample:text, phone:state().phone, rate:()=>1,
        voiceId:()=>state().voiceId, update:p=>{if(p.done)done();}, fail:done});
      return;
    }
    return Speech.stop().then(() => {
      if (token !== prompts.current || state().listening || state().background) return;
      Speech.speak(text, {language:'da-DK',rate:0.96,useApplicationAudioSession:false,
        onDone:done, onError:done, onStopped:done});
    }).catch(done);
  }
  function problem(code, diagnostic = '', forPhone = state().phone) {
    const [message,label,action] = android && code==='denied'
      ? [Platform.Version>=33 ? 'Tillad enheder i nærheden' : 'Tillad placering for at finde Blik','Åbn Indstillinger','settings']
      : remedy(code,forPhone);
    if (state().recovery?.code === code && state().problem === message) return;
    put({problem:message,recovery:{code,label,action,diagnostic}});
    if (!['headphonesLost','interrupted','cameraPaused'].includes(code))
      speak(message+' Tryk på '+label+'.', true);
  }
  // Only mode, source and speed leave the app for the lock screen.
  const island = useRef({ open:false, last:0, until:0, pending:Promise.resolve() });
  function publish(mode, start = false) {
    if (!api.liveStatus) return;
    const c = island.current, { phone, rate } = state();
    const speed = Math.round(rate * 10);
    c.last = Date.now();
    c.mode = mode;
    c.speed = speed;
    c.pending = c.pending.then(() => api.liveStatus(mode, phone, speed, start)).catch(() => {});
  }
  function syncIsland(prev, b) {
    if (!api.liveStatus) return;
    const c = island.current, start = b.listening && !prev.listening;
    if (c.open && (!b.listening || b.phone !== prev.phone || b.demo || b.scan || b.installing || b.shutdownAccepted ||
        (!b.phone && b.status?.awake === false))) {
      c.open = false;
      publish('end');
    }
    if (start) c.open = true;
    if (!c.open) return;
    if (!b.listening || start) c.until = 0;
    else if (b.metrics.speakingUntil !== prev.metrics.speakingUntil)
      c.until = b.metrics.speakingUntil || 0;
    const mode = Date.now() < c.until ? 'speaking' : 'ready';
    if (start || mode !== c.mode || Math.round(b.rate * 10) !== c.speed ||
        (prev.background && !b.background) || (b.listening && Date.now() - c.last > 25000))
      publish(mode, start || !!(b.listening && prev.background && !b.background));
  }
  function put(p) {
    const prev = state();
    live.current = { ...state(), ...p };
    if (p.problem === '') live.current.recovery = null;
    set(live.current);
    syncIsland(prev, live.current);
  }
  const entries = useRef([]);
  function record(event, text = '', fields = {}) {
    if (!state().logging) return;
    const time = new Date().toISOString().slice(11,23);
    const { tilTale, ...timings } = fields;
    const line = JSON.stringify(state().logText ?
      { event, text: String(text).slice(0,320), ...fields } : {event, ...timings});
    entries.current.push(time + ' ' + line.slice(0,900));
    if (entries.current.length > 1200) entries.current.splice(0,100);
    if (state().logStatus && event === 'Start') put({logStatus:''});
  }
  function halt() {
    stopHelp(); guideDuringFilm.current = null; previewing.current = false;
    clearTimeout(pausing.current);
    clearTimeout(captionTimer.current);
    if (state().listening) record('Stop');
    stop();
    put({ listening: false, demo: false, waiting: false, caption:'' });
  }
  function reset(phone) {
    generation.current++;
    startingPhone.current = false;
    halt();
    if (state().phone) api.phone('sleep', true, 0).catch(() => {});
    put({ phone, marking:null, acceptView:false, resumeAfterFind:false, shutdownAccepted:false, status: null, picture: '', problem: '', busy: false, metrics: {} });
  }
  async function permission(g) {
    let p;
    permissionDialog.current = android;
    try {
      if (android) p = await Camera.getCameraPermissionsAsync();
      if (!p?.granted) p = await Camera.requestCameraPermissionsAsync();
      // The Android permission sheet pauses the Activity. Wait for onResume,
      // but never start a camera if the user left the app in the meantime.
      for (let i=0; android && state().background && i<20 && g===generation.current; i++)
        await delay(50);
    } finally { permissionDialog.current=false; }
    if (g !== generation.current || state().background) return false;
    if (!p.granted) problem('cameraPermission');
    return p.granted;
  }
  async function openScan() {
    reset(state().phone);
    const g = generation.current;
    if (await permission(g)) {
      scanLock.current = false;
      put({ scan: true });
      speak('Peg kameraet mod koden på Blik. Tryk på Fortryd for at gå tilbage.',true);
    }
  }
  function cancelScan() {
    stopHelp();
    scanLock.current = true;
    generation.current++;
    put({scan:false,busy:false});
    reconnect();
  }
  function refreshVoices() {
    const voices = danishVoices(api.appleVoices());
    if (android && !api.voicesReady()) return;
    put({ voices, voiceId: availableVoice(voices, preferred.current) });
  }
  function rememberSource(phone) {
    return Store.setItemAsync('lyt.source', phone ? 'phone' : 'box', storage);
  }
  function reconnect() {
    const b = state();
    if (b.shutdownAccepted || !key.current || !b.paired || b.phone || b.busy || b.scan || b.background ||
        b.demo || b.listening || b.waiting || b.status?.awake === false) return;
    connect(true).catch(() => { put({busy:false}); problem('setup'); });
  }
  async function connect(automatic = false) {
    const phone = state().phone;
    if (!phone && !key.current) return openScan();
    const g = ++generation.current;
    startingPhone.current = phone;
    put({ busy: true, shutdownAccepted:false, problem: '', phase: '' });
    try {
      if (phone && !(await permission(g))) {
        if (g === generation.current) put({busy:false});
        return false;
      }
      let status = phone
        ? await api.phone('wake', true, 0)
        : await connectBlik(key.current, () => g !== generation.current, phase => {
            if (g === generation.current) put({ phase });
          });
      if (g !== generation.current) return false;
      if (!phone && !status.awake && !automatic) {
        put({ phase: 'Starter kamera …' });
        status = await box('wake');
        if (status.id !== key.current?.id) throw Error('id');
        if (!status.awake) throw Error('wake');
      }
      if (g !== generation.current) return false;
      put({ busy: false, status,updateNote:'' });
      return true;
    } catch (error) {
      if (g === generation.current) {
        if (phone) {
          reset(true);
          problem('cameraBusy');
        } else {
          put({busy:false,status:null,picture:''});
          problem(error.message,blikMessage(error));
        }
      }
      return false;
    } finally {
      if (g === generation.current) startingPhone.current = false;
    }
  }
  async function scanned({ data }) {
    if (scanLock.current) return;
    stopHelp();
    scanLock.current = true;
    let keys;
    try {
      keys = parsePair(data);
    } catch {
      put({scan:false});
      return problem('scan');
    }
    put({scan:false,busy:true,phase:'Læser kode …',problem:''});
    const g = ++generation.current;
    const canceled = () => g !== generation.current;
    try {
      await delay(400);
      if (canceled()) return;
      let status = await connectBlik(keys, canceled, phase => { if (!canceled()) put({phase}); });
      if (canceled()) return;
      if (!status.awake) status = await box('wake');
      if (canceled()) return;
      if (status.id !== keys.id) throw Error('id');
      if (!status.awake) throw Error('wake');
      await Store.setItemAsync('lyt.box',data.trim(),storage).catch(()=>{throw Error('store');});
      key.current = keys;
      put({phone:false,paired:true,boxName:keys.ssid,busy:false,status,updateNote:'',problem:''});
      await rememberSource(false).catch(()=>{});
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (error) {
      if (canceled()) return;
      await api.clear().catch(() => {});
      if (canceled()) return;
      put({busy:false});
      problem(error.message,blikMessage(error),false);
    }
  }
  function lostView(status, resume) {
    put({status,waiting:false,resumeAfterFind:resume,tab:'camera'});
    problem('lost');
  }
  async function control(route, p = {}) {
    const g = generation.current,
      phone = state().phone,
      resume = (route === 'find' || route === 'full') && (state().listening || state().resumeAfterFind);
    if (route === 'find') put({acceptView:false,problem:''});
    if (route === 'sleep' || route === 'shutdown' || route === 'find') halt();
    try {
      const status = phone ? await api.phone(route, p.auto ?? true, p.lens ?? 0) : await box(route, p);
      if (g !== generation.current) return;
      if (status.off) {
        reset(false);
        // Blik acknowledges before poweroff. It cannot confirm after Wi-Fi stops.
        const accepted = generation.current;
        put({ shutdownAccepted: true });
        delay(12000).then(() => {
          if (accepted === generation.current) put({ shutdownAccepted: false });
        });
        return;
      }
      put({
        status,
        problem: '',
        waiting:!!resume, resumeAfterFind:false, acceptView:route==='full' || state().acceptView,
        ...(!status.awake ? { picture: '' } : {}),
      });
    } catch (e) {
      if (g === generation.current) problem(e.message,phone ? '' : blikMessage(e));
    }
  }
  async function begin(demo = false, sample) {
    if (state().listening || state().demo) {
      halt();
      return;
    }
    const ending = stopHelp();
    if (ending) await ending;
    if (state().background || state().listening || state().demo || state().busy) return;
    if (!demo && !state().status?.awake) {
      if (!(await connect())) return;
    }
    if (!demo && state().status?.searching) {
      put({ tab: 'camera', waiting: true });
      return;
    }
    if (!demo && state().status?.problem === 'lost' && !state().acceptView)
      return lostView(state().status,true);
    if (!demo && state().phone && state().background) return;
    previewing.current = demo;
    put({ listening: !demo, demo, problem: '', metrics: {},resumeAfterFind:false });
    if (!demo) record("Start", state().phone ? phoneName : "Blik", {tempo:state().rate});
    guideDuringFilm.current = listen({
      log:record, sample, readyCue:state().guidance,
      phone: state().phone,
      rate: () => state().rate,
      voiceId: () => state().voiceId,
      demo,
      update: (p) => {
        if (p.done) return put({demo:false});
        put({ metrics: { ...state().metrics, ...p } });
        if (!demo && p.said) {
          // play() schedules audio up to 180 ms ahead. Keep the previous
          // caption until the new buffer actually starts.
          clearTimeout(captionTimer.current);
          const show = () => {
            if (!state().listening || state().background || !state().showCaptions) return;
            put({caption:p.said});
            captionTimer.current = setTimeout(()=>put({caption:''}),Math.max(0,p.speakingUntil-Date.now())+350);
            captionTimer.current?.unref?.();
          };
          const wait = (p.startsAt || 0)-Date.now();
          if (wait>0) captionTimer.current = setTimeout(show,wait);
          else show();
        }
        if (p.speakingUntil) {
          clearTimeout(pausing.current);
          pausing.current = setTimeout(() => {
            if (state().metrics.speakingUntil === p.speakingUntil)
              put({metrics:{...state().metrics,speakingUntil:0}});
          }, Math.max(0,p.speakingUntil-Date.now()));
          pausing.current?.unref?.();
        }
      },
      fail: (code) => {
        if (code==='link' || (!demo && state().phone)) reset(state().phone);
        else halt();
        problem(code);
      },
    });
  }
  function available(b) {
    const id=key.current?.id;
    if (!id || !b.paired || !b.release) return false;
    const v=b.status;
    if (!b.phone && v?.id===id) return !!(v.ota && b.release>v.version);
    return b.known?.id===id && b.release>b.known.version;
  }
  const checking = useRef(false), lastCheck = useRef(0);
  async function checkUpdates(manual = false) {
    if (!api.checkUpdates || checking.current || state().installing) return;
    if (!manual && lastCheck.current && Date.now()-lastCheck.current < 6*3600000) return;
    checking.current=true;
    put({checking:true, ...(manual ? {updateNote:''} : {})});
    try {
      for (const online of [false,true]) {
        const info=JSON.parse(await api.checkUpdates(online));
        setWords(info.dictionary,info.words);
        put({release:Math.max(state().release,info.version),
          dictionary:Math.max(state().dictionary,info.dictionary)});
        if (online && info.online) lastCheck.current=Date.now();
        if (online) {
          const wordsOK = info.wordsOK ?? info.online, blikOK = info.blikOK ?? info.online;
          const wordsNote = wordsOK ? 'Ordbogen er opdateret' : 'Kunne ikke tjekke ordbogen';
          const boxNote = blikOK ? 'Blik er tjekket' : 'Kunne ikke tjekke Blik';
          put({wordsNote,boxNote});
          if (manual && state().tab === 'settings' && state().setting === 'updates')
            speak(state().paired ? wordsNote + '. ' + boxNote : wordsNote, true);
        }
      }
    } catch {
      put({wordsNote:'Kunne ikke tjekke ordbogen',boxNote:'Kunne ikke tjekke Blik'});
    }
    finally { checking.current=false; put({checking:false}); }
  }
  async function installBlik(id,version) {
    const b=state();
    if (b.installing || b.busy || b.listening || b.demo || b.waiting || b.status?.searching ||
        b.phone || !b.paired || !id || key.current?.id!==id || b.status?.id!==id ||
        !b.status.ota || !(version>b.status.version) || version!==b.release) return;
    put({busy:true, installing:true, phase:'Opdaterer …',updateNote:'',problem:''});
    speak('Lad strømmen være tilsluttet. Hold appen åben, mens Blik genstarter.',true);
    try {
      const current=await box();
      if (key.current?.id!==id || state().release!==version || current.id!==id || current.committed===false || !current.ota || current.searching || !(current.version<version))
        throw Error('changed');
      // A lost acknowledgement must never cause a second upload.
      let sent=false;
      try {
        const ack=JSON.parse(await api.installBlik(version));
        sent=ack.id===id && ack.installing===version;
      } catch {}
      put({phase:'Venter på Blik …'});
      const deadline=Date.now()+65000;
      let seen=false;
      while(Date.now()<deadline) {
        await delay(1200);
        let v;
        try {v=await box();} catch {continue;}
        if(v.id!==id) break;
        seen=true;
        if(v.version===version && v.ready && (v.committed===true || version===2)) {
          put({status:v,updateNote:'Blik er opdateret'});
          return;
        }
        if(v.rolledBack || (!sent && v.version<version && Date.now()>deadline-50000)) {
          put({status:v,updateNote:'Prøv igen'});
          return;
        }
      }
      put({status:null,updateNote:seen?'Tjek version igen':'Forbind til Blik igen'});
    } catch {put({updateNote:'Forbind til Blik igen'});}
    finally {
      put({installing:false,busy:false,phase:''});
      speak(state().updateNote,true);
    }
  }
  async function action(k, x) {
    const b = state();
    if (k === 'stopHelp') return stopHelp();
    if (k === 'help') {
      if (b.demo) halt();
      if (b.listening && x.length>100) {
        halt();
        return speak('Oplæsningen er sat på pause. '+x);
      }
      return speak(x);
    }
    if (k==='pause') return b.phone ? reset(true) : halt();
    if (b.installing || (b.busy && k !== 'logging')) return;
    if (b.marking && !['saveMark','cancelMark','logging'].includes(k)) return;
    if (k === 'project' || k === 'privacy' || k === 'sourceCode') {
      stopHelp();
      const path = {project:'', privacy:'/blob/main/PRIVATLIV.md', sourceCode:'/blob/main/KILDEKODE.md'}[k];
      return Linking.openURL(projectURL + path)
        .catch(()=>problem('web'));
    }
    if (k === 'showCaptions') {
      captionsChanged.current = true;
      put({showCaptions:!!x,caption:''});
      return Store.setItemAsync('lyt.captions',x?'on':'off',storage);
    }
    if (k === 'guidance') {
      if (b.guidance) stopHelp();
      put({guidance:!b.guidance});
      return Store.setItemAsync('lyt.guidance',b.guidance?'off':'on');
    }
    if (k==='checkUpdates') return checkUpdates(true);
    if (k==='installBlik') {
      const id=key.current?.id;
      return Alert.alert('Opdatér Blik til version ' + b.release + '?',
        'Appen sender den hentede pakke til din Blik. Blik genstarter. Lad strømmen være tilsluttet, og hold appen åben.', [
        {text:'Annuller',style:'cancel'},
        {text:'Opdatér',onPress:()=>installBlik(id,b.release)}
      ]);
    }
    if (k === 'logging') {
      if (b.logging) {
        entries.current = [];
        put({logging:false,logText:false,logStatus:''});
      } else {
        const start = logText => {
          put({logging:true,logText,logStatus:''});
          record('Log startet', state().phone ? phoneName : 'Blik');
        };
        Alert.alert('Hvad skal loggen gemme?', 'Målinger viser, hvor lang tid ting tager. Vælg kun undertekster, hvis du vil dele dem. Stop loggen for at slette den.', [
          {text:'Annuller',style:'cancel'},
          {text:'Kun målinger',onPress:()=>start(false)},
          {text:'Med undertekster',onPress:()=>start(true)},
        ]);
      }
      return;
    }
    if (k === 'clearLog' && b.logging) {
      entries.current = [];
      put({logStatus:'Ryddet'});
      return;
    }
    if (k === 'copyLog' && b.logging) {
      if (!entries.current.length) return put({logStatus:'Tom log'});
      try {
        const app = appConfig.expo;
        const version = app.version+' ('+(android ? app.android.versionCode : app.ios.buildNumber)+') · ordbog '+b.dictionary;
        await api.copyLog(['Lyt med · UTC · '+version, ...entries.current].join('\n'));
        if (state().logging) put({logStatus:'Kopieret'});
      } catch {
        if (state().logging) put({logStatus:'Kunne ikke kopiere'});
      }
      return;
    }
    if (k === 'mark' || k === 'saveMark') {
      const v = b.status;
      if (b.tab !== 'camera' || b.background || !v?.awake || v.searching ||
          (!b.phone && (!v.canMark || v.id !== key.current?.id))) return;
      const opening = k === 'mark';
      if (opening ? (b.marking || !b.picture || !v.ready) : !b.marking) return;
      stopHelp();
      const g = generation.current;
      put({busy:true});
      const resume = b.listening || b.resumeAfterFind || b.marking?.resume;
      if (b.listening) halt();
      try {
        if (opening) {
          // A Blik may already be zoomed onto the wrong object. Get a single
          // wide snapshot, without changing its saved view. iPhone stays live.
          const wide = b.phone ? null : await box('wide');
          if (g !== generation.current || state().background) return;
          if (!b.phone && (wide?.id !== v.id || !wide.image || !wide.ticket)) throw Error('view');
          put({marking:{resume, ticket:wide?.ticket, picture:wide && 'data:image/jpeg;base64,'+wide.image}});
        } else {
          const status = b.phone ? await api.markPhone(x) :
            await box('manual',{rect:x,ticket:b.marking.ticket});
          if (g !== generation.current || state().background) return;
          if (!status?.awake || (!b.phone && status.id !== v.id)) throw Error('view');
          put({status, marking:null, problem:'', picture:b.phone ? b.picture : '',
               waiting:!!resume, resumeAfterFind:false, acceptView:false});
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(()=>{});
        }
      } catch {
        if (g === generation.current && !state().background) {
          put({marking:null,resumeAfterFind:!!resume});
          problem('markFailed');
        }
      } finally {
        if (g === generation.current) put({busy:false});
      }
      return;
    }
    if (k === 'cancelMark') {
      const resume = b.marking?.resume && !b.problem;
      put({marking:null});
      if (resume) return begin();
      return;
    }
    if (k === 'useFrame') {
      stopHelp();
      if (b.phone || (x==='full' && b.status?.canFull)) return control('full');
      put({acceptView:true, problem:'',resumeAfterFind:false});
      if (b.resumeAfterFind) {
        put({tab:'listen'});
        return begin();
      }
      return;
    }
    if (k === 'error') {
      stopHelp();
      const next = b.recovery?.action;
      put({ problem: '' });
      if (next === 'settings') return Linking.openSettings();
      if (next === 'chooseVoice') return action('setting', 'voice');
      if (next === 'resume') {
        if (b.recovery?.demo) return begin(true);
        if (b.recovery?.helpOnly) return;
        put({tab:'listen'});
        return begin();
      }
      if (next && next!=='dismiss') return action(next);
      return;
    }
    if (k === 'setting') {
      stopHelp();
      if (b.demo) halt();
      previewing.current = false;
      if (x === 'voice') refreshVoices();
      put({tab:'settings', setting:x, waiting:false, resumeAfterFind:false});
      return;
    }
    if (k === 'tab') {
      stopHelp();
      if (b.demo) halt();
      previewing.current=false;
      if (x === 'box' && b.phone && b.status?.awake && !b.listening) reset(true);
      if (x !== 'camera') put({ waiting: false,resumeAfterFind:false });
      put({ tab: x, setting:null });
      if (x==='box' && !b.paired && !b.listening && b.tab!=='box')
        speak('Blik er et ekstra kamera til dit tv. Du kan også bruge telefonen alene.',true);
      if (x === 'camera' && b.phone && !b.status?.awake && !b.busy) await connect();
      return;
    }
    if (k === 'voice') {
      const sample = previewing.current;
      if (b.demo) halt();
      preferred.current = x;
      put({ voiceId: x, setting:'sound', metrics: {},problem:'' });
      if (sample) await begin(true);
      await Store.setItemAsync('lyt.voice', x);
      return;
    }
    if (k === 'speed') {
      const rate = Math.max(0.7, Math.min(1.8, Math.round((b.rate + x * 0.1) * 10) / 10));
      const sample = previewing.current && rate!==b.rate;
      if (sample && b.demo) halt();
      put({ rate });
      if (sample) await begin(true,(x>0?'Hurtigere. ':'Langsommere. ')+'Hej. Jeg er klar til at læse underteksterne for dig.');
      Haptics.selectionAsync().catch(() => {});
      await Store.setItemAsync('lyt.rate', String(rate));
      return;
    }
    if (k === 'source') {
      if (b.phone === x) return;
      if (!x && !key.current) return openScan();
      reset(x);
      rememberSource(x).catch(() => {});
      if (b.tab === 'camera' || (!x && key.current)) await connect();
      return;
    }
    if (k === 'cancelWait') {
      if (b.phone) reset(true);
      put({ tab: 'listen', waiting: false });
      return;
    }
    if (k === 'demo') return begin(true);
    if (k === 'main') {
      if (b.listening && b.phone) {
        reset(true);
        return;
      }
      if (b.demo) halt();
      return begin();
    }
    if (k === 'connectBox') {
      if (!key.current) return openScan();
      if (b.phone) reset(false);
      if (key.current) rememberSource(false).catch(() => {});
      return connect();
    }
    if (k === 'connect') return connect();
    if (k === 'rotate') {
      const v = b.status;
      if (b.phone || !b.paired || !v?.awake || v.id !== key.current?.id ||
          b.listening || b.demo || b.waiting || v.searching || typeof v.flipped !== 'boolean' ||
          typeof x !== 'boolean' || x === v.flipped) return;
      const g = generation.current;
      stopHelp();
      put({busy:true, picture:'', acceptView:false, problem:''});
      try {
        await control('rotate', {flipped:x});
      } finally {
        if (generation.current === g) put({busy:false});
      }
      return;
    }
    if (k === 'scan' && !b.busy) return openScan();
    if (k === 'forget')
      return Alert.alert('Glem Blik?', 'Scan igen næste gang.', [
        { text: 'Fortryd', style: 'cancel' },
        {
          text: 'Glem',
          style: 'destructive',
          onPress: async () => {
            if (state().busy) return;
            put({busy:true});
            const name = key.current?.ssid;
            try {
              await Store.deleteItemAsync('lyt.box');
            } catch {
              put({busy:false});
              return problem('forget');
            }
            if (!state().phone) reset(true);
            key.current = null;
            put({paired:false,busy:true,boxName:'',known:null,updateNote:'',problem:''});
            await Store.deleteItemAsync('lyt.version').catch(()=>{});
            await Store.deleteItemAsync('lyt.source').catch(()=>{});
            await api.clear().catch(()=>{});
            if (name) await api.remove(name).catch(()=>{});
            put({busy:false});
          },
        },
      ]);
    if (k === 'shutdown')
      return Alert.alert('Sluk helt?', 'Tænd igen med strømstikket.', [
        { text: 'Fortryd', style: 'cancel' },
        {
          text: 'Sluk',
          style: 'destructive',
          onPress: () => control('shutdown', { confirm: key.current?.id }),
        },
      ]);
    if (['focus', 'find', 'sleep'].includes(k)) return control(k, x);
  }
  const act = (k, x) => action(k, x).catch(() => { put({busy:false}); problem('retry'); });
  useEffect(() => {
    let alive = true;
    publish('reset');
    const remote = api.addListener?.('onReaderControl', ({command}) => {
      const b = state();
      if (alive && command === 'voicesReady') return refreshVoices();
      if (alive && (command==='headphonesLost' || command==='interrupted')) {
        if (b.listening || b.demo || b.waiting || b.helping || startingPhone.current) {
          if (b.phone && !b.demo) reset(true);
          else halt();
          problem(command);
          put({recovery:{...state().recovery,demo:b.demo,helpOnly:b.helping && !b.listening}});
        }
        return;
      }
      if (!alive || !island.current.open || b.scan || b.busy || b.installing || b.demo) return;
      if (command === 'pause' && b.listening) b.phone ? reset(true) : halt();
      if (command === 'slower' || command === 'faster')
        action('speed', command === 'faster' ? 1 : -1).catch(() => {});
    });
    const link = typeof Linking !== 'undefined' && Linking.addEventListener?.('url', ({url}) => {
      if (alive && url === 'lytmed://listen' && !state().installing && !state().marking && !state().busy)
        put({tab:'listen', setting:null});
    });
    Store.getItemAsync('lyt.captions').then(choice=>{
      if (alive && !captionsChanged.current && choice==='off') put({showCaptions:false,caption:''});
    }).catch(()=>{});
    Store.getItemAsync('lyt.guidance').then(choice=>{
      if (alive) put({guidance:choice!=='off'});
    }).catch(()=>{});
    checkUpdates();
    Store.getItemAsync('lyt.version').then(raw=>{
      if (raw && alive && !state().known) put({known:JSON.parse(raw)});
    }).catch(()=>{});
    refreshVoices();
    Store.getItemAsync('lyt.voice').then((id) => {
      if (!alive || preferred.current !== null) return;
      preferred.current = id;
      refreshVoices();
    }).catch(() => {});
    const initialGeneration = generation.current;
    Promise.all([Store.getItemAsync('lyt.box'), Store.getItemAsync('lyt.source')])
      .then(([raw, source]) => {
        if (!alive) return;
        if (raw && !key.current) {
          key.current = parsePair(raw);
          const restore = initialGeneration === generation.current && source !== 'phone' && !state().demo;
          put({ paired: true, boxName: key.current.ssid, ...(restore ? { phone: false } : {}) });
          if (restore) reconnect();
        }
      })
      .catch(() => { if (alive) problem('load'); });
    Store.getItemAsync('lyt.rate').then(r => {
      if (alive && +r >= 0.7 && +r <= 1.8) put({ rate: +r });
    }).catch(() => {});
    const back = android && BackHandler.addEventListener('hardwareBackPress', () => {
      const b=state();
      if (b.busy || b.installing) return true;
      if (b.marking) { act('cancelMark'); return true; }
      if (b.setting != null) {
        const parent=Number.isInteger(b.setting) ? 'privacy' :
          ({voice:'sound',measure:'sound',gpl:'licenses',notices:'licenses'}[b.setting] ?? null);
        act('setting',parent);
        return true;
      }
      if (b.tab !== 'listen') { act('tab','listen'); return true; }
      if (b.listening || b.demo || b.waiting) { act('pause'); return true; }
      return false;
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') {
        clearTimeout(captionTimer.current);
        put({ background: true, picture: '', marking:null, caption:'' });
        stopHelp();
        if (state().demo || (android && !state().phone && (state().listening || state().waiting))) halt();
        if (state().phone && ((startingPhone.current && !permissionDialog.current) || state().status?.awake)) {
          reset(true);
          problem('cameraPaused');
        }
      }
      if (s === 'active') {
        refreshVoices();
        checkUpdates();
        const wasAway = state().background;
        put({ background: false });
        if (wasAway) reconnect();
      }
    });
    return () => {
      alive = false;
      generation.current++;
      clearTimeout(pausing.current);
      clearTimeout(captionTimer.current);
      stopHelp();
      if (back) back.remove();
      sub.remove();
      remote?.remove();
      link?.remove();
      island.current.open = false;
      publish('end');
      stop();
      api.phone('sleep', true, 0).catch(() => {});
    };
  }, []);
  useEffect(() => {
    const v=a.status;
    if (a.phone || !a.paired || !v?.id || v.id!==key.current?.id || !v.ota || v.committed===false ||
        !Number.isSafeInteger(v.version) || v.version<1) return;
    const known={id:v.id,version:v.version};
    put({known});
    Store.setItemAsync('lyt.version',JSON.stringify(known),storage).catch(()=>{});
  },[a.phone,a.paired,a.status?.id,a.status?.version,a.status?.ota,a.status?.committed]);
  useEffect(() => {
    if (!a.status?.awake || a.busy || a.background || a.scan || (a.marking && !a.phone)) return;
    const showPreview = a.tab === 'camera' || (a.tab === 'settings' && a.setting === 'focus');
    let canceled = false;
    async function poll() {
      let failures = 0;
      const g = generation.current;
      while (!canceled) {
        try {
          const previous = state().status;
          const status = a.phone ? await api.phone('status', true, 0) : await box();
          if (canceled || g!==generation.current || state().shutdownAccepted || state().busy) return;
          // A selection or camera command may have completed during this request.
          if (previous !== state().status) continue;
          if (!status.awake && (state().listening || state().waiting)) halt();
          if (!status.searching && status.problem === 'lost' && !state().acceptView &&
              state().recovery?.code !== 'lost' && (state().waiting || state().status?.searching)) {
            lostView(status,!!state().waiting);
          } else put({ status });
          if (state().waiting && !status.searching && status.ready) {
            put({ waiting: false, tab: 'listen' });
            await begin();
          }
          if (showPreview && status.ready) {
            const base = await api.preview(a.phone);
            if (!canceled && g===generation.current && !state().busy && status === state().status && base)
              put({ picture: 'data:image/jpeg;base64,' + base });
          }
          failures = 0;
        } catch (e) {
          if (!canceled && ++failures > 2) {
            if (g!==generation.current) return;
            reset(a.phone);
            problem(e.message,a.phone?'':blikMessage(e));
            return;
          }
        }
        await delay(showPreview ? 190 : 1450);
      }
    }
    poll();
    return () => {
      canceled = true;
    };
  }, [a.status?.awake, a.phone, a.tab, a.setting, a.busy, a.background, a.scan, a.marking]);
  useEffect(() => {
    if (a.installing || a.scan || a.tab === 'camera' || a.listening ||
        (a.tab === 'settings' && a.setting === 'focus' && a.status?.awake)) {
      activateKeepAwakeAsync('lyt').catch(() => {});
      return () => {
        deactivateKeepAwake('lyt');
      };
    }
  }, [a.tab, a.setting, a.status?.awake, a.listening, a.scan, a.installing]);
  return (
    <>
      <Screen state={{...a,available:available(a)}} act={act} insets={insets} />
      <Modal visible={!!a.scan} onRequestClose={cancelScan} animationType="slide">
        {a.scan && (
          <View
            style={{
              flex: 1,
              backgroundColor: '#221435',
              justifyContent: 'center',
              padding: 24,
              gap: 20,
            }}
          >
            <Text style={{ color: 'white', fontSize: 26, fontWeight: '700', textAlign: 'center' }}>
              Scan koden på Blik
            </Text>
            <View style={{ aspectRatio: 1, borderRadius: 26, overflow: 'hidden' }}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={(e) =>
                  scanned(e).catch(() => { cancelScan(); problem('scan'); })
                }
              />
            </View>
            <Pressable accessibilityRole="button" onPress={cancelScan}>
              <Text style={{ fontSize: 19, textAlign: 'center', padding: 18, color: 'white' }}>
                Fortryd
              </Text>
            </Pressable>
          </View>
        )}
      </Modal>
    </>
  );
}
registerRootComponent(() => (
  <SafeAreaProvider>
    <App />
  </SafeAreaProvider>
));
