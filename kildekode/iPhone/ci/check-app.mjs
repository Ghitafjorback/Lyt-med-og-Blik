import { sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_BASE64, BUNDLE_ID } = process.env;
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_BASE64 || !BUNDLE_ID)
  throw Error('Udfyld ASC_KEY_ID, ASC_ISSUER_ID og ASC_KEY_BASE64 for teamets API-nøgle.');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
async function get(resource, params) {
  const now = Math.floor(Date.now() / 1000);
  const data = [
    encode({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' }),
    encode({ iss: ASC_ISSUER_ID, iat: now, exp: now + 300, aud: 'appstoreconnect-v1' }),
  ].join('.');
  const signature = sign('sha256', Buffer.from(data), {
    key: Buffer.from(ASC_KEY_BASE64, 'base64'), dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  const url = new URL('https://api.appstoreconnect.apple.com/v1/' + resource);
  url.search = new URLSearchParams(params);
  const res = await fetch(url, {
    headers: { Authorization: 'Bearer ' + data + '.' + signature },
    signal: AbortSignal.timeout(30000), redirect: 'error',
  });
  if (!res.ok) throw Error('App Store Connect returnerede HTTP ' + res.status + '. Kontrollér API-adgang.');
  return res.json();
}
const { data: apps } = await get('apps', { 'filter[bundleId]': BUNDLE_ID });
if (apps?.length !== 1 || apps[0].attributes.bundleId !== BUNDLE_ID)
  throw Error('Ingen entydig app-post med adgang for ' + BUNDLE_ID + '. Upload er blokeret.');
console.log('App-post bekræftet for ' + BUNDLE_ID + ' (Apple ID ' + apps[0].id + ').');

// Read-only. Never submit to review or add testers from the build job.
if (process.argv[2] === '--build') {
  const number = process.env.GITHUB_RUN_NUMBER;
  const version = JSON.parse(readFileSync('app.json','utf8')).expo.version;
  if (!/^\d+$/.test(number)) throw Error('Mangler buildnummer');
  const until = Date.now() + 12 * 60 * 1000;
  for (;;) {
    const { data, included = [] } = await get('builds', {
      'filter[app]': apps[0].id, 'filter[version]': number, include: 'preReleaseVersion,buildBetaDetail',
    });
    const related = (build, name) => {
      const rel = build.relationships?.[name]?.data;
      return rel && included.find(item => item.type === rel.type && item.id === rel.id)?.attributes;
    };
    const build = data.find(b => b.attributes.version === number &&
      related(b,'preReleaseVersion')?.version === version && related(b,'preReleaseVersion')?.platform === 'IOS');
    const state = build?.attributes.processingState;
    const beta = build && related(build,'buildBetaDetail')?.internalBuildState;
    console.log('TestFlight',version,number,state || 'Afventer registrering',beta || '');
    if (['INVALID','FAILED'].includes(state)) throw Error('Apple kunne ikke behandle dette build');
    if (state === 'VALID' && beta && beta !== 'PROCESSING') {
      if (!['IN_BETA_TESTING','READY_FOR_BETA_TESTING'].includes(beta))
        console.warn('::warning::Kontrollér intern TestFlight-status i App Store Connect. Apple viser ' + beta);
      break;
    }
    if (process.argv.includes('--once') || Date.now() >= until) {
      console.warn('::warning::Upload gennemført. Kontrollér den endelige status i TestFlight.');
      break;
    }
    await sleep(30000);
  }
}
