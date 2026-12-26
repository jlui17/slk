// The one send guard (page.js, retargeted): slk gives a box another
// thread or conversation to write to with no press of his (a commit by
// no request of the page that he still waits for, and by no key in slk's
// terminal that he pressed after his last act in the page: a switch he
// stopped waiting for, landing late under his cursor, is slk's), and his
// first send from that box is not sent, once. The box says so in its own note
// when he sends, amber with its mark, and keeps his text; the same
// Enter or click again sends it where the box writes now. Nothing shows
// before he sends. What he had typed before slk's change stays with the
// thread or conversation he typed it for (box.js, show), and the box
// shows the new one's own text; what he types on after the change is in
// the box slk pointed elsewhere, and typing there changes nothing of
// the guard: he may have typed straight through slk's change. The
// guard is for a send and a reply alone: the preview of his words
// (draft-preview) draws them and sends nothing, and is asked as before.
//
// It never refuses a send after a change his own press made: his click
// on another conversation, his key in slk's terminal pressed after he
// last acted in the page (a terminal key from before that, landing while
// he types here, is refused once as slk's own change is). And once he has
// put the cursor in the box himself after slk's change (a click in it,
// i from a message), he has looked at it: his send goes at once. That
// is also the only way to a box his cursor was not in (its Send shows
// with the cursor in the box), so the guard is about a box he was
// typing in. A cursor the page puts back in the box (text that came with
// no key) is not his looking at it. The Claude Code panel's box is held
// the same way: it writes to the session of the thread shown, and the
// page says the refusal where the panel says every refusal.
// Invented content.
//
//   node tools/pagetest/send-box-retargeted.mjs   (tools/page-test.sh runs every check)
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, until, sel, P, t3 } from './layers/setup.mjs';
import { done, sleep } from './lib.mjs';

const OTHER = '1796299000.000100'; // the thread slk shows instead (layers/setup.mjs)
// slk takes a send and says it is done, so each row's box is free again.
state.refuse = () => false;
state.answer = (b) => (b.type === 'reply' || b.type === 'send') && (state.outcomes.push([b.id, 'done']), s.push('outcomes'), true);
const sends = (from) => s.posts.slice(from).filter((b) => b.type === 'reply' || b.type === 'send').map((b) => ({ type: b.type, channel: b.channel, thread: b.thread || '', text: b.text }));
// box is what a box shows: its text, its note with the note's colour and
// mark, and whether the cursor is in it. which: 'thread' or 'channel'.
const box = (which) => js(`(() => {
  const b = slk.boxes.find((x) => (x.area.id === 'box') === ${which === 'thread'});
  const n = b.note;
  const amber = document.createElement('i');
  amber.style.color = 'var(--amber)';
  document.body.append(amber);
  const want = getComputedStyle(amber).color;
  amber.remove();
  return {
    text: b.area.value, note: n.getClientRects().length ? n.textContent : '', kind: n.dataset.kind || '',
    amber: getComputedStyle(n).color === want, mark: getComputedStyle(n, '::before').content,
    cursor: document.activeElement === b.area,
  };
})()`);
// words is what the page says anywhere of slk moving or a send not taken.
const words = () => js(`[...document.body.innerText.replace(/\\s+/g, ' ').matchAll(/Keys held[^.]*\\.?|slk moved[^.]*\\.?|The page moved\\.[^.]*\\.?|Go on|Not sent[^.]*\\.?/g)].map((m) => m[0].trim())`);
const AREA = { thread: '#box', channel: '#col-chan textarea' };
const SEND = { thread: '#send', channel: '#col-chan .send' };
// slkMoves is slk giving the box another place to write to, by no one.
const slkMoves = {
  thread: () => { state.th = 'other'; s.push('head', 'thread', 'box'); },
  channel: () => { Object.assign(state, { conv: 'C2', view: '' }); s.push('channel-head', 'channel', 'channel-box', 'list'); },
};
const landsIn = { thread: (b) => b.type === 'reply' && b.thread === OTHER, channel: (b) => b.type === 'send' && b.channel === 'C2' && !b.thread };
const settle = async () => { await caughtUp(); await sleep(300); };

// ---------- slk changes where the box writes while he types ----------
for (const which of ['thread', 'channel']) {
  for (const by of ['Enter', 'a click on Send']) {
    await reset();
    await page.click(AREA[which]);
    await page.type('on it');
    const from = s.posts.length;
    slkMoves[which]();
    await settle();
    const quiet = { box: await box(which), words: await words() };
    const asked = s.posts.length;
    await page.type('now');
    await sleep(300);
    const typed = await box(which);
    // The preview of his words is drawn, not sent: the guard keeps none
    // of its asks back, and each names where the box writes now.
    const previews = s.posts.slice(asked).filter((b) => b.type === 'draft-preview').map((b) => ({ channel: b.channel, thread: b.thread || '', text: b.text }));
    const previewOk = previews.every((b) => 'now'.startsWith(b.text) && (which === 'thread' ? b.thread === OTHER : b.channel === 'C2' && !b.thread));
    console.log(`INFO the ${which}'s box, ${by}: ${previews.length} asks for the preview of his words after slk's change`);
    const press = () => (by === 'Enter' ? page.key('Enter') : page.click(SEND[which]));
    await press();
    await sleep(400);
    const first = { box: await box(which), sent: sends(from) };
    console.log(`INFO the ${which}'s box, ${by}: ${JSON.stringify(first.box.note)}`);
    const again = by === 'Enter' ? 'Press Enter again to send.' : 'Click Send again.';
    const sentence = new RegExp(`^Not sent: this box now ${which === 'thread' ? 'replies' : 'sends'} to (.+)\\. ${again.replace(/\./g, '\\.')}$`);
    check(`slk shows another ${which === 'thread' ? 'thread' : 'conversation'} while he types in the ${which}'s box: nothing is said, his cursor stays in the box, which shows the new one's own text (none), and he types on, each ask for the preview of his words going out for where the box writes now`,
      !quiet.box.note && !quiet.words.length && quiet.box.cursor && quiet.box.text === '' && typed.text === 'now' && !typed.note && previewOk, { quiet, typed, previews });
    check(`... ${by}: nothing is sent, and the box says "Not sent: this box now ${which === 'thread' ? 'replies' : 'sends'} to <where>. ${again}" in its own note, amber with its "!" mark, his text kept`,
      first.sent.length === 0 && sentence.test(first.box.note) && first.box.kind === 'failed' && first.box.amber && first.box.mark === '"!"' && first.box.text === 'now', first);
    await press();
    await sleep(400);
    const second = { box: await box(which), sent: sends(from) };
    check(`... ${by} again: his text is sent where the box writes now, once, and the note is gone`,
      second.sent.length === 1 && landsIn[which](second.sent[0]) && second.sent[0].text === 'now' && !second.box.note, second);
  }
}

// ---------- With Enter set to start a new line, the note names the key that sends ----------
// Settings' "When writing a message, Enter" on "Starts a new line"
// (enterkey.js): ⌘ Enter sends, and the note says to press that again.
{
  const setEnter = async (v) => {
    if (v === 'send') delete s.settings['page.compose_enter'];
    else s.settings['page.compose_enter'] = v;
    await js('slk.settings.refresh()');
    await until(() => js(`document.documentElement.dataset.composeEnter === '${v}'`));
  };
  await reset();
  await setEnter('newline');
  await page.click(AREA.thread);
  await page.type('on it');
  const from = s.posts.length;
  slkMoves.thread();
  await settle();
  await page.type('now');
  await page.key('Enter', { meta: true });
  await sleep(400);
  const first = { box: await box('thread'), sent: sends(from) };
  await page.key('Enter', { meta: true });
  await sleep(400);
  const second = { box: await box('thread'), sent: sends(from) };
  check('with Enter set to start a new line, slk shows another thread while he types in the thread\'s box and he presses ⌘ Enter: nothing is sent, and the note says "Not sent: this box now replies to <where>. Press ⌘+Enter again to send.", the key that sends; ⌘ Enter again sends his text where the box writes now, once',
    first.sent.length === 0 && /^Not sent: this box now replies to .+\. Press ⌘\+Enter again to send\.$/.test(first.box.note) && first.box.text === 'now' && second.sent.length === 1 && landsIn.thread(second.sent[0]) && second.sent[0].text === 'now' && !second.box.note, { first, second });
  await setEnter('send');
}

// ---------- He looked: the cursor put in the box after slk's change ----------
{
  await reset();
  await sel(`m-${P}`);
  const from = s.posts.length;
  slkMoves.thread();
  await settle();
  await page.click(AREA.thread);
  await page.type('on it');
  await page.key('Enter');
  await sleep(400);
  const got = { box: await box('thread'), sent: sends(from) };
  check('slk shows another thread, his keys on a thread message; he clicks in the reply box, types and presses Enter: it is sent at once, to the thread the box shows', got.sent.length === 1 && landsIn.thread(got.sent[0]) && !got.box.note, got);
}
{
  await reset();
  await sel(`m-${P}`);
  const from = s.posts.length;
  slkMoves.thread();
  await settle();
  await page.key('i');
  await until(async () => (await box('thread')).cursor, 1500);
  await page.type('on it');
  await page.key('Enter');
  await sleep(400);
  const got = { box: await box('thread'), sent: sends(from) };
  check('... and when he goes into the reply box with i: it is sent at once', got.sent.length === 1 && landsIn.thread(got.sent[0]) && !got.box.note, got);
}

// ---------- The page gives the cursor back to the box: he has not looked ----------
// Text that comes with no key while his keys are on a message goes into
// the box and the page puts the cursor there. That is not his press on
// the box or his key into it: the mark stays, and his first send is not
// sent.
const notSentOnce = /^Not sent: this box now replies to .+\. Press Enter again to send\.$/;
{
  await reset();
  await page.click(AREA.thread);
  await page.type('on it');
  const from = s.posts.length;
  slkMoves.thread();
  await settle();
  await page.key('Escape');
  await sleep(300);
  const left = await box('thread');
  await page.type('now');
  const typed = await box('thread');
  await page.key('Enter');
  await sleep(400);
  const first = { box: await box('thread'), sent: sends(from) };
  await page.key('Enter');
  await sleep(400);
  const second = { box: await box('thread'), sent: sends(from) };
  check('slk shows another thread while he types in the reply box; he leaves the box with Esc, and text that comes with no key goes into the box, the cursor with it: his first Enter is not sent and the box says where it would go, the second sends it there once',
    !left.cursor && typed.cursor && typed.text === 'now' && !first.sent.length && notSentOnce.test(first.box.note) && first.box.text === 'now' && second.sent.length === 1 && landsIn.thread(second.sent[0]) && second.sent[0].text === 'now', { left, typed, first, second });
}
// ---------- His own press changed where the box writes ----------
{
  await reset();
  await page.click(AREA.channel);
  await page.type('on it');
  const from = s.posts.length;
  // His click on #launches in the list: slk switches in a commit of his
  // request.
  const answer = state.answer;
  state.answer = (b) => (b.type === 'open-conversation'
    ? (Object.assign(state, { conv: 'C2', view: '' }), state.outcomes.push([b.id, 'done']), s.push('channel-head', 'channel', 'channel-box', 'list', 'outcomes', { by: b.id }), true)
    : answer(b));
  await page.click('#list .lrow[data-id="C2"]');
  await until(() => js("document.querySelector('#col-chan .msgs')?.dataset.thread === 'C2/'"), 3000);
  await settle();
  state.answer = answer;
  await page.click(AREA.channel);
  await page.type(' there');
  await page.key('Enter');
  await sleep(400);
  const got = { box: await box('channel'), sent: sends(from) };
  check('he switches to another conversation himself (a click in the list) and sends from its box: it is sent at once, no refusal', got.sent.length === 1 && landsIn.channel(got.sent[0]) && !got.box.note, got);
}
// A switch he asked for and stopped waiting for (Esc on "Opening…") is no
// longer his: he typed on in the box, and the late commit of that request
// gives the box another conversation under his cursor.
{
  await reset();
  await page.click(AREA.channel);
  await page.type('on it');
  const from = s.posts.length;
  s.splitSettle = true;
  state.slow = new Set(['open-conversation']);
  await page.click('#list .lrow[data-id="C2"]');
  await until(() => s.posts.slice(from).some((b) => b.type === 'open-conversation'), 3000);
  const asked = s.posts.slice(from).find((b) => b.type === 'open-conversation');
  await sleep(300);
  const waiting = await js("slk.chosen()?.waiting || ''");
  await page.key('Escape');
  await sleep(200);
  const gaveUp = await js("slk.chosen()?.waiting || ''");
  await page.click(AREA.channel);
  await page.type(' more');
  await sleep(200);
  const before = await box('channel');
  Object.assign(state, { conv: 'C2', view: '' });
  state.outcomes = state.outcomes.map(([id, st, ...r]) => (id === asked.id ? [id, 'done'] : [id, st, ...r]));
  s.push('channel-head', 'channel', 'channel-box', 'list', 'outcomes', { by: asked.id });
  await settle();
  await page.type('now');
  await page.key('Enter');
  await sleep(400);
  const first = { box: await box('channel'), sent: sends(from) };
  await page.key('Enter');
  await sleep(400);
  const second = { box: await box('channel'), sent: sends(from) };
  s.splitSettle = false;
  state.slow = null;
  check('he clicks another conversation, stops waiting for it (Esc) and types on in the channel\'s box; the switch comes late, under his cursor: his first Enter is not sent and the box says where it would go, the second sends it there once',
    !!waiting && !gaveUp && before.cursor && before.text === 'on it more' && !first.sent.length && /^Not sent: this box now sends to .+\. Press Enter again to send\.$/.test(first.box.note) && first.box.text === 'now' && second.sent.length === 1 && landsIn.channel(second.sent[0]) && second.sent[0].text === 'now', { waiting, gaveUp, before, first, second });
}
{
  await reset();
  await page.click(AREA.thread);
  await page.type('on it');
  const from = s.posts.length;
  // He leaves the page for slk's terminal and presses a key there, more
  // than a second after his last act here.
  await sleep(1300);
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() });
  await settle();
  await page.type('now');
  await page.key('Enter');
  await sleep(400);
  const got = { box: await box('thread'), sent: sends(from) };
  check('his key in slk\'s terminal, pressed after his last act here, shows another thread while his cursor is in the reply box; he types on and presses Enter: it is sent at once, no refusal (his own key changed it)', got.sent.length === 1 && landsIn.thread(got.sent[0]) && got.sent[0].text === 'now' && !got.box.note, got);
}
// A key in slk's terminal from before his last act here, whose change
// lands while he types: not proven his, so the first send is refused once
// as after slk's own change.
{
  await reset();
  await page.click(AREA.thread);
  await page.type('on it');
  const from = s.posts.length;
  state.th = 'other';
  s.push('head', 'thread', 'box', { by: 'terminal', keyAt: performance.now() - 5000 });
  await settle();
  await page.type('now');
  await page.key('Enter');
  await sleep(400);
  const first = { box: await box('thread'), sent: sends(from) };
  await page.key('Enter');
  await sleep(400);
  const second = { box: await box('thread'), sent: sends(from) };
  check('a key in slk\'s terminal from before his last act here shows another thread while he types in the reply box: his first Enter is not sent and the box says where it would go, text kept; the second sends it there once',
    !first.sent.length && /^Not sent: this box now replies to .+\. Press Enter again to send\.$/.test(first.box.note) && first.box.text === 'now' && second.sent.length === 1 && landsIn.thread(second.sent[0]) && second.sent[0].text === 'now', { first, second });
}

// ---------- A change that leaves the box writing where it did ----------
{
  await reset();
  await page.click(AREA.thread);
  await page.type('on it');
  const from = s.posts.length;
  Object.assign(state, { conv: 'C2', view: '' });
  s.push('channel-head', 'channel', 'channel-box', 'list');
  await settle();
  await page.key('Enter');
  await sleep(400);
  const got = { box: await box('thread'), sent: sends(from) };
  check('slk switches the conversation while he types in the reply box, whose thread stays: Enter sends at once, to that thread', got.sent.length === 1 && got.sent[0].type === 'reply' && got.sent[0].thread === P && !got.box.note, got);
}

// ---------- The Claude Code panel's box ----------
// The panel's box writes to the session of the thread shown
// (session.js). slk shows another thread, with a session of its own,
// while he types a prompt: his first Enter goes to no session.
if (t3) {
  await reset();
  state.session = true;
  s.push('session');
  await page.asReader("slk.pinned.view('thread')");
  await until(() => js('slk.session.reachable()'));
  const sessionPosts = (from) => s.posts.slice(from).filter((b) => /session/.test(b.type)).map((b) => ({ type: b.type, thread: b.thread || '', text: b.text }));
  const panel = () => js(`(() => { const f = document.getElementById('session-box'); return { text: f.value, cursor: document.activeElement === f, thread: document.querySelector('#thread > .msgs')?.dataset.thread || '', says: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|') }; })()`);
  await page.click('#session-box');
  await page.type('Fix the build on ');
  const from = s.posts.length;
  state.th = 'other';
  state.session = `C1/${OTHER}`;
  s.push('head', 'thread', 'box', 'session');
  await settle();
  // The panel's own rule keeps an Enter back for 400 ms after another
  // thread's words came into its box, and after a refusal gave words
  // back (session.js, primarySlkAt): each Enter comes after that, on the
  // page's clock.
  const past = async (ms) => {
    const t0 = await js('performance.now()');
    await until(() => js(`performance.now() - ${t0} > ${ms}`));
  };
  await past(450);
  const quiet = await panel();
  await page.type('main');
  await page.key('Enter');
  await sleep(300);
  const first = { panel: await panel(), sent: sessionPosts(from) };
  await past(450);
  await page.key('Enter');
  await sleep(400);
  const second = { panel: await panel(), sent: sessionPosts(from) };
  check('slk shows another thread, with a Claude Code session of its own, while he types in the panel\'s box: nothing is said and his cursor stays in the box; his first Enter sends that session nothing and the page says "Not sent: this box now writes to <where>. Press Enter again to send.", his words kept',
    quiet.cursor && quiet.thread === `C1/${OTHER}` && !quiet.says && !first.sent.length && /^Not sent: this box now writes to .+\. Press Enter again to send\.$/.test(first.panel.says) && first.panel.text === 'main', { quiet, first });
  check('... Enter again: his words go to the session of the thread shown, once',
    second.sent.length === 1 && second.sent[0].type === 'send-to-session' && second.sent[0].thread === OTHER && second.sent[0].text === 'main', second);
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate areas=hold-press
