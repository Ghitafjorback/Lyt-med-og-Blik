const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');

// Exercise the signing plan without credentials, network or filesystem writes.
async function simulate(existing, match = true) {
  const script = fs.readFileSync('ci/live-profile.mjs','utf8');
  const run = Object.getPrototypeOf(async () => {}).constructor(
    'process','fetch','writeFileSync','createHash',
    'const data="", signature="", BUNDLE_ID=process.env.BUNDLE_ID;\n' +
    script.slice(script.indexOf('const { LIVE_PROFILE_NAME')));
  const name = 'Test profile', posts = [];
  const cert = Buffer.from('mock certificate');
  const env = {LIVE_PROFILE_NAME:name, BUNDLE_ID:'dk.fjorback.lytmed',
    LIVE_CERT:createHash('sha1').update(cert).digest('hex').toUpperCase()};
  const profile = {attributes:{name,profileState:'ACTIVE',profileContent:'dGVzdA=='}};
  let written;
  await run({env,argv:[]},async (url, opts) => {
    const path = new URL(url).pathname.split('/').pop();
    if (opts.body) posts.push(JSON.parse(opts.body).data);
    const data = opts.body ? (path === 'bundleIds' ? {id:'bundle'} : profile) :
      {profiles:existing ? [profile] : [],bundleIds:[],certificates:match ?
        [{id:'dist',attributes:{certificateContent:cert.toString('base64')}}] : []}[path];
    return {ok:true,json:async()=>({data})};
  },(_,bytes)=>{written=bytes.toString();},createHash);
  assert.equal(written,'test');
  return posts;
}
test('Live-profil genbruges og oprettes kun med matchende certifikat', async () => {
  assert.deepEqual(await simulate(true),[]);
  const posts = await simulate(false);
  assert.deepEqual(posts.map(p=>p.type),['bundleIds','profiles']);
  assert.equal(posts[0].attributes.identifier,'dk.fjorback.lytmed.live');
  assert.equal(posts[1].relationships.certificates.data[0].id,'dist');
  assert.equal(posts[1].relationships.bundleId.data.id,'bundle');
  await assert.rejects(simulate(false,false),/certifikat/);
});
