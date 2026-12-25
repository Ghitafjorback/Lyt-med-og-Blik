import { writeFileSync } from 'node:fs';
import { sign, createHash } from 'node:crypto';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_BASE64, BUNDLE_ID } = process.env;
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_BASE64 || !BUNDLE_ID)
  throw Error('Udfyld ASC_KEY_ID, ASC_ISSUER_ID og ASC_KEY_BASE64 for teamets API-nøgle.');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const data = [
  encode({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' }),
  encode({ iss: ASC_ISSUER_ID, iat: now, exp: now + 300, aud: 'appstoreconnect-v1' }),
].join('.');
const signature = sign('sha256', Buffer.from(data), {
  key: Buffer.from(ASC_KEY_BASE64, 'base64'), dsaEncoding: 'ieee-p1363',
}).toString('base64url');
const { LIVE_PROFILE_NAME: name, LIVE_CERT: fingerprint } = process.env;
if (BUNDLE_ID !== 'dk.fjorback.lytmed' || !name || !/^[A-F0-9]{40}$/.test(fingerprint))
  throw Error('Ugyldig signeringskonfiguration');
const identifier = BUNDLE_ID + '.live';
async function apple(path, payload) {
  const res = await fetch('https://api.appstoreconnect.apple.com/v1/' + path, {
    method: payload ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + data + '.' + signature, 'Content-Type': 'application/json' },
    body: payload && JSON.stringify({data:payload}),
    signal: AbortSignal.timeout(30000), redirect: 'error',
  });
  if (!res.ok) throw Error('Apple ' + path.split('?')[0] + ' HTTP ' + res.status +
    '. Kontrollér adgang til Certificates, Identifiers & Profiles.');
  return (await res.json()).data;
}
const profiles = await apple('profiles?filter[name]=' + encodeURIComponent(name));
let profile = profiles.find(p => p.attributes.name === name && p.attributes.profileState === 'ACTIVE');
if (!profile) {
  if (profiles.some(p => p.attributes.name === name)) throw Error('Forny den udløbne Live-profil.');
  const certs = await apple('certificates?filter[certificateType]=DISTRIBUTION,IOS_DISTRIBUTION&limit=200');
  const cert = certs.find(c => c.attributes.certificateContent &&
    createHash('sha1').update(Buffer.from(c.attributes.certificateContent,'base64')).digest('hex').toUpperCase() === fingerprint);
  if (!cert) throw Error('Distributionscertifikat mangler hos Apple.');
  const bundles = await apple('bundleIds?filter[identifier]=' + identifier);
  const bundle = bundles.find(b => b.attributes.identifier === identifier) ||
    await apple('bundleIds', {type:'bundleIds', attributes:{name:'Lyt med Live', identifier, platform:'IOS'}});
  profile = await apple('profiles', {type:'profiles', attributes:{name, profileType:'IOS_APP_STORE'},
    relationships:{bundleId:{data:{type:'bundleIds',id:bundle.id}},
      certificates:{data:[{type:'certificates',id:cert.id}]}}});
}
if (!profile.attributes.profileContent) profile = await apple('profiles/' + profile.id);
writeFileSync(process.argv[2], Buffer.from(profile.attributes.profileContent, 'base64'), {mode:0o600});
