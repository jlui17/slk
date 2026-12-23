// What a <name>.mutant file says and the change it makes. The mutants
// run reads it (mutants.mjs), and so do a world and its doctor for a
// mutant of the claude host. This file starts nothing and loads nothing
// of a run's.
import fs from 'node:fs';
import path from 'node:path';

// The files outside slk's Go source a mutant may name, all of them: the
// claude host and the script that asks it, which a world with a claude
// host copies into its slk container (world.mjs). They run there and
// nowhere else. Another file under tools/ runs on the owner's Mac, and
// no mutant may name one.
export const HOST_FILES = ['tools/claude-host/host.py', 'tools/claude-host.sh'];

// parseMutant reads a <name>.mutant file's text.
export function parseMutant(text) {
  const findAt = text.indexOf('\n--- find\n');
  const replaceAt = text.indexOf('\n--- replace\n');
  if (findAt === -1 || replaceAt < findAt) throw new Error('it needs a "--- find" line and, after it, a "--- replace" line');
  const m = { breaks: '', kills: {}, file: '', find: text.slice(findAt + 10, replaceAt), replace: text.slice(replaceAt + 13) };
  for (const line of text.slice(0, findAt).split('\n')) {
    if (!line.trim()) continue;
    const [, key, value] = line.match(/^(breaks|kills|file):\s*(.*)$/) || [];
    if (!key) throw new Error(`"${line}" is not breaks:, kills: or file:`);
    if (key !== 'kills') m[key] = value.trim();
    else {
      const [id, ...words] = value.split('|');
      m.kills[id.trim()] = words.join('|').trim();
    }
  }
  const go = /^(cmd|internal)\/[\w./-]+$/.test(m.file) && !m.file.includes('..') && !m.file.endsWith('_test.go');
  if (!go && !HOST_FILES.includes(m.file)) throw new Error(`file: names a file of slk's source under cmd/ or internal/, or the claude host's ${HOST_FILES.join(' or ')}, not "${m.file}"`);
  return m;
}

const trimmed = (text) => {
  const lines = text.split('\n').map((l) => l.trim());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines;
};

// change answers source with the one place that reads as find replaced.
export function change(source, find, replace) {
  const lines = source.split('\n');
  const want = trimmed(find);
  if (!want.length) throw new Error('there is nothing to find');
  if (want.join('\n') === trimmed(replace).join('\n')) throw new Error('find and replace are the same');
  const at = [];
  for (let i = 0; i + want.length <= lines.length; i++) if (want.every((l, j) => lines[i + j].trim() === l)) at.push(i);
  if (at.length !== 1) throw new Error(`the lines to find are in the file ${at.length} times, not once`);
  lines.splice(at[0], want.length, ...replace.replace(/^\n+|\n+$/g, '').split('\n'));
  return lines.join('\n');
}

// SLK_BEHAVIOR_HOST_BREAK names a mutant of the claude host by its
// file's path in the repo. hostBreak answers what that mutant makes of
// the checkout's file, { file, text }, and throws unless the mutant names
// one of HOST_FILES: the checkout's file is read and never written.
const HOST_BREAK = /^behavior\/(?:[a-z-]+\/)+[a-z0-9-]+\.mutant$/;
export function hostBreak(repo, mutant) {
  if (!HOST_BREAK.test(mutant)) throw new Error(`SLK_BEHAVIOR_HOST_BREAK names a mutant of the claude host by its path, behavior/mutants/<area>/<name>.mutant, not ${mutant}`);
  const m = parseMutant(fs.readFileSync(path.join(repo, mutant), 'utf8'));
  if (!HOST_FILES.includes(m.file)) throw new Error(`SLK_BEHAVIOR_HOST_BREAK names a mutant of ${HOST_FILES.join(' or ')}: ${mutant} changes ${m.file}, which is built into slk`);
  return { file: m.file, text: change(fs.readFileSync(path.join(repo, m.file), 'utf8'), m.find, m.replace) };
}
