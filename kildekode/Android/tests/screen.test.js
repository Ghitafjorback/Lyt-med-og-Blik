const test = require('node:test');
const assert = require('node:assert/strict');
const { transformFileSync } = require('@babel/core');
const React = require('react');

// Render the app's own components, leaving native views as inspectable elements.
const { code } = transformFileSync('Screen.js', {
  configFile: false,
  babelrc: false,
  plugins: ['@babel/plugin-transform-react-jsx', '@babel/plugin-transform-modules-commonjs'],
});
const imports = {
  react: { ...React, useState: (value) => [value, () => {}], useEffect: () => {}, useRef: () => ({}) },
  'react-native': { StyleSheet: { create: (x) => x, hairlineWidth: 1 } },
  './privacy.json': require('../privacy.json'),
  './modules/lyt/ios/Lyt.bundle/licenses.json': require('../modules/lyt/ios/Lyt.bundle/licenses.json'),
  './tvRect': require('../tvRect'),
  './guide': require('../guide'),
};
const screen = {};
Function(
  'require',
  'exports',
  code,
)(
  (name) =>
    new Proxy(imports[name] || {}, {
      get: (target, key) => (key === '__esModule' ? false : (target[key] ?? String(key))),
    }),
  screen,
);

function render(changes) {
  const elements = [],
    actions = [];
  function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!React.isValidElement(node)) return;
    if (typeof node.type === 'function') return walk(node.type(node.props));
    elements.push(node.props);
    walk(node.props.children);
  }
  walk(
    screen.Screen({
      state: {
        tab: 'listen',
        phone: true,
        rate: 1.3,
        showCaptions: true,
        voices: [{ id: 'piper', name: 'Dansk Piper' }],
        metrics: {},
        ...changes,
      },
      act: (...args) => actions.push(args),
      insets: { bottom: 0 },
    }),
  );
  return {
    actions,
    text: elements.map((e) => e.children).filter((value) => typeof value === 'string'),
    labels: elements.map((e) => e.accessibilityLabel).filter(Boolean),
    dots: elements.filter((e) => e.testID === 'update-badge').length,
    toggle(label) {
      return elements.find((e) => e.accessibilityLabel === label && e.onValueChange);
    },
    tap(label) {
      const button = elements.find((e) => e.accessibilityLabel === label);
      assert.ok(button && !button.disabled, label);
      button.onPress();
      return actions.at(-1);
    },
  };
}

test('Lyt viser kun hjælp, den store knap og menuen', () => {
  for (const listening of [false, true]) {
    const page = render({ listening });
    const label = listening ? 'Pause' : 'Start';
    assert.deepEqual(page.labels, ['Hør hjælp til Lyt med', label, 'Lyt', 'Kamera', 'Blik', 'Indstillinger']);
    assert.deepEqual(page.tap(label), ['main']);
  }
});
test('opdateringsmærker følger Indstillinger og Opdateringer, aldrig Blik', () => {
  for (const available of [true, false]) {
    const suffix = available ? ', opdatering klar' : '';
    const box = render({ tab: 'box', paired: true, phone: false, status: { awake: true }, available });
    assert.equal(box.dots, available ? 1 : 0);
    assert.deepEqual(box.tap('Gå til Lyt'), ['tab', 'listen']);
    assert.deepEqual(box.tap('Blik'), ['tab', 'box']);
    assert.deepEqual(box.tap('Indstillinger' + suffix), ['tab', 'settings']);
    const menu = render({ tab: 'settings', available });
    assert.equal(menu.dots, available ? 2 : 0);
    assert.deepEqual(menu.tap('Opdateringer' + suffix), ['setting', 'updates']);
    assert.deepEqual(menu.tap('Projekt på GitHub'), ['project']);
    assert.deepEqual(menu.tap('Privatliv'), ['setting', 'privacy']);
  }
});
test('GPL og øvrige licenser kan læses lokalt og har en vej tilbage', () => {
  const settings = setting => render({ tab: 'settings', setting });
  assert.deepEqual(settings(null).tap('Licenser'), ['setting', 'licenses']);
  const page = settings('licenses');
  assert.ok(page.text.some(t => t.includes('eSpeak NG')));
  assert.deepEqual(page.tap('Kildekode på GitHub'), ['sourceCode']);
  assert.deepEqual(page.tap('Tilbage'), ['setting', null]);
  assert.deepEqual(page.tap('Læs GPL-licensen'), ['setting', 'gpl']);
  const gpl = settings('gpl');
  assert.match(gpl.text.join(' '), /GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007/);
  assert.match(gpl.text.join(' '), /END OF TERMS AND CONDITIONS/);
  assert.deepEqual(gpl.tap('Tilbage'), ['setting', 'licenses']);
  assert.deepEqual(page.tap('Andre licenser'), ['setting', 'notices']);
  const notices = settings('notices');
  assert.ok(notices.text.includes('piper-phonemize'));
  assert.deepEqual(notices.tap('Tilbage'), ['setting', 'licenses']);
});
test('første scanning, vækning og kameravalg er tilgængelige uden indstillinger', () => {
  assert.deepEqual(render({ tab: 'box' }).tap('Scan kode'), ['scan']);
  assert.deepEqual(
    render({ tab: 'box', paired: true, phone: false, status: { awake: false } }).tap('Væk Blik'),
    ['connectBox'],
  );
  assert.deepEqual(render({ tab: 'camera' }).tap('Brug Blik som kamera'), ['source', false]);
});
test('Vend billedet findes kun under Kamera i indstillinger for en kompatibel Blik', () => {
  const status = { awake: true, flipped: false, canFocus: true, auto: true };
  const base = { tab: 'settings', setting: 'focus', phone: false, paired: true, status };
  for (const change of [
    { phone: true }, { tab: 'camera' }, { tab: 'box' }, { tab: 'listen' },
    { status: { awake: true, version: 5 } }, { status: { ...status, awake: false } },
  ]) assert.equal(render({ ...base, ...change }).toggle('Vend billedet'), undefined);
  assert.equal(render(base).toggle('Vend billedet').value, false);
  const enabled = render({ ...base, status: { ...status, flipped: true, canFocus: false } });
  assert.equal(enabled.toggle('Vend billedet').value, true);
  enabled.toggle('Vend billedet').onValueChange(false);
  assert.deepEqual(enabled.actions, [['rotate', false]]);
  assert.equal(render({ ...base, listening: true }).toggle('Vend billedet').disabled, true);
  assert.equal(render({ ...base, status: { ...status, searching: true } }).toggle('Vend billedet').disabled, true);
});
test('versionsskift skjuler installation, men bevarer kvitteringen', () => {
  const base = { tab: 'settings', setting: 'updates', phone: false, paired: true, release: 5 };
  const before = render({ ...base, available: true, status: { awake: true, ota: true, version: 4 } });
  assert.deepEqual(before.tap('Opdatér Blik'), ['installBlik']);
  const after = render({
    ...base,
    available: false,
    status: { awake: true, ota: true, version: 5 },
    updateNote: 'Blik er opdateret',
  });
  assert.equal(after.dots, 0);
  assert.ok(after.text.includes('Blik er opdateret'));
  assert.ok(!after.labels.includes('Opdatér Blik'));
  assert.deepEqual(after.tap('Tilbage'), ['setting', null]);
});

test('Manuelt valg ved siden af Find TV og ved mislykket søgning kræver en kompatibel kilde', () => {
  const view={tab:'camera',phone:false,picture:'jpeg',status:{awake:true,ready:true}};
  assert.ok(!render(view).labels.includes('Markér selv'));
  for (const mode of [{phone:true},{status:{...view.status,canMark:true}}]) {
    assert.deepEqual(render({...view,...mode}).tap('Find TV automatisk'),['find']);
    assert.deepEqual(render({...view,...mode}).tap('Markér selv'),['mark']);
    assert.deepEqual(render({...view,...mode,problem:'TV?',recovery:{code:'lost'}}).tap('Markér selv'),['mark']);
  }
  assert.deepEqual(render({...view,marking:{picture:'wide'}}).tap('Fortryd'),['cancelMark']);
});
test('Målinger før start og frivillig visning kun under oplæsning i forgrunden', () => {
  const page=render({tab:'settings',setting:'sound'});
  assert.equal(page.toggle('Vis undertekster').value,true);
  assert.equal(render({tab:'settings',setting:'sound',showCaptions:false}).toggle('Vis undertekster').value,false);
  assert.deepEqual(page.tap('Målinger'),['setting','measure']);
  const state={listening:true,showCaptions:true,caption:'Det er en prøve.'};
  assert.ok(render(state).text.includes(state.caption));
  for (const change of [{listening:false},{background:true},{showCaptions:false}])
    assert.ok(!render({...state,...change}).text.includes(state.caption));
});
