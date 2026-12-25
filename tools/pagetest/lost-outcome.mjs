// A request slk took and will never name again settles as failed (page.js,
// settleLost), so nothing waits for it for good: slk started again before
// it said how the request ended (its outcomes went with it), or it let go
// of an outcome the page had seen. A reply's message says nothing says
// how it ended and keeps his words on it, the box as it was (box.js: an
// unknown end); E opens an edit again, his keys act again, and each says
// why under what he pressed. One slk has not named yet, with slk still
// the same, waits on: slk may not have taken it from its queue.
// Run on lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/lost-outcome.mjs   (tools/page-test.sh runs every check)
import crypto from 'node:crypto';
import { stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'design-review', self: 'U2',
  msgs: [
    ['1.0', 'U1', 'Nadia Brook', '9:41', 'AM', '<p>The new onboarding screens are in the review file.</p>', ''],
    ['2.0', 'U3', 'Owen Pike', '9:58', 'AM', '<p>I can take the header copy.</p>', '<div class="reacts"><button type="button" class="react" data-emoji="tada" title=":tada:" aria-pressed="false"><span class="emoji">🎉</span>2</button></div>'],
    ['3.0', 'U2', 'Rafa Linde', '10:12', 'AM', '<p>I turned the flag on for the test group.</p>', ''],
  ],
  outcomes: [], // [id, state, reason]
  edit: ['', '', ''], // the edit part: [id, message ts, text]
  emptied: false, // slk serves every part empty, as after the last page stopped reading
};
const msgHTML = ([ts, uid, who, t, ap, body, reacts]) => `<article class="msg${uid === state.self ? ' own' : ''}" id="m-${esc(ts)}"><time class="time" title="Today at ${t} ${ap}">${t}<span class="ampm">${ap}</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div>${reacts}</div></article>`;
const where = () => `${state.channel}/${state.ts}`;
const parts = {
  head: () => `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from Nadia Brook</span><span class="count">2 replies</span></div>`,
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(where())}"><div class="day" id="d-1.0">Today</div>${state.msgs.map(msgHTML).join('')}</div>`,
  box: () => `<div data-team="${state.team}" data-thread="${esc(where())}" data-draft="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`,
  edit: () => `<div data-id="${esc(state.edit[0])}" data-message="${esc(state.edit[1])}">${esc(state.edit[2])}</div>`,
  outcomes: () => `<div>${state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('')}</div>`,
};
const served = Object.keys(parts);
// slk takes each action into its queue (202) and the check says what
// becomes of it.
const s = await stub({ answersMovers: true, part: (n) => (parts[n] ? (state.emptied ? '' : parts[n]()) : undefined), parts: served });
const sent = (type) => s.posts.filter((p) => p.type === type);

// restart plays slk starting again: another process, its commits from
// one, and none of the outcomes it kept. The page, ahead of the version
// it names, asks from its own and gets a snapshot.
function restart() {
  s.process = crypto.randomBytes(8).toString('hex');
  s.place = 0;
  s.commits = [];
  s.version = 0;
  state.outcomes = [];
  state.edit = ['', '', ''];
  s.push(...served, { by: '' });
}
// snapshot has the page's next read be a snapshot of the same slk: its
// log no longer reaches back to the commit the page names.
function snapshot() {
  s.commits = [];
  s.version += 4;
  s.push('head', { by: '' });
}

const page = await browser({ width: 760, height: 900 });
await page.open(s.url);
const { js, key, type } = page;
// until waits for the page to have applied what the stub pushed: test is
// an expression of the page's.
async function until(test) {
  for (let i = 0; i < 150 && !(await js(test)); i++) await sleep(20);
}
const applied = (process) => until(`choice.counter()?.process === ${JSON.stringify(process)}`);
const seenVersion = () => until(`version === ${s.version}`);
const boxNow = () => js(`({ value: box.value, readOnly: box.readOnly, note: document.getElementById('box-note').textContent, send: document.getElementById('send').firstChild.textContent.trim(), waits: slk.chosen()?.waiting || '' })`);
// unsentNow is the messages the page itself shows for his sends: one on
// its way that slk has not named, and one that was not sent or that
// nothing says the end of, with what it says where its time would be and
// under his words.
const unsentNow = () => js(`[...document.querySelectorAll('#thread .unsent-msgs > .msg')].map((m) => ({ words: m.querySelector('.body').innerText, mark: m.querySelector('.time').textContent, why: m.querySelector('.note')?.textContent ?? '' }))`);
const editNow = () => js(`(() => { const a = document.querySelector('.editor textarea'); const m = document.getElementById('m-3.0'); return { open: !!a, value: a?.value ?? null, readOnly: a?.readOnly, saving: m.querySelector(':scope > .saving-mark')?.textContent || '', note: m.querySelector(':scope > .main > .note')?.textContent || '' }; })()`);
// again is a page loaded anew that waits for nothing and kept nothing: a
// send nothing says the end of stays in the tab over a reload (box.js).
async function again() {
  await js('(sessionStorage.clear(), 0)');
  await page.reload();
  await page.endHold();
}
// saveEdit opens the edit of his message, as slk serves it, and saves it
// as text; it gives the save's request.
async function saveEdit(text) {
  await page.asReader("select(document.getElementById('m-3.0'))");
  await key('E');
  await sleep(100);
  const begin = sent('begin-edit').at(-1);
  state.edit = [begin.id, '3.0', 'I turned the flag on for the test group.'];
  state.outcomes.push([begin.id, 'done', '']);
  s.push('outcomes', 'edit');
  await until(`!!document.querySelector('.editor textarea')`);
  await js(`(() => { const a = document.querySelector('.editor textarea'); a.value = ${JSON.stringify(text)}; a.dispatchEvent(new Event('input')); })()`);
  const n = sent('edit').length;
  await key('Enter');
  await sleep(100);
  return sent('edit')[n];
}
const noteUnder = (id) => js(`document.getElementById(${JSON.stringify(id)})?.querySelector(':scope > .main > .note')?.textContent || ''`);
const restartWords = 'slk started again before it said how this ended. It may have gone through: check before you do it again.';
const lostWords = 'slk did not say how this ended. It may have gone through: check before you do it again.';
// A send and a save of text say their own sentence for an end nothing
// tells, whatever kept it from being told (box.js, edit.js).
const unknownSend = "slk can't tell whether this was sent. Look for it in the thread before you send it again.";
const unknownSave = "slk can't tell whether this was saved. Look at the message before you save it again.";

// ---------- one slk has not named yet waits on ----------
await key('i');
await type('One more thing.');
await key('Enter');
await sleep(100);
const first = sent('reply')[0];
snapshot();
await seenVersion();
const waiting = { box: await boxNow(), msgs: await unsentNow() };
check('a snapshot of the same slk that does not name the reply yet (slk has not taken it from its queue) settles nothing: his message still says Sending, and nothing is said',
  !!first && waiting.box.value === '' && waiting.box.note === '' && JSON.stringify(waiting.msgs) === JSON.stringify([{ words: 'One more thing.', mark: 'Sending', why: '' }]), waiting);
state.outcomes.push([first?.id, 'pending', '']);
s.push('outcomes');
await seenVersion();
const taken = { box: await boxNow(), msgs: await unsentNow() };
check('and slk naming it then takes the page\'s message away, as for any reply: the message is slk\'s to show', taken.box.value === '' && taken.box.note === '' && taken.msgs.length === 0, taken);

await key('Escape');

// ---------- a request slk named, then let go of ----------
await page.click('#m-2\\.0 button.react');
await sleep(100);
const react = sent('react')[0];
state.outcomes.push([react?.id, 'pending', '']);
s.push('outcomes');
await seenVersion();
check('a reaction slk still works on says nothing under its message', (await noteUnder('m-2.0')) === '', await noteUnder('m-2.0'));
state.outcomes = state.outcomes.filter(([id]) => id !== react?.id);
s.push('outcomes');
await seenVersion();
check('slk let go of its outcome before the page heard how it ended: the message says so under it', (await noteUnder('m-2.0')) === lostWords, await noteUnder('m-2.0'));

// ---------- E, and slk starts again before it opened the edit ----------
await page.asReader("select(document.getElementById('m-3.0'))");
await key('E');
await sleep(100);
const asked = await js('slk.chosen()?.waiting || ""');
check('E asks slk for the edit, and his keys wait for its answer', sent('begin-edit').length === 1 && asked === sent('begin-edit')[0]?.id, { posts: sent('begin-edit').length, asked });
restart();
await applied(s.process);
const after = { note: await noteUnder('m-3.0'), waits: await js('slk.chosen()?.waiting || ""') };
check('slk started again before it opened the edit: the message says so under it', after.note === restartWords, after.note);
check('his keys wait for it no longer', after.waits === '', after.waits);
await page.endHold();
await page.asReader("select(document.getElementById('m-3.0'))");
await key('E');
await sleep(100);
check('E asks slk for the edit again', sent('begin-edit').length === 2, sent('begin-edit').length);
state.outcomes.push([sent('begin-edit')[1]?.id, 'refused', 'This message cannot be edited.']);
s.push('outcomes');
await seenVersion();

// ---------- a reply, and slk starts again before it said how it ended ----------
// Each scene starts from a page that waits for nothing: the one before
// it leaves main's page waiting for good.
await again();
await key('i');
await type('Shipping the copy fix today.');
await key('Enter');
await sleep(100);
const before = { box: await boxNow(), msgs: await unsentNow() };
check('a reply slk took and has not named shows as his message, marked Sending, the box empty and taking text', sent('reply').length === 2 && !before.box.readOnly && before.box.value === '' && JSON.stringify(before.msgs) === JSON.stringify([{ words: 'Shipping the copy fix today.', mark: 'Sending', why: '' }]), { posts: sent('reply').length, before });
restart();
await applied(s.process);
const lost = { box: await boxNow(), msgs: await unsentNow() };
check('slk started again before it said how the reply ended: his message says No answer, never Not sent, and under his words that it may have gone through, in the words every sender gets',
  JSON.stringify(lost.msgs) === JSON.stringify([{ words: 'Shipping the copy fix today.', mark: 'No answer', why: unknownSend }]), lost.msgs);
check('the box is as it was: his words are not put back by themselves, one Enter from a second message', !lost.box.readOnly && lost.box.value === '' && lost.box.send === 'Send' && lost.box.note === '', lost.box);
await page.endHold();
await page.click('#thread .unsent-msgs .putback');
await sleep(450);
if (!(await js('document.activeElement === box'))) await page.click('#box');
await key('Enter');
await sleep(100);
check('Put back in the box, then Enter, sends the reply again, under its first id', sent('reply').length === 3 && sent('reply')[2].text === 'Shipping the copy fix today.' && sent('reply')[2].id === sent('reply')[1].id, sent('reply').map((p) => [p.id, p.text]));
state.outcomes.push([sent('reply')[2]?.id, 'done', '']);
s.push('outcomes');
await seenVersion();

// ---------- a reply slk named, and then slk starts again ----------
// The likeliest way to send twice: his words stay out of the box, on a
// message that says it may have gone through.
await again();
await key('i');
await type('The flag is on for everyone now.');
await key('Enter');
await sleep(100);
const named = sent('reply').at(-1);
state.outcomes.push([named?.id, 'pending', '']);
s.push('outcomes');
await seenVersion();
const going = { box: await boxNow(), msgs: await unsentNow() };
check('(control) a reply slk named pending leaves the box empty, and the message is slk\'s to show', going.box.value === '' && !going.box.readOnly && going.msgs.length === 0, going);
restart();
await applied(s.process);
const back = { box: await boxNow(), msgs: await unsentNow() };
check('slk started again while the reply it had named was going out: his words stand on a message that says No answer and that it may have gone through',
  JSON.stringify(back.msgs) === JSON.stringify([{ words: 'The flag is on for everyone now.', mark: 'No answer', why: unknownSend }]), back.msgs);
check('... and not in the box', back.box.value === '' && !back.box.readOnly && back.box.note === '', back.box);

// ---------- a reply and an edit's save, let go of on the same slk ----------
await again();
const save = await saveEdit('I turned the flag on for the whole test group.');
state.outcomes.push([save?.id, 'pending', '']);
s.push('outcomes');
await seenVersion();
check('(control) an edit\'s save slk named pending says Saving', (await editNow()).saving === 'Saving', await editNow());
await key('i');
await type('Two things at once.');
await key('Enter');
await sleep(100);
const both = sent('reply').at(-1);
state.outcomes.push([both?.id, 'pending', '']);
s.push('outcomes');
await seenVersion();
state.outcomes = state.outcomes.filter(([id]) => id !== both?.id && id !== save?.id);
s.push('outcomes');
await seenVersion();
const let1 = { box: await boxNow(), msgs: await unsentNow() };
const let2 = await editNow();
check('slk let go of both: the reply\'s words stand on a message that says No answer and that it may have gone through, the box empty',
  let1.box.value === '' && !let1.box.readOnly && JSON.stringify(let1.msgs) === JSON.stringify([{ words: 'Two things at once.', mark: 'No answer', why: unknownSend }]), let1);
check('... and the edit\'s save just stops saying Saving, with no box and no words: the message\'s text shows whether it took', !let2.open && let2.saving === '' && let2.note === '', let2);

// ---------- an edit's save, and slk starts again before it named it ----------
await again();
const unnamed = await saveEdit('I turned the flag off again.');
const saving = await editNow();
check('(control) a save slk has not named closes its box and says Saving on its message', !!unnamed && !saving.open && saving.saving === 'Saving', saving);
restart();
await applied(s.process);
const unsaved = await editNow();
check('slk started again before it named the save: the edit\'s box is back with what he typed, and says slk can\'t tell whether it was saved, never Not saved', unsaved.open && !unsaved.readOnly && unsaved.value === 'I turned the flag off again.' && unsaved.saving === '' && unsaved.note === unknownSave, unsaved);

// ---------- slk empties its parts, and feeds the page again ----------
// The last page stopped reading (this page's stream dropped): slk serves
// every part empty until it feeds a page again, on the same process and
// place. A reply still going out is not lost, and nothing gives it back.
await again();
await key('i');
await type('Still going out.');
await key('Enter');
await sleep(100);
const out = sent('reply').at(-1);
state.outcomes.push([out?.id, 'pending', '']);
s.push('outcomes');
await seenVersion();
state.emptied = true;
s.commits = [];
s.version += 4;
s.push(...served, { by: '', place: s.place });
await seenVersion();
state.emptied = false;
s.push(...served, { by: '', place: s.place });
await seenVersion();
const fed = { ...(await boxNow()), msgs: await unsentNow() };
check('a reply still going out while slk served its parts empty, then fed the page again: nothing comes back into the box and nothing is said', fed.value === '' && fed.note === '' && fed.msgs.length === 0, fed);
state.outcomes = state.outcomes.map(([id, st, why]) => (id === out?.id ? [id, 'done', ''] : [id, st, why]));
s.push('outcomes');
await seenVersion();
const sentOnce = await boxNow();
check('... and when slk says done the box is as after any reply, with one reply sent', sentOnce.value === '' && sentOnce.note === '' && sent('reply').filter((p) => p.text === 'Still going out.').length === 1, { sentOnce, replies: sent('reply').map((p) => p.text) });

// ---------- the request his keys wait for, and slk empties its parts ----------
// An emptied outcomes part says nothing about what slk keeps: the wait
// goes on, and nothing says slk let go of the request.
await page.reload();
await page.endHold();
await page.asReader("select(document.getElementById('m-3.0'))");
await key('E');
await sleep(100);
const waited = sent('begin-edit').at(-1);
state.outcomes.push([waited?.id, 'pending', '']);
s.push('outcomes');
await seenVersion();
state.emptied = true;
s.commits = [];
s.version += 4;
s.push('outcomes', { by: '', place: s.place });
await seenVersion();
const emptyNow = { waits: await js('slk.chosen()?.waiting || ""'), says: await js(`document.querySelector('.keyline').textContent.includes('slk did not say how your request ended')`) };
check('the request his keys wait for is still waited for while slk serves the outcomes part empty, and nothing says slk let go of it', !!waited && emptyNow.waits === waited.id && !emptyNow.says, emptyNow);
state.emptied = false;

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
