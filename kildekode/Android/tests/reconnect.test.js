const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { parsePair } = require('../pair');
const qr = ['lyt1', '12345678abcd', '1'.repeat(24), '2'.repeat(64), '3'.repeat(64)].join(':');
const tick = () => new Promise(resolve => setImmediate(resolve));

// Run the screen controller with in-memory Keychain, app lifecycle and Blik.
async function launch(saved, awake = true, overrides = {}) {
  let onState, attempts = 0, copied = '';
  const effects = [];
  const mirror = {};
  const deps = {
    Platform:{OS:'ios'}, BackHandler:{addEventListener(){return {remove(){}}}},
    remedy:require('../guide').remedy,
    Camera:{async getCameraPermissionsAsync(){return {granted:true};},async requestCameraPermissionsAsync(){return {granted:true};}},
    parsePair, delay: tick, stop() {}, listen() {},
    useState: initial => [Object.assign(mirror,initial),v=>Object.assign(mirror,v)],
    useRef: current => ({ current }),
    useSafeAreaInsets: () => ({}),
    useEffect: effect => effects.push(effect),
    AppState: { addEventListener(_, cb) { onState = cb; return { remove() {} }; } },
    appConfig: {expo:{version:'1.0.0',ios:{buildNumber:'12'}}},
    Store: {
      async getItemAsync(k) { return saved[k]; },
      async setItemAsync(k, v) { saved[k] = v; },
      async deleteItemAsync(k) { delete saved[k]; },
    },
    Haptics: { NotificationFeedbackType: {}, async notificationAsync() {}, async selectionAsync() {} },
    Alert: { alert: (_, __, buttons) => buttons[1].onPress() },
    api: { async copyLog(s) { copied = s; }, appleVoices: () => [], async phone() {}, async clear() {}, async remove() {} },
    danishVoices: () => [], availableVoice: () => 'piper',
    async pair(keys) { attempts++; return { id: keys.id, awake }; },
    blikMessage: () => 'unexpected error',
  };
  Object.assign(deps.api,overrides.api);
  Object.assign(deps,overrides.deps);
  const src = fs.readFileSync('index.js', 'utf8').replace(/\r\n/g, '\n');
  const controller = src.slice(src.indexOf('const android ='), src.indexOf('  return (\n    <>'));
  const app = Function(...Object.keys(deps), controller +
    'return {state, action, scanned, cancelScan, available, installBlik, put, record}; } return App();')(...Object.values(deps));
  effects[0]();
  await tick();
  return { ...app, effects, onState, copied: () => copied, attempts: () => attempts, async resume() {
    onState('background'); onState('active'); await tick();
  } };
}

test('én scanning, genåbning og retur fra baggrund', async () => {
  const saved = {};
  const first = await launch(saved);
  assert.equal(first.attempts(), 0);
  await first.action('source', false);
  await first.scanned({ data: qr });
  assert.equal(saved['lyt.box'], qr);
  const next = await launch(saved);
  assert.equal(next.state().phone, false);
  assert.equal(next.state().status.awake, true);
  assert.equal(next.attempts(), 1);
  await next.resume();
  assert.equal(next.attempts(), 2);
  await next.action('main');
  assert.equal(next.state().listening, true);
  await next.resume();
  assert.equal(next.attempts(), 2);
});
test('tidligere parring huskes, og iPhone-valg respekteres', async () => {
  const saved = { 'lyt.box': qr };
  const app = await launch(saved);
  assert.equal(app.attempts(), 1);
  await app.action('source', true);
  const next = await launch(saved);
  await next.resume();
  assert.equal(next.state().paired, true);
  assert.equal(next.state().phone, true);
  assert.equal(next.attempts(), 0);
});
test('indstillinger afbryder ikke filmen eller skifter kamera', async () => {
  const saved = {'lyt.box':qr};
  const app = await launch(saved);
  await app.action('main');
  await app.action('tab', 'settings');
  await app.action('setting', 'sound');
  await app.action('speed', 1);
  await app.action('guidance');
  assert.equal(saved['lyt.rate'],'1.4');
  assert.equal(saved['lyt.guidance'],'off');
  assert.equal(app.state().listening,true);
  assert.equal(app.state().phone,false);
  await app.action('tab','listen');
  assert.equal(app.state().setting,null);
  await app.action('main');
  assert.equal(app.state().listening,false);
  assert.equal(app.attempts(),1);
});
test('stemmefejl åbner stemmevalg under Indstillinger og går tilbage til Oplæsning',async()=>{
  const saved = {};
  const app = await launch(saved);
  app.put({problem:'Stemmen kunne ikke starte',recovery:{action:'chooseVoice'}});
  await app.action('error');
  assert.equal(app.state().tab,'settings');
  assert.equal(app.state().setting,'voice');
  await app.action('voice','piper');
  assert.equal(saved['lyt.voice'],'piper');
  assert.equal(app.state().setting,'sound');
  await app.action('tab','settings');
  assert.equal(app.state().setting,null);
});
test('kun indstillinger for fokus henter forhåndsvisning blandt indstillingerne',async()=>{
  let previews=0;
  const app=await launch({'lyt.box':qr},true,{
    api:{async preview(){previews++;return 'jpeg';}},
    deps:{async box(){return {awake:true,ready:true};},delay:()=>new Promise(()=>{})}
  });
  for(const name of ['updates','focus','device']){
    await app.action('setting',name);
    const cleanup=app.effects[2]();
    await tick();
    cleanup();
    assert.equal(previews,name==='updates'?0:1);
  }
});
test('Vend billedet sender én bestemt retning og afventer Bliks svar', async () => {
  const v = { id:parsePair(qr).id, awake:true, ready:true, flipped:false };
  const calls = [];
  let finish;
  const app = await launch({'lyt.box':qr},true,{deps:{
    pair:async()=>v,
    box:(route,params)=>{
      calls.push([route,params]);
      return new Promise(resolve=>{finish=resolve;});
    },
  }});
  await app.action('setting','focus');
  app.put({picture:'old',acceptView:true});
  const pending = app.action('rotate',true);
  assert.equal(app.state().busy,true);
  assert.equal(app.state().picture,'');
  await app.action('rotate',true);
  assert.deepEqual(calls,[['rotate',{flipped:true}]]);
  finish({...v,flipped:true,ready:false,searching:true});
  await pending;
  assert.equal(app.state().busy,false);
  assert.equal(app.state().status.flipped,true);
  assert.equal(app.state().acceptView,false);
  assert.equal(app.state().setting,'focus');
  await app.action('rotate',false);
  assert.equal(calls.length,1);
});
test('ingen vending på ældre Blik, iPhone, under oplæsning eller ved forkert boks',async()=>{
  const v = {id:parsePair(qr).id, awake:true, flipped:false};
  let sent=0;
  const app=await launch({'lyt.box':qr},true,{deps:{box:async()=>{sent++;return v;}}});
  for(const change of [{status:{awake:true,id:v.id}},{status:{...v,awake:false}},
      {status:{...v,id:'other'}},{status:{...v,flipped:true}},{listening:true},{phone:true}]) {
    app.put({status:v,phone:false,listening:false,...change});
    await app.action('rotate',true);
  }
  app.put({status:v,phone:false});
  await app.action('rotate',90);
  assert.equal(sent,0);
});
test('automatisk forbindelse lader et sovende kamera være i dvale', async () => {
  const app = await launch({ 'lyt.box': qr }, false);
  assert.equal(app.state().status.awake, false);
  await app.resume();
  assert.equal(app.attempts(), 1);
});
test('glemt Blik forbindes ikke igen', async () => {
  const saved = { 'lyt.box': qr, 'lyt.source': 'box' };
  const app = await launch(saved);
  await app.action('forget');
  assert.equal((await launch(saved)).attempts(), 0);
});

test('log kræver tilvalg, kan kopieres og ryddes, og gemmes ikke med parringen', async () => {
  const saved = {};
  const app = await launch(saved);
  assert.equal(app.state().logging,false);
  await app.action('logging');
  await app.action('copyLog');
  assert.match(app.copied(), /Log startet/);
  assert.ok(app.copied().startsWith('Lyt med · UTC · 1.0.0 (12) · ordbog 0'));
  await app.action('clearLog');
  await app.action('copyLog');
  assert.equal(app.state().logStatus,'Tom log');
  await app.action('logging');
  assert.equal(app.state().logging,false);
  assert.equal((await launch(saved)).state().logging,false);
  assert.doesNotMatch(JSON.stringify(saved),/Log startet/);
});

test('hent på internet, vis kun for den rigtige Blik og installér offline', async () => {
  const id=parsePair(qr).id;
  const previous={id,version:2,ota:true,awake:true};
  let sent=0, reads=0;
  const versions=[];
  const app=await launch({'lyt.box':qr},true,{
    api:{
      checkUpdates: async online=>JSON.stringify({online,version:online?3:2,dictionary:online?2:1,words:{}}),
      installBlik: async version=>{sent++;assert.equal(version,3);throw Error('ack lost');}
    },
    deps:{setWords:v=>versions.push(v),pair:async()=>previous,
      box:async()=>{
        if(++reads===1)return previous;
        if(reads===2)throw Error('restart');
        return {...previous,version:3,ready:true,committed:reads>3};
      }}
  });
  const a=app.state();
  assert.deepEqual(versions,[1,2]);
  assert.equal(app.available(a),true);
  assert.equal(app.available({...a,status:null,known:{id:'different',version:2}}),false);
  assert.equal(app.available({...a,status:null,known:{id,version:2}}),true);
  app.put({listening:true});
  await app.installBlik(id,3);
  assert.equal(sent,0);
  app.put({listening:false});
  await app.installBlik(id,3);
  assert.equal(sent,1);
  assert.equal(reads,4);
  assert.equal(app.state().updateNote,'Blik er opdateret');
  assert.equal(app.available(app.state()),false);
});
test('den hentede Blik-pakke bliver på telefonen indtil brugeren bekræfter den viste version', async () => {
  const id = parsePair(qr).id;
  const v = { id, version:2, ota:true, awake:true };
  const sent=[], checks=[];
  let prompt;
  const app = await launch({'lyt.box':qr},true,{
    api:{
      async checkUpdates(online) {
        checks.push(online);
        return JSON.stringify({online,version:4,dictionary:2,words:{}});
      },
      async installBlik(version) {sent.push(version);return JSON.stringify({id,installing:version});},
    },
    deps:{
      setWords(){}, pair:async()=>v,
      box:async()=> sent.length ? {...v,version:sent[0],ready:true,committed:true} : v,
      Alert:{alert(title,body,buttons){prompt={title,buttons};}},
    },
  });
  assert.deepEqual(checks,[false,true]);
  assert.equal(app.state().dictionary,2);
  assert.equal(app.available(app.state()),true);
  await app.resume();
  assert.deepEqual(checks,[false,true]);
  await app.action('checkUpdates');
  assert.deepEqual(checks,[false,true,false,true]);
  await app.action('installBlik');
  assert.match(prompt.title,/version 4/);
  assert.equal(prompt.buttons[0].style,'cancel');
  assert.deepEqual(sent,[]);
  app.put({release:5});
  await prompt.buttons[1].onPress();
  assert.deepEqual(sent,[]);
  await app.action('installBlik');
  await prompt.buttons[1].onPress();
  assert.deepEqual(sent,[5]);
  assert.equal(app.state().updateNote,'Blik er opdateret');
});

test('uden internet virker den gemte ordbog og Blik-pakke efter genstart', async () => {
  const id=parsePair(qr).id;
  const v={id,version:3,ota:true,awake:true};
  let words, installed=false;
  const app=await launch({'lyt.box':qr},true,{
    api:{
      async checkUpdates(online) {
        if(online) throw Error('offline');
        return JSON.stringify({online,version:4,dictionary:3,words:{hej:'haj'}});
      },
      async installBlik(version){installed=true;return JSON.stringify({id,installing:version});}
    },
    deps:{setWords:(_,dict)=>{words=dict;},pair:async()=>v,
      box:async()=>installed?{...v,version:4,ready:true,committed:true}:v}
  });
  assert.deepEqual(words,{hej:'haj'});
  assert.equal(app.state().checking,false);
  assert.equal(installed,false);
  await app.action('installBlik');
  assert.equal(installed,true);
  assert.equal(app.state().updateNote,'Blik er opdateret');
});

test('GitHub-knappen deler ingen replik eller parring', async () => {
  let url;
  const app=await launch({'lyt.box':qr},true,{deps:{
    Linking:{async openURL(value){url=value;}},
  }});
  app.put({metrics:{said:'Hemmelig tekst'}});
  await app.action('project');
  assert.equal(url,'https://github.com/Ghitafjorback/Lyt-med-og-Blik');
  await app.action('privacy');
  assert.equal(url,'https://github.com/Ghitafjorback/Lyt-med-og-Blik/blob/main/PRIVATLIV.md');
  await app.action('sourceCode');
  assert.equal(url,'https://github.com/Ghitafjorback/Lyt-med-og-Blik/blob/main/KILDEKODE.md');
});

test('afvist eller afbrudt scanning skifter ikke kilde', async () => {
  const app=await launch({},true,{deps:{
    Camera:{async getCameraPermissionsAsync(){return {granted:true};},async requestCameraPermissionsAsync(){return {granted:false};}}
  }});
  await app.action('source',false);
  assert.equal(app.state().phone,true);
  assert.equal(app.state().recovery.action,'settings');
  const other=await launch({});
  await other.action('source',false);
  assert.equal(other.state().scan,true);
  other.cancelScan();
  await other.scanned({data:qr});
  assert.equal(other.state().phone,true);
  assert.equal(other.state().paired,false);
});

test('fejl under sletning bevarer parringen og viser en ny handling', async () => {
  const app=await launch({},true,{deps:{Store:{
    async getItemAsync(k){return k==='lyt.box'?qr:null;},
    async deleteItemAsync(){throw Error('locked');}
  }}});
  await app.action('forget');
  assert.equal(app.state().paired,true);
  assert.equal(app.state().recovery.action,'forget');
});

test('Start vækker Blik direkte, tabte hovedtelefoner kræver et nyt valg',async()=>{
  let remote, wakes=0;
  const app=await launch({'lyt.box':qr},false,{
    api:{addListener(_,cb){remote=cb;}},
    deps:{async box(route){assert.equal(route,'wake');wakes++;return {id:parsePair(qr).id,awake:true};}}
  });
  await app.action('main');
  assert.equal(wakes,1);
  assert.equal(app.state().listening,true);
  remote({command:'headphonesLost'});
  assert.equal(app.state().listening,false);
  assert.equal(app.state().recovery.code,'headphonesLost');
  await app.action('error');
  assert.equal(app.state().listening,true);
});

test('sen kamerastart efter baggrund starter ikke oplæsning',async()=>{
  let wake, slept=false;
  const app=await launch({},true,{api:{async phone(k){
    if(k==='wake')return new Promise(resolve=>{wake=resolve;});
    if(k==='sleep')slept=true;
  }}});
  const run=app.action('main');
  await tick();
  app.onState('background');
  wake({awake:true});
  await run;
  assert.equal(app.state().status,null);
  assert.equal(app.state().listening,false);
  assert.equal(slept,true);
});

test('ingen automatisk oplæsning ved tabt tv, fuldt billede kræver et valg',async()=>{
  let lost=true;
  const app=await launch({},true,{api:{async phone(k){
    if(k==='full')lost=false;
    return {awake:true,ready:true,problem:lost?'lost':''};
  },async preview(){return '';}}});
  app.put({status:{awake:true,searching:true},tab:'camera',waiting:true});
  const cancel=app.effects[2]();
  await tick();
  assert.equal(app.state().recovery.code,'lost');
  assert.equal(app.state().listening,false);
  await app.action('useFrame');
  await tick(); await tick();
  cancel();
  assert.equal(app.state().listening,true);
});

test('målinger alene udelader begge tekstfelter',async()=>{
  const app=await launch({});
  await app.action('logging');
  app.record('Test','Hemmelig tekst',{tilTale:'Hemmelig lyd',hentMs:81});
  await app.action('copyLog');
  assert.doesNotMatch(app.copied(),/Hemmelig|tilTale|"text"/);
  assert.match(app.copied(),/hentMs/);
});

test('resultat af ordbog og Blik vises hver for sig',async()=>{
  const app=await launch({},true,{api:{async checkUpdates(){
    return JSON.stringify({wordsOK:true,blikOK:false,version:4,dictionary:2,words:{}});
  }},deps:{setWords(){}}});
  assert.match(app.state().wordsNote,/opdateret/);
  assert.match(app.state().boxNote,/ikke tjekke/);
});

test('en mislykket prøveversion efterlader en brugbar boks med en opdatering', async () => {
  const id=parsePair(qr).id;
  const v={id,version:2,ota:true,awake:true};
  const app=await launch({'lyt.box':qr},true,{
    api:{installBlik:async()=>JSON.stringify({id,installing:3})},
    deps:{pair:async()=>v,box:async()=>({...v,rolledBack:true})}
  });
  app.put({release:3});
  await app.installBlik(id,3);
  assert.equal(app.available(app.state()),true);
  assert.equal(app.state().updateNote,'Prøv igen');
  assert.equal(app.state().busy,false);
});

test('Live Activity styrer Blik og sender aldrig teksten til låseskærmen', async () => {
  let remote, url, update;
  const calls = [];
  const app = await launch({'lyt.box':qr, 'lyt.source':'box'}, true, {
    api: {
      liveStatus(...args) { calls.push(args); },
      addListener(_, fn) { remote = command => fn({command}); },
    },
    deps: {
      listen(options) { update = options.update; },
      Haptics:{async selectionAsync() {}},
      Linking:{addEventListener(_, fn) { url = fn; }},
    },
  });
  await app.action('main');
  update({said:'Hemmelig', speakingUntil:Date.now()+2000});
  app.put({tab:'camera'});
  url({url:'lytmed://listen'});
  assert.equal(app.state().tab,'listen');
  remote('pause');
  remote('pause');
  assert.equal(app.state().listening,false);
  remote('faster');
  remote('resume');
  assert.equal(app.state().listening,false);
  await app.action('main');
  assert.equal(app.state().listening,true);
  await tick();
  assert.deepEqual(calls, [
    ['reset',true,13,false],
    ['ready',false,13,true],
    ['speaking',false,13,false],
    ['end',false,13,false],
    ['ready',false,13,true],
  ]);
  app.put({phone:true, listening:false});
  remote('resume');
  await tick();
  assert.equal(calls.at(-1)[0],'end');
  assert.equal(app.state().listening,false);
});

test('iPhone-kamera kan ikke genstartes fra låseskærmen', async () => {
  let remote;
  const modes = [];
  const app = await launch({}, true, {api:{
    liveStatus(mode) { modes.push(mode); },
    addListener(_, fn) { remote = fn; },
  }});
  app.put({status:{awake:true},listening:true});
  await app.resume();
  remote({command:'resume'});
  assert.equal(app.state().listening,false);
  assert.equal(modes.at(-1),'end');
});

test('Sluk helt viser kort en kvittering og bevarer parringen', async () => {
  let finish;
  const saved = {'lyt.box':qr, 'lyt.source':'box'};
  const app = await launch(saved,true,{deps:{
    delay: ms => ms === 12000 ? new Promise(resolve => {finish = resolve;}) : tick(),
    box: async (route, body) => {
      assert.equal(route,'shutdown');
      assert.equal(body.confirm,parsePair(qr).id);
      return {off:true};
    },
  }});
  await app.action('shutdown');
  assert.equal(app.state().shutdownAccepted,true);
  assert.equal(app.state().problem,'');
  assert.equal(app.state().status,null);
  await app.resume();
  assert.equal(app.attempts(),1);
  finish();
  await tick();
  assert.equal(app.state().shutdownAccepted,false);
  assert.equal(saved['lyt.box'],qr);
});

test('Android bruger telefon uden at spørge om Wi-Fi og stopper kameraet i baggrunden',async()=>{
  const routes=[];
  let wifi=0;
  const app=await launch({},true,{
    deps:{ Platform:{OS:'android',Version:35},PermissionsAndroid:{async requestMultiple(){wifi++;return {}}}},
    api:{voicesReady:()=>true,async phone(route){routes.push(route);return {awake:true,ready:true,searching:false}}}
  });
  await app.action('main');
  assert.ok(routes.includes('wake'));
  assert.equal(wifi,0);
  app.onState('background');
  assert.ok(routes.includes('sleep'));
  assert.equal(app.state().listening,false);
  assert.equal(app.state().background,true);
});
test('Android anmoder om enheder i nærheden ved parring og respekterer afslag',async()=>{
  const p='android.permission.NEARBY_WIFI_DEVICES';
  const permissions=[];
  const saved={};
  const app=await launch(saved,true,{
    deps:{ Platform:{OS:'android',Version:35},PermissionsAndroid:{async requestMultiple(keys){
      permissions.push(...keys);return {[p]:'denied'};
    }}},
    api:{voicesReady:()=>true}
  });
  await app.action('source',false);
  await app.scanned({data:qr});
  assert.deepEqual(permissions,[p]);
  assert.equal(app.attempts(),0);
  assert.equal(saved['lyt.box'],undefined);
  assert.equal(app.state().busy,false);
});

test('Androids eget kameraspørgsmål må gerne pause appen under første start',async()=>{
  const routes=[];
  let requests=0;
  let granted=false;
  const app=await launch({},true,{
    deps:{ Platform:{OS:'android',Version:35},Camera:{
      async getCameraPermissionsAsync(){return {granted};},
      async requestCameraPermissionsAsync(){
        requests++;app.onState('background');
        granted=true;
        setImmediate(()=>app.onState('active'));
        return {granted};
      }
    }},
    api:{voicesReady:()=>true,async phone(route){routes.push(route);return {awake:true,ready:true,searching:false}}}
  });
  await app.action('main');
  assert.equal(app.state().listening,true);
  assert.deepEqual(routes,['wake']);
  await app.action('pause');
  await app.action('main');
  assert.equal(app.state().listening,true);
  assert.equal(requests,1);
});

test('Blik bruger et vidvinkelbillede og sender kun markeringen ved godkendelse',async()=>{
  const status={id:parsePair(qr).id,awake:true,ready:true,canMark:true};
  const calls=[];
  const app=await launch({'lyt.box':qr},true,{deps:{
    pair:async()=>status,box:async (route,p)=>{
      calls.push([route,p]);
      return route==='wide' ? {id:status.id,image:'jpeg',ticket:'123'} : {...status,ready:false};
    }
  }});
  await app.action('main');
  app.put({tab:'camera',picture:'jpeg'});
  await app.action('mark');
  assert.equal(app.state().listening,false);
  assert.match(app.state().marking.picture,/base64,jpeg/);
  await app.action('cancelMark');
  assert.equal(app.state().listening,true);
  await app.action('mark');
  const rect=[.1,.2,.3,.4];
  await app.action('saveMark',rect);
  assert.deepEqual(calls,[['wide',undefined],['wide',undefined],['manual',{rect,ticket:'123'}]]);
  assert.equal(app.state().waiting,true);
  assert.equal(app.state().marking,null);
});
test('iPhone kan overtage efter forgæves søgning og afviser en ugyldig markering',async()=>{
  const status={awake:true,ready:true};
  const app=await launch({},true,{api:{async markPhone(rect){
    if (!rect) throw Error();
    return {...status,rect};
  }}});
  app.put({tab:'camera',status:{...status,problem:'lost'},picture:'jpeg',guidance:false});
  await app.action('main');
  await app.action('mark');
  await app.action('saveMark',null);
  assert.equal(app.state().recovery.code,'markFailed');
  await app.action('error');
  const rect=[.2,.3,.4,.5];
  await app.action('saveMark',rect);
  assert.deepEqual(app.state().status.rect,rect);
  assert.equal(app.state().problem,'');
  assert.equal(app.state().waiting,true);
});
test('Lyt viser undertekster som standard og husker et aktivt fravalg',async()=>{
  const saved={};
  const first=await launch(saved);
  assert.equal(first.state().showCaptions,true);
  await first.action('showCaptions',false);
  assert.equal(saved['lyt.captions'],'off');
  const next=await launch(saved);
  assert.equal(next.state().showCaptions,false);
  await next.action('showCaptions',true);
  assert.equal(saved['lyt.captions'],'on');
  assert.equal((await launch(saved)).state().showCaptions,true);
});

test('Tekst følger afspilning, skjules i baggrunden og slettes ved pause',async()=>{
  let update;
  const saved={'lyt.box':qr};
  const app=await launch(saved,true,{deps:{listen:opts=>{update=opts.update}}});
  assert.equal(app.state().showCaptions,true);
  assert.equal(saved['lyt.captions'],undefined);
  await app.action('main');
  update({said:'En prøve',speakingUntil:Date.now()+1000});
  assert.equal(app.state().caption,'En prøve');
  app.onState('background');
  assert.equal(app.state().caption,'');
  update({said:'Skjult',speakingUntil:Date.now()+1000});
  assert.equal(app.state().caption,'');
  app.onState('active');
  update({said:'Ny tekst',speakingUntil:Date.now()+1000});
  assert.equal(app.state().caption,'Ny tekst');
  await app.action('pause');
  assert.equal(app.state().caption,'');
});

test('Brug udsnit → Lyt → Start bruger det valgte kamera uden at bede om Find TV',async()=>{
  for (const phone of [true,false]) {
    const rect=[.2,.3,.4,.5], calls=[];
    const status={awake:true,ready:true,canMark:true,id:parsePair(qr).id};
    const app=await launch(phone ? {} : {'lyt.box':qr},true,{
      api:{
        async markPhone(r){calls.push('mark');return {...status,manualTV:true,rect:r};},
        async phone(route){calls.push(route);return status;},
      },
      deps:{
        pair:async()=>status,
        async box(route,p){
          calls.push(route);
          if(route==='wide')return {...status,image:'jpeg',ticket:'123'};
          return {...status,rect:p?.rect};
        },
        listen(args){calls.push(args.phone?'listenPhone':'listenBlik');},
      }
    });
    app.put({tab:'camera',picture:'jpeg',status});
    await app.action('mark');
    await app.action('saveMark',rect);
    await app.action('tab','listen');
    await app.action('main');
    assert.equal(app.state().listening,true);
    assert.deepEqual(app.state().status.rect,rect);
    assert.deepEqual(calls,phone?['mark','listenPhone']:['wide','manual','listenBlik']);
    await app.action('tab','camera');
    await app.action('find');
    assert.equal(calls.at(-1),'find');
  }
});

test('et forsinket svar fra før markeringen kan ikke genstarte søgning på Lyt',async()=>{
  const ready={awake:true,ready:true};
  let finish;
  const app=await launch({},true,{api:{
    async phone(){return new Promise(resolve=>{finish=resolve;});},
    async markPhone(rect){return {...ready,manualTV:true,rect};},
  }});
  app.put({tab:'camera',picture:'jpeg',status:ready});
  const cancel=app.effects[2]();
  await app.action('mark');
  const rect=[.2,.3,.4,.5];
  await app.action('saveMark',rect);
  finish({...ready,searching:true});
  await tick();
  cancel();
  await app.action('tab','listen');
  await app.action('main');
  assert.equal(app.state().listening,true);
  assert.deepEqual(app.state().status.rect,rect);
});

test('hjælp ved ventetid skelner mellem nyt billede og søgning',()=>{
  const {guidance,updateStep}=require('../guide');
  const a={tab:'camera',waiting:true,available:true,status:{awake:true,canMark:true}};
  assert.match(guidance(a),/venter på billedet/);
  assert.match(updateStep(a),/Venter på billedet/);
  a.status.searching=true;
  assert.match(guidance(a),/leder efter tv/);
  assert.match(updateStep(a),/finder dit tv/);
  assert.match(guidance({tab:'camera',phone:true,status:{awake:true,manualTV:true}}),/bruger din ramme/);
});
