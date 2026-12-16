import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pending, record} from '../scripts/version.mjs';

const initial = {version:'1.1.0', history:'# Sonexo\n\n## Pending changes\n\n## 1.1.0 · 2026-12-16\n\nFirst release.\n'};
const add = (state, action, text='') => record(state.version, state.history, action, text, '2026-12-17');
const count = state => pending(state.history, state.version);

test('Ten minor changes create a release and leave important changes pending', () => {
  let state = add(initial, 'importante', 'Player');
  for (let i=1; i<=21; i++) {
    state = add(state, 'menor', 'Fix ' + i);
    assert.equal(state.version, '1.1.' + Math.floor(i/10));
    assert.equal(count(state).minors, i%10);
    assert.equal(count(state).important, 1);
  }
  assert.equal(state.history.match(/Fix \d+/g).length, 21);
});

test('Closing a group preserves minor progress and a radical change starts a new series', () => {
  let state = add(initial, 'menor', 'Align the zoom control');
  for (let i=1; i<=10; i++) state = add(state, 'importante', 'Feature ' + i);
  assert.equal(state.version, '1.1.0');
  assert.equal(count(state).important, 10);
  state = add(state, 'grupo');
  assert.equal(state.version, '1.2.0');
  assert.equal(count(state).minors, 1);
  assert.equal(count(state).important, 0);
  for (let i=1; i<=9; i++) state = add(state, 'menor', 'Adjustment ' + i);
  assert.equal(state.version, '1.2.1');
  state = add(state, 'radical', 'Full redesign');
  assert.equal(state.version, '2.0.0');
  assert.equal(count(state).entries.length, 0);
  assert.ok(state.history.endsWith('First release.\n'));
});

test('Reject empty or duplicate entries, incomplete groups and inconsistent versions', () => {
  const state = add(initial, 'importante', 'My Orbit');
  assert.throws(() => add(initial, 'menor', '  '), /Describe/);
  assert.throws(() => add(state, 'menor', 'My   Orbit'), /already pending/);
  assert.throws(() => add(state, 'grupo'), /at least two/);
  assert.throws(() => add(state, 'otro'), /Use/);
  assert.throws(() => pending(state.history, '1.1.7'), /version/);
});

test('The CLI updates both npm files and preserves earlier releases and dependencies', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sonexo-version-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  mkdirSync(join(dir, 'scripts'));
  const script = join(dir, 'scripts/version.mjs');
  copyFileSync(new URL('../scripts/version.mjs', import.meta.url), script);
  const run = (...args) => execFileSync(process.execPath, [script, ...args], {cwd:dir, encoding:'utf8'});
  const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const lock = {version:'1.1.0',packages:{'':{version:'1.1.0'},other:{version:'3.4.5'}}};
  writeFileSync(join(dir, 'package.json'), JSON.stringify({version:'1.1.0'}));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock));
  let state = initial;
  for (let i=1; i<=9; i++) state = add(state, 'menor', 'Case ' + i);
  writeFileSync(join(dir, 'CHANGELOG.md'), state.history);
  assert.match(run(), /9\/10/);
  assert.match(run('menor','Case 10'), /1\.1\.1 · 0\/10/);
  assert.equal(read('package.json').version,'1.1.1');
  lock.version = lock.packages[''].version = '1.1.1';
  assert.deepEqual(read('package-lock.json'),lock);
  assert.ok(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8').endsWith('First release.\n'));
});
