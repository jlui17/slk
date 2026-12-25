// themes-and-looks: the theme files slk offers the page, read over HTTP
// (GET /themes) from the folder slk reads them from, with slk gui serving.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { folderHolds, served, skippedHere, theme, themesDir, themesOf } from './byhand.mjs';

const NAME = 'Its file name must be lowercase letters, digits and dashes, at most 48, then .json.';
const COLOURS = 'Its "colors" field must hold names of letters and digits, each with a value of 1 to 64 characters.';

behavior('themes-and-looks/broken-file-skipped-others-load', 'with one good theme file among files that each break one rule of the format, GET /themes offers the good files, and names each broken file in its skipped list, in name order, with the one sentence for the rule it breaks, in plain text, and where the file is', async (t) => {
  const BROKEN = {
    'Bad_Name.json': [theme(), NAME],
    [`${'n'.repeat(49)}.json`]: [theme(), NAME],
    'light.json': [theme(), 'Its file name is one slk and T3 Code keep for their own themes.'],
    'b-not-json.json': ['{"name": ', 'Its JSON does not parse.'],
    'c-not-object.json': ['[1, 2]', 'It is not a JSON object.'],
    'd-version.json': [theme({ version: 2 }), 'Its version is not 1.'],
    'e-no-name.json': [theme({ name: undefined }), 'It needs a name of 1 to 48 characters.'],
    'f-blank-name.json': [theme({ name: '   ' }), 'It needs a name of 1 to 48 characters.'],
    'g-long-name.json': [theme({ name: 'N'.repeat(49) }), 'It needs a name of 1 to 48 characters.'],
    'h-appearance.json': [theme({ appearance: 'dusk' }), 'Its appearance must be "light" or "dark".'],
    'i-canvas.json': [theme({ canvas: 'navy' }), 'Its canvas must be a colour like #1a2b3c.'],
    'j-accent.json': [theme({ accent: '#12345' }), 'Its accent must be a colour like #1a2b3c.'],
    'k-colors.json': [theme({ colors: ['#ffffff'] }), 'Its "colors" field must be an object of colour names to text.'],
    'l-role.json': [theme({ colors: { 'not-a-role': '#ffffff' } }), COLOURS],
    'm-empty-colour.json': [theme({ colors: { background: '' } }), COLOURS],
    'n-long-colour.json': [theme({ colors: { background: `#${'f'.repeat(64)}` } }), COLOURS],
    'o-no-colours.json': [theme({ canvas: undefined, accent: undefined }), 'It has no colours: it needs both "canvas" and "accent", or a "colors" field.'],
  };
  const { w, r } = await served(t);
  await folderHolds(w, {
    'a-good.json': theme(),
    ...Object.fromEntries(Object.entries(BROKEN).map(([name, [body]]) => [name, body])),
    'z-good-too.json': theme({ name: 'Harbor Day', appearance: 'light' }),
  });
  const { themes, skipped } = await themesOf(r);
  assert.deepEqual(themes.map((th) => [th.id, th.name, th.appearance]), [['a-good', 'Harbor Night', 'dark'], ['z-good-too', 'Harbor Day', 'light']], 'the two good files are offered, the one before the broken files and the one after');
  const names = Object.keys(BROKEN).sort((a, b) => (a < b ? -1 : 1));
  assert.deepEqual(skipped, names.map((file) => skippedHere(w, file, BROKEN[file][1])), 'each broken file is skipped by name, in name order, with the sentence for its rule and where it is');
  for (const { why } of skipped) assert.doesNotMatch(why, /[<>]/, `a skipped file's sentence holds no markup: ${why}`);
});

behavior('themes-and-looks/link-folder-device-not-read', 'a .json entry of the theme folder that is a link to a good theme file, a folder or a pipe that lies still is not opened: GET /themes returns, skips each with "It is not a plain file (a link, a folder or a device).", offers nothing of the file the link names, and still offers the plain file beside them', async (t) => {
  const { w, r } = await served(t);
  const dir = themesDir(w);
  await folderHolds(w, { 'd-plain.json': theme() });
  await w.write(`${w.paths.config}/elsewhere/linked.json`, theme({ name: 'Linked Theme' }));
  await w.exec(['ln', '-s', `${w.paths.config}/elsewhere/linked.json`, `${dir}/a-link.json`]);
  await w.exec(['mkdir', `${dir}/b-folder.json`]);
  await w.exec(['mkfifo', `${dir}/c-pipe.json`]);
  const { themes, skipped } = await themesOf(r);
  const NOT_PLAIN = 'It is not a plain file (a link, a folder or a device).';
  assert.deepEqual(skipped, ['a-link.json', 'b-folder.json', 'c-pipe.json'].map((file) => skippedHere(w, file, NOT_PLAIN)), 'the link, the folder and the pipe are each skipped, and the request returned');
  assert.deepEqual(themes.map((th) => [th.id, th.name]), [['d-plain', 'Harbor Night']], 'only the plain file is offered: nothing of the file the link names');
});

behavior('themes-and-looks/folder-caps', 'GET /themes looks at the first 32 .json names of the theme folder in name order and names the rest in one line, "N more theme files are not read: slk reads the first 32."; a file over 616384 bytes is skipped with "It is over 616 KB."; a file that would take the accepted files past 2 MiB is skipped with "The theme files together are over 2 MB.", and a smaller file after it that still fits is offered', async (t) => {
  const { w, r } = await served(t);

  // 34 files: the first 32 in name order are read.
  const many = Object.fromEntries(Array.from({ length: 34 }, (_, i) => [`t-${String(i).padStart(2, '0')}.json`, theme({ name: `Theme ${i}` })]));
  await folderHolds(w, { ...many, 'notes.txt': 'not a theme' });
  let got = await themesOf(r);
  assert.deepEqual(got.themes.map((th) => th.id), Object.keys(many).slice(0, 32).map((name) => name.replace('.json', '')), 'the first 32 names in name order are offered');
  assert.deepEqual(got.skipped, [{ file: '', why: '2 more theme files are not read: slk reads the first 32.' }], 'the rest are named in one line');

  // One file a byte over the size, and one at it.
  const sized = (bytes, more = {}) => {
    const bare = theme({ ...more, pad: '' });
    return theme({ ...more, pad: 'p'.repeat(bytes - bare.length) });
  };
  await folderHolds(w, { 'a-at.json': sized(616384), 'b-over.json': sized(616385) });
  got = await themesOf(r);
  assert.deepEqual([got.themes.map((th) => th.id), got.skipped], [['a-at'], [skippedHere(w, 'b-over.json', 'It is over 616 KB.')]], 'a file of 616384 bytes is offered and one a byte over is skipped');

  // Four files of 600000 bytes: three fit in 2 MiB, the fourth does not, and a small one after it does.
  await folderHolds(w, Object.fromEntries([...['a', 'b', 'c', 'd'].map((n) => [`${n}-big.json`, sized(600000, { name: `Big ${n}` })]), ['e-small.json', theme({ name: 'Small' })]]));
  got = await themesOf(r);
  assert.deepEqual([got.themes.map((th) => th.id), got.skipped], [['a-big', 'b-big', 'c-big', 'e-small'], [skippedHere(w, 'd-big.json', 'The theme files together are over 2 MB.')]], 'the file that would pass 2 MiB is skipped and the small one after it is offered');
});

behavior('themes-and-looks/css-sent-as-written', 'GET /themes gives a theme file\'s css as the file holds it, character for character, with its tabs, its newlines and the carriage returns of a file saved on Windows; a theme file with no css has no css field', async (t) => {
  const css = '.msg {\r\n\tborder-left: 2px solid rgb(79 179 217);\r\n}\n\n@media (min-width: 900px) {\n\t.pane::before { content: "\\201C quoted \\201D"; }\n}\n/* é, ü and a snowman: ☃ */\n';
  const { w, r } = await served(t);
  await folderHolds(w, { 'a-styled.json': theme({ css }), 'b-plain.json': theme({ name: 'Plain' }) });
  const { themes, skipped } = await themesOf(r);
  assert.deepEqual(skipped, [], 'both files are offered');
  assert.equal(themes[0].css, css, 'the css is the file\'s text, character for character');
  assert.ok(!('css' in themes[1]), 'a theme with no css has no css field');
});

behavior('themes-and-looks/css-control-character-refused', 'a theme file whose css holds a control character other than tab, newline and carriage return (NUL, ESC, DEL, U+0085), anywhere in it, is skipped with "Its css holds a control character: only tab, newline and carriage return may be in it."; a css with those three is offered', async (t) => {
  const { w, r } = await served(t);
  const CONTROL = { nul: '\u0000', bell: '\u0007', esc: '\u001b', del: '\u007f', nel: '\u0085', c1: '\u009f' };
  const files = { 'a-allowed.json': theme({ css: '.msg {\t}\r\n' }) };
  for (const [name, ch] of Object.entries(CONTROL)) {
    files[`b-${name}-first.json`] = theme({ css: `${ch}.msg { }` });
    files[`c-${name}-inside.json`] = theme({ css: `.msg { content: "a${ch}b"; }` });
    files[`d-${name}-last.json`] = theme({ css: `.msg { }${ch}` });
  }
  await folderHolds(w, files);
  const { themes, skipped } = await themesOf(r);
  assert.deepEqual(themes.map((th) => th.id), ['a-allowed'], 'only the css with tab, newline and carriage return is offered');
  const refused = Object.keys(files).filter((name) => name !== 'a-allowed.json').sort();
  assert.deepEqual(skipped, refused.map((file) => skippedHere(w, file, 'Its css holds a control character: only tab, newline and carriage return may be in it.')), 'each file with a control character in its css is skipped with the sentence');
});

behavior('themes-and-looks/css-bracket-and-size-caps', 'a theme file whose css is not text or is over 100000 characters is skipped with "Its css must be text of at most 100000 characters."; one whose css holds more than 2000 of {, of ( or of [, wherever they sit, with "Its css holds more than 2000 { characters." (the same for ( and [); a css of 100000 characters, and one with exactly 2000 of each, are offered', async (t) => {
  const { w, r } = await served(t);
  const SIZE = 'Its css must be text of at most 100000 characters.';
  const over = (bracket) => `Its css holds more than 2000 ${bracket} characters.`;
  const CASES = {
    'a-at-size.json': ['/*' + 'x'.repeat(100000 - 4) + '*/', ''],
    'b-over-size.json': ['/*' + 'x'.repeat(100000 - 3) + '*/', SIZE],
    'c-number.json': [7, SIZE],
    'd-list.json': [['.msg { }'], SIZE],
    'e-at-brackets.json': ['{'.repeat(2000) + '('.repeat(2000) + '['.repeat(2000), ''],
    'f-braces.json': ['.a{}'.repeat(2001), over('{')],
    'g-parens.json': ['.a{color:rgb(1 2 3)}'.repeat(100) + '/*' + '('.repeat(1901) + '*/', over('(')],
    'h-squares.json': ['.a { content: "' + '['.repeat(2001) + '"; }', over('[')],
    'i-in-a-url.json': ['.a { background: url(' + '{'.repeat(2001) + '); }', over('{')],
  };
  await folderHolds(w, Object.fromEntries(Object.entries(CASES).map(([name, [css]]) => [name, theme({ css })])));
  const { themes, skipped } = await themesOf(r);
  assert.deepEqual(themes.map((th) => th.id), ['a-at-size', 'e-at-brackets'], 'the css at the size and the css with exactly 2000 of each bracket are offered');
  assert.deepEqual(skipped, Object.entries(CASES).filter(([, [, why]]) => why).map(([file, [, why]]) => skippedHere(w, file, why)), 'each css over a cap is skipped with the sentence for that cap');
});
