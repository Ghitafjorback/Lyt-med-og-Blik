function parsePair(raw) {
  const m = /^lyt1:([a-f0-9]{12}):([a-f0-9]{24}):([a-f0-9]{64}):([a-f0-9]{64})$/.exec(raw.trim());
  if (!m) throw Error('Forkert kode');
  const [, id, password, token, pin] = m;
  return { id, password, token, pin, ssid: 'LytMed-' + id.slice(-4).toUpperCase() };
}
module.exports = { parsePair };
