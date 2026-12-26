// The stub answers as slk's server does: for each step of one scene, the
// commit event and the commits fetch carry the values of the real
// server's (fixture/wire/scene.json, written by internal/ui's
// TestPageWireFixture), so the stub cannot drift from slk. The stub
// makes the same commits (the parts, by and age of each; its own rule
// says whether each moved slk's place, but for a move none of its parts
// shows, which it makes with s.moved) and the check compares what it
// sends: every key,
// every part's HTML byte for byte, by, whether age is there, the versions
// one after another, and slk's place counter (PlaceCounter, internal/gui): a pair { process,
// n } of one process, before and after each commit, n up by one exactly
// in a commit that moved the place. A fixture written before the counter
// was a pair carries place as a number; the move is read from it then.
// Its slash cases are slk's test for a slash command (pageSlashCommand):
// the page's test (page.js slashText, which the stub reads too) gives the
// same answer on each. Run on lib.mjs's stub alone, with no browser.
//
//   node tools/pagetest/wire.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import http from 'node:http';
import { stub, check, done, fixture, slashText, moves, staleExempt, anyCounterTypes, quietTypes, movedReason, actionsFile } from './lib.mjs';

const { steps: scene, slash } = JSON.parse(fs.readFileSync(fixture('wire', 'scene.json'), 'utf8'));
// frame is an event frame with its version, its process and its build
// taken out (the fixture writes PROCESS for slk's process id, which is
// random, and BUILD for slk's build, the hash of the program that ran).
const frame = (f) => f.replace(/"version":\d+/, '"version":N').replace(/"process":"[^"]*"/, '"process":"PROCESS"').replace(/"build":"[^"]*"/, '"build":"BUILD"');
const isCounter = (c) => !!c && typeof c === 'object' && /^[0-9a-f]{16}$/.test(c.process) && Number.isInteger(c.n) && Object.keys(c).sort().join() === 'n,process';
// The fixture writes PROCESS for slk's process id, which is random.
const isFixtureCounter = (c) => isCounter(c ? { ...c, process: c.process === 'PROCESS' ? '0123456789abcdef' : c.process } : c);
// moved says whether slk's commit c moved the place (prev: the place of
// the commit before it, for a fixture whose place is a number).
const moved = (c, prev) => (typeof c.place === 'object' ? c.before.n !== c.place.n : prev !== undefined && c.place !== prev);

// The parts that show slk's place on the page (of pagePlace, internal/ui),
// listed here, not taken from the stub, so a stub rule that reads fewer
// fails below.
const shownParts = ['channel', 'thread', 'box', 'channel-box', 'form', 'view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const current = {};
const s = await stub({ part: (n) => current[n] ?? '<div></div>' });
const frames = [];
await new Promise((ok) => http.get(s.url + 'events', (res) => {
  res.setEncoding('utf8');
  res.on('data', (d) => frames.push(...d.split(/(?<=\n\n)/).filter(Boolean)));
  ok();
}));
let prevPlace;
const process0 = s.process;
for (const step of scene) {
  const want = JSON.parse(step.commits);
  const since = s.version;
  const seen = frames.length;
  const moves = [];
  for (const c of want.commits) {
    Object.assign(current, c.parts);
    const m = moved(c, prevPlace);
    moves.push(m);
    prevPlace = c.place;
    // The stub's own rule moves its counter (placeOf), which must give
    // slk's answer: the check compares it with the fixture's below. A
    // move that carries none of the parts that show slk's place (a move
    // slk set up to land later, or one that landed) is one the stub's
    // parts cannot show: the stub's function for it (moved) makes it.
    const opts = { by: c.by, ...('age' in c ? { age: c.age } : {}) };
    if (m && !Object.keys(c.parts).some((n) => shownParts.includes(n))) s.moved(...Object.keys(c.parts), opts);
    else s.push(...Object.keys(c.parts), opts);
  }
  for (let i = 0; i < 100 && frames.length === seen; i++) await new Promise((r) => setTimeout(r, 10));
  const got = await (await fetch(`${s.url}commits?since=${since}`)).json();
  const keysOf = (c) => Object.keys(c).join(' ');
  const diffs = [];
  if (got.snapshot !== want.snapshot || got.commits.length !== want.commits.length) diffs.push(['commits', got.commits.length, want.commits.length]);
  got.commits.forEach((c, i) => {
    const w = want.commits[i];
    if (!w) return;
    if (keysOf(c) !== keysOf(w)) diffs.push([i, 'keys', keysOf(c), keysOf(w)]);
    if (c.by !== w.by) diffs.push([i, 'by', c.by, w.by]);
    if (('age' in c) !== ('age' in w) || ('age' in c && typeof c.age !== 'number')) diffs.push([i, 'age']);
    if (JSON.stringify(c.parts) !== JSON.stringify(w.parts)) diffs.push([i, 'parts', Object.keys(c.parts), Object.keys(w.parts)]);
    if (i && c.version !== got.commits[i - 1].version + 1) diffs.push([i, 'version']);
    if (!isCounter(c.before) || !isCounter(c.place) || c.place.process !== process0 || c.before.process !== process0) diffs.push([i, 'counter', c.before, c.place]);
    else if (c.place.n - c.before.n !== (moves[i] ? 1 : 0)) diffs.push([i, 'moved', c.before.n, c.place.n, moves[i]]);
    if (i && JSON.stringify(c.before) !== JSON.stringify(got.commits[i - 1].place)) diffs.push([i, 'before is not the place before']);
    if (typeof w.place === 'object' && (!isFixtureCounter(w.place) || !isFixtureCounter(w.before))) diffs.push([i, 'slk counter', w.before, w.place]);
    if (typeof w.place === 'object' && i && JSON.stringify(w.before) !== JSON.stringify(want.commits[i - 1].place)) diffs.push([i, 'slk before is not its place before']);
  });
  check(`${step.step}: the commits fetch has slk's values (by, age, parts, versions, the counter before and after each)`, !diffs.length, diffs);
  check(`${step.step}: the event is slk's`, frames.length > seen && frames.slice(seen).every((f) => frame(f) === frame(step.event)), { stub: frames.slice(seen), slk: step.event });
}
// The scene keeps slk's toasts rule (internal/ui/threadpage_toasts_fork.go):
// a toast a request caused reaches the page unless the page says it
// already, as it does when the request was refused or failed. The stub
// replays whatever the scene holds, so this is what fails on a scene
// with such a toast in it.
{
  const commits = scene.flatMap((st) => JSON.parse(st.commits).commits.map((c) => ({ step: st.step, ...c })));
  const ended = Object.fromEntries(commits.flatMap((c) => [...(c.parts.outcomes || '').matchAll(/data-id="([^"]+)" data-state="([a-z]+)"/g)].map((m) => [m[1], m[2]])));
  const said = (by) => ['refused', 'failed'].includes(ended[by]);
  const twice = commits.filter((c) => 'toasts' in c.parts && said(c.by)).map((c) => `${c.step}: version ${c.version} by ${c.by} (${ended[c.by]})`);
  check("the scene keeps slk's toasts rule: no commit by a request that was refused or failed carries a toast", Object.keys(ended).some(said) && !twice.length, { twice, ended });
}
check('the scene has a commit by a request, by the terminal with an age, and by no one', ['p1', 'terminal', ''].every((by) => scene.some((st) => JSON.parse(st.commits).commits.some((c) => c.by === by && (by !== 'terminal' || typeof c.age === 'number')))), null);
{
  // A snapshot: no one's, the counter before and after it slk's present one.
  const snap = await (await fetch(`${s.url}commits`)).json();
  const c = snap.commits[0];
  check('a snapshot is one commit by no one, with no age, its counter before and after slk\'s present one', snap.snapshot === true && snap.commits.length === 1 && c.by === '' && !('age' in c) && isCounter(c.place) && JSON.stringify(c.before) === JSON.stringify(c.place) && c.place.n === s.place, c && { by: c.by, before: c.before, place: c.place });
}

// ---------- The stub refuses at least what slk refuses, in slk's order ----------
// (internal/ui, reducePageAction): a type slk has no row for, or an id it
// took already, goes no further, before an old counter is refused; a
// quiet type takes no outcome.
{
  const post = (b) => fetch(`${s.url}action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const outcomeOf = async (id) => (await (await fetch(`${s.url}part/outcomes`)).text()).match(new RegExp(`data-id="${id}" data-state="([a-z]+)"`))?.[1] || '';
  const now = s.counter();
  const old = { ...now, n: now.n - 1 };
  await post({ type: 'no-such-type', id: 'w-unknown', place: old });
  await post({ type: 'react', id: 'w-first', place: now });
  const refused0 = s.refusedStale.length;
  await post({ type: 'react', id: 'w-first', place: old });
  await post({ type: 'react', id: 'w-stale', place: old });
  await post({ type: 'inbox-fetch', id: 'w-quiet', place: old });
  await new Promise((r) => setTimeout(r, 100));
  const got = { unknown: await outcomeOf('w-unknown'), again: s.refusedStale.slice(refused0).map((b) => b.id), stale: await outcomeOf('w-stale'), quiet: await outcomeOf('w-quiet'), ignored: s.ignored.map((b) => b.id) };
  check('the stub, as slk: a type with no row and an id taken already go no further, before an old counter is refused; an old counter is refused ("slk moved; nothing was sent."), and a quiet type gets no outcome', JSON.stringify(got) === JSON.stringify({ unknown: '', again: ['w-stale', 'w-quiet'], stale: 'refused', quiet: '', ignored: ['w-unknown', 'w-first'] }), got);
  check('... and the refusal says slk\'s words', (await (await fetch(`${s.url}part/outcomes`)).text()).includes(`data-id="w-stale" data-state="refused">${movedReason}<`), null);
}
// The stub's counter moves for a commit that moves only the thread, and
// for one that moves only a form: every part that shows slk's place
// counts, not the conversation alone.
{
  const n0 = s.place;
  current.thread = '<div class="msgs" data-team="T1" data-thread="C1/1796299000.000100"></div>';
  s.push('thread');
  const n1 = s.place;
  current.form = '<div class="form" data-team="T1" data-view="V9" data-gen="1"></div>';
  s.push('form');
  const n2 = s.place;
  check('the stub moves its counter by one for a commit that moves only the thread, and for one that moves only a form', n1 === n0 + 1 && n2 === n1 + 1, { n0, n1, n2 });
}

// slk settles a mover in the commit of its move, by it (landsLater, internal/ui): a
// request that moves the place at once has its outcome (done) in that
// commit, and in no commit after it. One that moved nothing in the
// stub's first 50 ms is settled in a commit of the outcomes alone, and a
// move by it after that is slk's split order, which the stub will not
// make unnamed.
{
  const shown = {};
  const s2 = await stub({
    part: (n) => shown[n] ?? '<div></div>',
    action: (b, res) => {
      if (b.id === 'w-mover-now') {
        shown.thread = '<div class="msgs" data-team="T1" data-thread="C1/1796299100.000100"></div>';
        s2.push('thread', { by: b.id });
      }
      res.statusCode = 202;
      res.end();
    },
  });
  const post = (b) => fetch(`${s2.url}action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...b, place: s2.counter() }) });
  const v0 = s2.version;
  await post({ type: 'open-thread', id: 'w-mover-now', team: 'T1', channel: 'C1', thread: '1796299100.000100' });
  await post({ type: 'open-thread', id: 'w-mover-later', team: 'T1', channel: 'C1', thread: '1796299200.000100' });
  await new Promise((r) => setTimeout(r, 200));
  const { commits } = await (await fetch(`${s2.url}commits?since=${v0}`)).json();
  const settles = (id) => commits.filter((c) => (c.parts.outcomes || '').includes(`data-id="${id}" data-state="done"`)).map((c) => ({ by: c.by, moved: c.before.n !== c.place.n, parts: Object.keys(c.parts).sort().join(' ') }));
  const now = settles('w-mover-now');
  const later = settles('w-mover-later');
  check('the stub, as slk: a mover that moves at once is settled done in the commit of its move, by it, and in no commit after it', now.length >= 1 && now[0].by === 'w-mover-now' && now[0].moved && commits.filter((c) => c.by === 'w-mover-now').length === 1, { now, byIt: commits.filter((c) => c.by === 'w-mover-now').length });
  let threw = '';
  try {
    shown.thread = '<div class="msgs" data-team="T1" data-thread="C1/1796299200.000100"></div>';
    s2.push('thread', { by: 'w-mover-later' });
  } catch (e) {
    threw = e.message;
  }
  check('... a mover that moved nothing in its first 50 ms is settled in a commit of the outcomes alone, and its move after that throws unless the split order is named', later.length >= 1 && later[0].by === 'w-mover-later' && !later[0].moved && later[0].parts === 'outcomes' && /after the stub settled it/.test(threw), { later, threw });
}

// The types the stub takes whatever counter they name, and the quiet
// ones, are the anyCounter and quiet rows lib.mjs reads from slk's table
// in this tree (internal/ui/threadpage_actions_fork.go). Counted here a
// second way, with no row pattern: the times each field is set in the
// table's lines, its comment lines left out. A row pattern that misses
// one form of row reads fewer types than the table sets.
{
  const go = fs.readFileSync(actionsFile, 'utf8');
  const start = go.indexOf('var pageActions = map[string]pageAction{');
  const end = go.indexOf('\n}\n', start);
  const lines = go.slice(start, end).split('\n').filter((l) => !l.trim().startsWith('//'));
  const set = (token) => lines.reduce((n, l) => n + l.split(token).length - 1, 0);
  const counts = { anyCounter: { read: anyCounterTypes.length, set: set('anyCounter:') }, quiet: { read: quietTypes.length, set: set('quiet: true') } };
  check("the stub's anyCounter and quiet types are slk's table in this tree, and the reader that takes them misses no row (as many of each as the table sets), and look takes any counter too", start >= 0 && end > start && Object.values(counts).every((c) => c.read > 0 && c.read === c.set) && JSON.stringify(staleExempt) === JSON.stringify([...anyCounterTypes, 'look']), counts);
}

// ---------- slk's slash cases ----------
const wrong = slash.filter((c) => slashText.test(c.text) !== c.command);
check(`the page's test for a slash command gives slk's answer on each of its ${slash.length} cases`, slash.length >= 20 && slash.some((c) => c.command) && slash.some((c) => !c.command) && !wrong.length, wrong);
// A space after the name is Go's unicode.IsSpace (read, not run): these
// go beyond the fixture's cases, where JavaScript's \s differs from it.
const spaces = [['/x\u0085y', true], ['/x\u2028y', true], ['/x\u3000y', true], ['/x\ufeffy', false], ['/x\u200by', false]];
const wrongSpaces = spaces.filter(([t, want]) => slashText.test(t) !== want).map(([t]) => JSON.stringify(t));
check('... and a space after the name is one by Go\'s unicode.IsSpace, not by JavaScript\'s \\s', !wrongSpaces.length, wrongSpaces);
check('a send or a reply whose text is a slash command moves slk, as a mover does; one that is not does not', moves({ type: 'send', text: '/open #random' }) && moves({ type: 'reply', text: '/dm @Nadia' }) && !moves({ type: 'send', text: '/usr/bin is where it lives' }) && !moves({ type: 'react', text: '/open #random' }), null);
done();
// page-test: fast gate areas=server
