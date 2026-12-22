const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const read = file => fs.readFileSync(file, 'utf8');

test('appens offline GPL matcher den fulde licens fra eSpeak NG', () => {
  const { gpl, other } = require('../modules/lyt/ios/Lyt.bundle/licenses.json');
  assert.equal(gpl, read('LICENSE'));
  assert.equal(crypto.createHash('sha256').update(gpl).digest('hex'),
    '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903');
  assert.ok(other.every(({name, body}) => name && body.length > 500));
  assert.match(read('ci/sign.sh'), /cmp .*licenses\.json "\$app\/Lyt\.bundle\/licenses\.json"/);
});

test('iPhone-koden følger med appen, og Blik hentes separat', () => {
  const { expo } = require('../app.json');
  assert.equal(expo.version, require('../package.json').version);
  assert.deepEqual(expo.updates, {enabled:false});
  assert.equal(require('../package-lock.json').packages['node_modules/expo-updates'], undefined);
  assert.equal(require('../eas.json').build.testflight.channel, undefined);
  assert.equal(fs.existsSync('modules/lyt/ios/Lyt.bundle/blik.json'),false);
  assert.doesNotMatch(read('../.github/workflows/ios.yml'), /finetuning|eas update/i);
});

test('indbygget Piper-ordbog er signeret med samme nøgle som Blik', () => {
  const key = read('../Pi/lyt-iphone/release.pub').trim();
  assert.ok(read('modules/lyt/ios/Updates.swift').includes('"'+key+'"'));
  const verifier = crypto.createPublicKey({format:'jwk',key:{
    kty:'OKP',crv:'Ed25519',x:Buffer.from(key,'base64').toString('base64url'),
  }});
  const packet = JSON.parse(read('modules/lyt/ios/Lyt.bundle/words.json'));
  const bytes = Buffer.from(packet.payload,'base64');
  assert.ok(crypto.verify(null,bytes,verifier,Buffer.from(packet.signature,'base64')));
  const data = JSON.parse(bytes);
  assert.deepEqual(Object.keys(data).sort(),['format','kind','version','words']);
  assert.equal(data.kind,'words');
  assert.equal(data.format,1);
  assert.ok(Number.isInteger(data.version) && data.version > 0);
  assert.ok(Object.keys(data.words).length <= 5000);
  for (const [word, sound] of Object.entries(data.words)) {
    assert.match(word,/^[a-zæøåéü]{1,48}$/);
    assert.match(sound,/^(?=.*[a-zæøåéü])[a-zæøåéü -]{1,72}$/);
  }
});

test('efter upload aflæses kun den rigtige iOS-version og det aktuelle build', async () => {
  const script = read('ci/check-app.mjs').replace(/^import .*$/gm,'');
  const run = Object.getPrototypeOf(async () => {}).constructor(
    'process','fetch','readFileSync','sign','sleep','console',script);
  const env = {BUNDLE_ID:'dk.fjorback.lytmed',GITHUB_RUN_NUMBER:'12',
    ASC_KEY_ID:'fixture',ASC_ISSUER_ID:'fixture',ASC_KEY_BASE64:'fixture'};
  const app = {id:'123',attributes:{bundleId:env.BUNDLE_ID}};
  const attrs = {version:'12',processingState:'VALID'};
  const rel = (type,id) => ({data:{type,id}});
  const build = id => ({attributes:attrs,relationships:{
    preReleaseVersion:rel('preReleaseVersions',id),buildBetaDetail:rel('buildBetaDetails','3')
  }});
  const included = [
    {type:'preReleaseVersions',id:'1',attributes:{version:'0.1.0',platform:'IOS'}},
    {type:'preReleaseVersions',id:'2',attributes:{version:'1.0.0',platform:'IOS'}},
    {type:'buildBetaDetails',id:'3',attributes:{internalBuildState:'IN_BETA_TESTING'}},
  ];
  let polls=0;
  const messages=[];
  await run({env,argv:['node','check-app.mjs','--build']},async (url,opts)=>{
    assert.equal(url.origin,'https://api.appstoreconnect.apple.com');
    assert.equal(opts.method,undefined);
    if(url.pathname==='/v1/apps')return {ok:true,json:()=>({data:[app]})};
    assert.equal(url.pathname,'/v1/builds');
    assert.equal(url.searchParams.get('filter[app]'),'123');
    assert.equal(url.searchParams.get('filter[version]'),'12');
    assert.ok(++polls<=2);
    return {ok:true,json:()=>({data:polls===1?[build('1')]:[build('1'),build('2')],included})};
  },()=>JSON.stringify({expo:{version:'1.0.0'}}),()=>Buffer.from('fixture'),async()=>{},
  {log:(...line)=>messages.push(line)});
  assert.equal(polls,2);
  assert.deepEqual(messages.at(-1),['TestFlight','1.0.0','12','VALID','IN_BETA_TESTING']);
});
