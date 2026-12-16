import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pending, record} from '../scripts/version.mjs';

const initial = {version:'1.1.0', history:'# Sonexo\n\n## Pendientes de numerar\n\n## 1.1.0 · 2026-12-16\n\nPrimer registro.\n'};
const add = (state, action, text='') => record(state.version, state.history, action, text, '2026-12-17');
const count = state => pending(state.history, state.version);

test('Diez cambios menores generan una versión y los importantes siguen pendientes', () => {
  let state = add(initial, 'importante', 'Reproductor');
  for (let i=1; i<=21; i++) {
    state = add(state, 'menor', 'Corrección ' + i);
    assert.equal(state.version, '1.1.' + Math.floor(i/10));
    assert.equal(count(state).minors, i%10);
    assert.equal(count(state).important, 1);
  }
  assert.equal(state.history.match(/Corrección \d+/g).length, 21);
});

test('El cierre de un grupo es explícito, conserva el progreso menor y un cambio radical inicia otra serie', () => {
  let state = add(initial, 'menor', 'Alinear el control de zoom');
  for (let i=1; i<=10; i++) state = add(state, 'importante', 'Función ' + i);
  assert.equal(state.version, '1.1.0');
  assert.equal(count(state).important, 10);
  state = add(state, 'grupo');
  assert.equal(state.version, '1.2.0');
  assert.equal(count(state).minors, 1);
  assert.equal(count(state).important, 0);
  for (let i=1; i<=9; i++) state = add(state, 'menor', 'Ajuste ' + i);
  assert.equal(state.version, '1.2.1');
  state = add(state, 'radical', 'Rediseño integral');
  assert.equal(state.version, '2.0.0');
  assert.equal(count(state).entries.length, 0);
  assert.ok(state.history.endsWith('Primer registro.\n'));
});

test('Un cambio vacío o duplicado, un grupo incompleto y versiones incoherentes se rechazan', () => {
  const state = add(initial, 'importante', 'Mi Órbita');
  assert.throws(() => add(initial, 'menor', '  '), /Describe/);
  assert.throws(() => add(state, 'menor', 'Mi   Órbita'), /ya está/);
  assert.throws(() => add(state, 'grupo'), /varias/);
  assert.throws(() => add(state, 'otro'), /Usa/);
  assert.throws(() => pending(state.history, '1.1.7'), /versión/);
});

test('El comando actualiza ambos archivos npm y deja intactos el historial previo y las dependencias', t => {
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
  for (let i=1; i<=9; i++) state = add(state, 'menor', 'Caso ' + i);
  writeFileSync(join(dir, 'CHANGELOG.md'), state.history);
  assert.match(run(), /9\/10/);
  assert.match(run('menor','Caso 10'), /1\.1\.1 · 0\/10/);
  assert.equal(read('package.json').version,'1.1.1');
  lock.version = lock.packages[''].version = '1.1.1';
  assert.deepEqual(read('package-lock.json'),lock);
  assert.ok(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8').endsWith('Primer registro.\n'));
});
