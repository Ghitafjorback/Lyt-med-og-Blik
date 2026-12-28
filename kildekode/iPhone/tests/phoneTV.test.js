const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

// Run the actual camera state on macOS, with a separate preferences domain.
test('iPhone husker kun godkendte rammer, indtil brugeren selv vælger auto', {
  skip: process.platform !== 'darwin' && 'Kræver Swift på Mac',
}, () => {
  const code = fs.readFileSync('modules/lyt/ios/PhoneTV.swift','utf8') + `
let suite = UUID().uuidString
let storage = UserDefaults(suiteName: suite)!
defer { storage.removePersistentDomain(forName: suite) }
var tv = PhoneTV(defaults: storage)
tv.wake(at: 1)
precondition(tv.searching && !tv.isManual)
tv.expire(at: 12)
precondition(tv.lost)
precondition(tv.mark([0.125, 0.25, 0.5, 0.625]))
let selected = CGRect(x: 0.125, y: 0.125, width: 0.5, height: 0.625)
let other = CGRect(x: 0.5, y: 0.25, width: 0.25, height: 0.5)
for i in 0...2 {
  tv.expire(at: 100)
  tv.observe(other)
  tv.observe(other)
  precondition(tv.isManual && tv.locked == selected && !tv.searching && !tv.lost)
  precondition(!tv.mark([0.9,0,0.5,1]))
  tv.stop()
  if i > 0 { tv = PhoneTV(defaults: UserDefaults(suiteName: suite)!) }
  tv.wake(at: 101)
}
precondition(tv.locked == selected)
precondition(tv.mark([0,0,1,1]))
tv.stop()
tv.wake(at: 110)
precondition(tv.isManual && tv.locked == CGRect(x:0,y:0,width:1,height:1))
tv.find(at: 111)
precondition(tv.searching && !tv.isManual && tv.locked == nil)
tv.observe(other)
tv.observe(other)
precondition(!tv.searching && tv.locked == other)
tv = PhoneTV(defaults: storage)
tv.wake(at: 120)
precondition(tv.searching && tv.locked == nil)
`;
  const run = spawnSync('xcrun',['swift','-'], {input:code, encoding:'utf8'});
  assert.equal(run.status, 0, run.stderr || run.error?.message);
});
