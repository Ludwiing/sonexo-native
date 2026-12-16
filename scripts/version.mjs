// CHANGELOG.md tracks releases and pending changes.
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const header = '## Pending changes';
const minor = '- **Minor** ';
const important = '- **Important** ';
const isMinor = line => line.startsWith(minor);

export function pending(history, version) {
  const [intro, rest, extra] = history.replaceAll('\r\n', '\n').split(header + '\n');
  const start = rest?.search(/^## /m);
  if (extra !== undefined || !(start >= 0) || !rest.slice(start).startsWith('## ' + version + ' · ')) {
    throw Error('Check the pending changes heading and latest version in CHANGELOG.md.');
  }
  const entries = rest.slice(0, start).split('\n').map(line => line.trim()).filter(Boolean);
  if (entries.some(line => !isMinor(line) && !line.startsWith(important))) {
    throw Error('Use one line per change with the Minor or Important prefix.');
  }
  const minors = entries.filter(isMinor).length;
  if (minors >= 10) throw Error('Ten changes are still pending. Review the changelog.');
  return {intro, entries, releases:rest.slice(start), minors, important:entries.length - minors};
}

export function record(version, history, action, description, date) {
  const {intro, entries, releases} = pending(history, version);
  const [major, middle, patch] = version.split('.').map(Number);
  const text = description.trim().replace(/\s+/g, ' ');
  const label = {menor:minor, importante:important, radical:'- **Radical** '};
  if (Object.hasOwn(label, action)) {
    if (!text) throw Error('Describe the change in English.');
    if (entries.some(line => line.split('** ')[1] === text)) throw Error('This change is already pending.');
    entries.push(label[action] + text);
  } else if (action !== 'grupo' || text) {
    throw Error('Use menor, importante or radical with an English description, or grupo without arguments.');
  }
  let closed = [];
  if (action === 'radical') {
    version = [major + 1, 0, 0].join('.');
    closed = entries;
  } else if (action === 'grupo') {
    // The team decides when to close a group of important changes.
    closed = entries.filter(line => !isMinor(line));
    if (closed.length < 2) throw Error('A group needs at least two important changes.');
    version = [major, middle + 1, 0].join('.');
  } else if (entries.filter(isMinor).length === 10) {
    version = [major, middle, patch + 1].join('.');
    closed = entries.filter(isMinor);
  }
  const remaining = entries.filter(line => !closed.includes(line));
  const sections = [intro + header];
  if (remaining.length) sections.push(remaining.join('\n'));
  if (closed.length) sections.push('## ' + version + ' · ' + date, closed.join('\n'));
  sections.push(releases);
  return {version, history:sections.join('\n\n')};
}

function run([action = 'estado', ...words]) {
  const file = name => new URL('../' + name, import.meta.url);
  const read = name => readFileSync(file(name), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  if (lock.version !== pkg.version || lock.packages[''].version !== pkg.version) {
    throw Error('The package.json and package-lock.json versions differ.');
  }
  const history = read('CHANGELOG.md');
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Santo_Domingo'}).format(new Date());
  const next = action === 'estado' ? {version:pkg.version, history} :
    record(pkg.version, history, action, words.join(' '), today);
  const summary = pending(next.history, next.version);
  if (next.version !== pkg.version) {
    pkg.version = lock.version = lock.packages[''].version = next.version;
    writeFileSync(file('package.json'), JSON.stringify(pkg, null, 2) + '\n');
    writeFileSync(file('package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
  }
  if (history !== next.history) writeFileSync(file('CHANGELOG.md'), next.history);
  console.log('Sonexo ' + next.version + ' · ' + summary.minors + '/10 minor changes · ' + summary.important + ' important changes pending');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
