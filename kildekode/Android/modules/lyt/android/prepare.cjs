// Retrieve the pinned upstream Android release. Refuse mismatched files.
const { createHash } = require('node:crypto');
const { mkdirSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const name = 'sherpa-onnx-static-link-onnxruntime-1.12.35.aar';
const dir = join(__dirname, 'vendor');
const file = join(dir, name);
const digest = 'ec150167f21618c116bcc8af6eaab35e16b63d68f78e264ab6b2a74676858f30';
(async () => {
  const local = existsSync(file);
  const bytes = local ? readFileSync(file) : Buffer.from(await (await fetch(
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.35/'+name
  )).arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Sherpa AAR checksum mismatch');
  if (!local) { mkdirSync(dir, {recursive:true}); writeFileSync(file,bytes); }
})();
