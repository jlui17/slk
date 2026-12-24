// Moving between conversations and workspaces (moves.js, workspaces.js,
// channelmention.js): slk's keys a, A, Z, Ctrl+H, Ctrl+L, Ctrl+A and
// 1-9, a pasted Slack link in Jump (P opens it), a #channel mention's
// click and Enter (and the question before a join), the workspace switcher at the top of the list, and
// what each sends slk and shows when slk refuses. The stub plays slk with
// invented content: the list, channel and box parts start from
// fixture/merged/nothread, and a switch moves every part to the other
// workspace, as slk does.
//
//   node tools/pagetest/moves.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const ws = [
  ['T1', 'Tidewater Bikes', 'TB', false],
  ['T2', 'Harbor Loop Co-op', 'HL', false],
  ['T3', 'Pier Nine', 'PN', true],
];

// ---------- the stub slk ----------
const state = {
  team: 'T1',
  many: true, // signed in to the three workspaces, else to T1 only
  outcomes: [], // [id, state, reason]
  refuse: '', // the next action is refused with this reason
  hold: false, // the next action stays pending
};
const joinAsk = 'You are not in that channel. slk joins it only after you confirm.';
// A mention of a channel slk could not name when it drew the message.
const unnamedMsg = '<article class="msg" id="c-5.1"><time class="time" title="Today">9:53<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Also <button type="button" class="mention" data-channel="C8" data-name="">#C8</button>.</p></div></div></article>';
// A mention of a channel slk has no name for, under the label its author
// wrote: slk asks Slack what it is called when it is clicked.
const labelledMsg = '<article class="msg" id="c-5.2"><time class="time" title="Today">9:54<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Read <button type="button" class="mention" data-channel="C9" data-name="">#announcements</button>.</p></div></div></article>';
const mentionMsg = '<article class="msg" id="c-5.0"><time class="time" title="Today">9:52<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Notes are in <button type="button" class="mention" data-channel="C7" data-name="launch-retro">#announcements</button>, the plan in <button type="button" class="mention" data-channel="C2" data-name="launch-checklist">#launch-checklist</button>, the map in <a href="https://example.com/map" target="_blank" rel="noopener noreferrer">the map</a>.</p></div></div></article>';
const other = '<div class="msgs" data-team="T2" data-thread="C20/"><article class="msg" id="c-7.0"><time class="time" title="Today">10:02<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mara Quill</span></div><div class="body"><p>The dock schedule moved to Thursday.</p></div></div></article></div>';
const parts = {
  list: () => (state.team === 'T1' ? fx('list.html') : fx('list.html').replace('data-team="T1"', 'data-team="T2"').replace('Tidewater Bikes', 'Harbor Loop Co-op')),
  'channel-head': () => (state.team === 'T1' ? fx('channel-head.html') : '<div class="head-in" data-title="#dock-schedule"><span class="chan"><span class="hash">#</span>dock-schedule</span></div>'),
  channel: () => (state.team === 'T1' ? fx('channel.html').replace(/<\/div>$/, mentionMsg + unnamedMsg + labelledMsg + '</div>') : other),
  'channel-box': () => (state.team === 'T1' ? fx('channel-box.html') : '<div data-team="T2" data-thread="C20/" data-draft="" data-blocked="" data-placeholder="Message #dock-schedule"></div>'),
  head: () => fx('head.html'),
  thread: () => fx('thread.html'),
  box: () => fx('box.html'),
  links: () => fx('links.html'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  workspaces: () => (!state.many ? '' : '<div class="wss">' + ws.map(([id, name, ini, unread], i) => {
    const cur = id === state.team;
    const un = unread && !cur;
    return `<button type="button" class="wsrow${un ? ' unread' : ''}" tabindex="-1" data-team="${id}" data-key="${i + 1}"${cur ? ' aria-current="true"' : ''}><span class="ini" aria-hidden="true">${ini}</span><span class="nm">${esc(name)}</span>${un ? '<span class="dot" role="img" aria-label="unread"></span>' : ''}${cur ? '<span class="cur" role="img" aria-label="current"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg></span>' : ''}<kbd>${i + 1}</kbd></button>`;
  }).join('') + '</div>'),
  jump: () => '<i data-team="T1" data-gen="1" data-wait="300"></i>',
};
const all = Object.keys(parts);
const jumpAsks = []; // [q, remote]
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: all,
  action(b, res) {
    res.statusCode = 202;
    res.end();
    // Paging a column is not a move: answered, with no outcome.
    if (['jump-list', 'older', 'newer'].includes(b.type)) return;
    if (b.type === 'open-mentioned-channel' && b.mentioned === 'C8' && !b.join) {
      state.outcomes.push([b.id, 'refused', joinAsk]);
    } else if (b.type === 'open-mentioned-channel' && b.mentioned === 'C8' && !b.name) {
      // As slk does when it learned the name after drawing the mention
      // (gui.MentionNowKnown).
      state.outcomes.push([b.id, 'refused', 'slk now knows this channel as #field-notes. Ask again.']);
    } else if (b.type === 'open-mentioned-channel' && b.mentioned === 'C9' && !b.join) {
      // As slk does for a channel it has no name for: the open waits
      // while slk asks Slack what the channel is called, then is refused
      // with the name (gui.MentionJoinAskNamed), or fails when Slack
      // gives none. state.named settles it.
      const o = [b.id, 'pending', ''];
      state.outcomes.push(o);
      state.named = (st, why) => {
        o[1] = st;
        o[2] = why;
        s.push(...all);
      };
    } else if (b.type === 'open-mentioned-channel' && b.mentioned === 'C7' && !b.join && !state.refuse) {
      // As slk does: the user is not in #launch-retro, and a join needs
      // their yes (gui.MentionJoinAsk).
      state.outcomes.push([b.id, 'refused', joinAsk]);
    } else if (state.refuse) {
      state.outcomes.push([b.id, 'refused', state.refuse]);
      state.refuse = '';
    } else if (state.hold) {
      state.outcomes.push([b.id, 'pending', '']);
      state.hold = false;
    } else {
      state.outcomes.push([b.id, 'done', '']);
      if (b.type === 'switch-workspace') state.team = b.to;
    }
    setTimeout(() => s.push(...all), 30);
  },
  other(name, req, res) {
    if (!name.startsWith('jump?')) return false;
    jumpAsks.push([new URL(req.url, 'http://x').searchParams.get('q'), req.method === 'POST']);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ team: 'T1', rows: [] }));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
await sleep(500);
const settle = () => sleep(300);
const js = page.js;
const lastPost = () => s.posts.at(-1) || {};
const postsOf = (type) => s.posts.filter((p) => p.type === type);
const keyline = () => js("document.getElementById('hints').textContent");
const noteText = () => js("[...document.querySelectorAll('.move-note')].map((n) => n.textContent).join('')");

// ---------- the keys ----------
for (const [k, opts, want, what] of [
  ['a', {}, { type: 'walk-unread', step: 1 }, 'a asks slk for the next unread conversation'],
  ['A', {}, { type: 'walk-unread', step: -1 }, 'A asks for the previous unread conversation'],
  ['Z', {}, { type: 'walk-mentions', step: -1 }, 'Z asks for the previous conversation with a mention'],
  ['h', { ctrl: true }, { type: 'walk-history', step: -1 }, 'Ctrl+H asks slk to go back'],
  ['l', { ctrl: true }, { type: 'walk-history', step: 1 }, 'Ctrl+L asks slk to go forward'],
  ['a', { ctrl: true }, { type: 'toggle-activity' }, 'Ctrl+A asks slk to open or leave Activity'],
]) {
  const before = s.posts.length;
  await page.key(k, opts);
  await settle();
  const p = lastPost();
  check(what + ', naming the workspace and nothing else', s.posts.length === before + 1 && p.type === want.type && p.step === want.step
    && p.team === 'T1' && p.channel === '' && p.thread === '' && p.message === '', p);
}

state.refuse = 'No other unread channels.';
await page.key('a');
await settle();
check("slk's refusal shows under the conversation's header", await noteText() === 'No other unread channels.'
  && await js("document.querySelector('#chan-head ~ .move-note').textContent") === 'No other unread channels.'
  && await js("document.querySelector('#chan-head ~ .move-note').dataset.kind") === 'refused');
await page.shot('moves-note-1440.png');

// In the list the keys work too; in a box they are typed.
await page.key('h');
await settle();
let before = s.posts.length;
await page.key('a');
await settle();
check('with the keyboard in the list, a still asks slk', s.posts.length === before + 1 && lastPost().type === 'walk-unread');
await page.key('Escape');
await page.click('#col-chan textarea');
before = s.posts.length;
await page.key('a');
await page.key('Z');
await settle();
check('typed in a box, a and Z are text and ask slk nothing', !s.posts.slice(before).some((p) => p.type.startsWith('walk')), s.posts.slice(before).map((p) => p.type));
// The reader empties the box and leaves it (page.asReader).
await page.asReader("(document.activeElement.value = '', document.activeElement.dispatchEvent(new Event('input', { bubbles: true })), document.activeElement.blur())");
await settle();

// ---------- a pasted link in Jump ----------
const link = 'https://tidewater.slack.com/archives/C2/p1764927660000100';
await page.key('P');
await settle();
check('P opens Jump asking for a link', await js("!document.querySelector('.jump-shade').hidden && document.activeElement === document.querySelector('.jump-shade .jump-panel input')")
  && /Paste a link to a Slack message/.test(await js("document.querySelector('.jump-shade .jump-panel input').placeholder")));
const asksBefore = jumpAsks.length;
// A name typed first starts Jump's wait before it asks Slack; the link
// pasted over it inside that wait, and the list slk sends meanwhile,
// must not send the link.
await page.type('kio');
await js("document.querySelector('.jump-shade .jump-panel input').select()");
await page.type(link);
s.push('jump');
await sleep(700);
const J = () => js(`(() => { const p = document.querySelector('.jump-shade .jump-panel'); const shows = (el) => !!el && el.getClientRects().length > 0;
  return { link: shows(p.querySelector('.jump-link .jump-open')), rows: shows(p.querySelector('.jump-rows')), where: p.querySelector('.jump-link .why').textContent }; })()`);
const j = await J();
check('a pasted link shows one row that opens it, in place of the rows', j.link && !j.rows && j.where === 'tidewater', j);
check('Jump asks slk and Slack nothing about a link', !jumpAsks.slice(asksBefore).some(([q]) => q.includes('slack.com')), jumpAsks.slice(asksBefore));
check('the key line says Enter opens the link', /Open link/.test(await keyline()), await keyline());
await page.shot('moves-jump-link-1440.png');
await page.size(760, 900);
await page.shot('moves-jump-link-760.png');
state.refuse = 'slk is writing a message in the terminal. Send it or press Esc there first.';
await page.key('Enter');
await settle();
let p = lastPost();
check('Enter sends the link to slk as Open Slack link takes it', p.type === 'open-slack-link' && p.url === link && p.team === 'T1', p);
check("slk's refusal shows in Jump, which stays open", await js("document.querySelector('.jump-shade .jump-note').textContent") === state.outcomes.at(-1)[2]
  && await js("!document.querySelector('.jump-shade').hidden"));
await page.click('.jump-link .jump-open');
await settle();
check('a click on the row sends it too, and Jump closes once slk opened it', lastPost().type === 'open-slack-link' && await js("document.querySelector('.jump-shade').hidden"));
await page.key('Escape');
await page.key('p', { ctrl: true });
await settle();
// P1.5: beside the t3 look's pinned sidebar Jump lists pinned threads
// too, and its placeholder says so (jump.js).
check('Jump opened again is Jump: no link row, its own placeholder', await js("!document.querySelector('.jump-shade .jump-panel').classList.contains('has-link') && document.querySelector('.jump-shade .jump-panel input').placeholder === (slk.jumpPinned?.() ? 'Jump to a pinned thread, a channel or a person' : 'Jump to a channel or a person')"));
await page.type('launch');
await sleep(500);
check('a name typed is searched as before', jumpAsks.some(([q]) => q === 'launch'), jumpAsks);
await page.key('Escape');
await settle();

// ---------- a #channel mention ----------
await page.size(1440, 900);
const mentionPosts = () => s.posts.filter((x) => x.type === 'open-mentioned-channel');
const Q = () => js(`(() => { const q = document.querySelector('#c-5\\\\.0 .notice.ask-join'); return { shows: !!q, text: q?.querySelector('.txt').textContent || '',
  focus: document.activeElement?.className || '', keyline: document.getElementById('keyline').textContent }; })()`);
before = s.posts.length;
await page.click('#channel button.mention[data-channel="C2"]', { scroll: true });
await settle();
p = lastPost();
check('a click on #launch-checklist, a channel he is in, asks slk to open it, with no join, the mentioned channel apart from the message\'s conversation', s.posts.length === before + 1 && p.type === 'open-mentioned-channel'
  && p.mentioned === 'C2' && p.channel === 'C1' && p.join === false && p.team === 'T1' && p.thread === '' && p.message === '5.0', p);
check('... and nothing asks him anything', !(await Q()).shows, await Q());
before = mentionPosts().length;
await page.click('#channel button.mention[data-channel="C7"]', { scroll: true });
await settle();
let q = await Q();
check('a click on #announcements, a mention slk knows as #launch-retro and says he is not in, asks under the message, naming it by slk\'s name, Cancel focused', q.shows
  && q.text === 'You are not in #launch-retro. Join it and open it?' && q.focus === 'btn no' && /Cancel/.test(q.keyline), q);
check('... and only the open without a join went to slk', mentionPosts().slice(before).map((x) => x.join).join() === 'false', mentionPosts().slice(before));
const box = () => js(`(() => { const q = document.querySelector('#c-5\\\\.0 .notice.ask-join'); return q.getBoundingClientRect().bottom <= q.closest('.stream').getBoundingClientRect().bottom; })()`);
check('... whole in the column, not under its edge', await box());
await page.shot('moves-mention-join-1440.png');
await page.size(760, 900);
await page.shot('moves-mention-join-760.png');
await page.size(1440, 900);
await page.key('Enter');
await settle();
check('Enter on Cancel, the default, cancels: no join is sent', !(await Q()).shows && !mentionPosts().some((x) => x.join), mentionPosts());
await page.asReader("document.querySelector('#channel button.mention[data-channel=\"C7\"]').focus()");
await page.key('Enter');
await settle();
check('Enter on the mention asks the same, and opens no thread', (await Q()).shows && !s.posts.some((x) => x.type === 'open-thread'), s.posts.map((x) => x.type));
await page.key('Escape');
await settle();
check('Esc cancels: no join is sent', !(await Q()).shows && !mentionPosts().some((x) => x.join));
await page.click('#channel button.mention[data-channel="C7"]', { scroll: true });
await settle();
state.refuse = 'Slack did not let you join it (not_allowed).';
await page.click('#c-5\\.0 .notice.ask-join .yes');
await settle();
p = mentionPosts().at(-1);
check('Join sends the open with the join flag and the name the question showed', p.mentioned === 'C7' && p.join === true && p.name === 'launch-retro' && !(await Q()).shows, p);
check("slk's refusal of the join shows under the message", await js("document.querySelector('#c-5\\\\.0 .note')?.textContent") === state.outcomes.at(-1)[2]);
// A join moves the keys; its refusal, in its own commit with slk's place
// as it was, moved nothing: nothing holds.
check('... and, slk\'s place as it was, nothing holds', !(await js('slk.holding()')));
await page.asReader('document.activeElement.blur()');
// A mention slk could not name: the question says so; when slk has
// learned the name since, it refuses the join and says the name, and the
// next question names the channel and joins under that name.
const askText = () => js("document.querySelector('#c-5\\\\.1 .notice.ask-join .txt')?.textContent || ''");
await page.click('#channel button.mention[data-channel="C8"]', { scroll: true });
await settle();
const unnamed = await askText();
await page.click('#c-5\\.1 .notice.ask-join .yes');
await settle();
const said = await js("document.querySelector('#c-5\\\\.1 .note')?.textContent || ''");
const saidHeld = await js('slk.holding()');
await page.click('#channel button.mention[data-channel="C8"]', { scroll: true });
await settle();
const named = await askText();
await page.click('#c-5\\.1 .notice.ask-join .yes');
await settle();
p = mentionPosts().at(-1);
check('a join slk refuses because it now knows the name says the name, holding nothing, and the next question names it and joins under it', unnamed === 'You are not in this channel, and slk does not know its name. Join it and open it?'
  && said === 'slk now knows this channel as #field-notes. Ask again.' && !saidHeld && named === 'You are not in #field-notes. Join it and open it?' && p.mentioned === 'C8' && p.join && p.name === 'field-notes', { unnamed, said, saidHeld, named, p });
await page.asReader('document.activeElement.blur()');
// A labelled mention of a channel slk has no name for: slk asks Slack
// what it is called, the page says so while it waits, and the question
// names the channel by the name slk then says, never the label; Join
// carries that name. When Slack gives no name, slk's sentence shows and
// nothing is asked.
const L = () => js(`(() => { const m = document.getElementById('c-5.2'); return { note: m.querySelector(':scope > .main > .note')?.textContent || '', kind: m.querySelector(':scope > .main > .note')?.dataset.kind || '',
  ask: m.querySelector('.notice.ask-join .txt')?.textContent || '' }; })()`);
before = mentionPosts().length;
await page.click('#channel button.mention[data-channel="C9"]', { scroll: true });
await settle();
const waiting = await L();
check('a click on a labelled mention slk has no name for says slk is asking Slack, and asks him nothing yet', waiting.kind === 'busy' && waiting.note === 'Asking Slack what that channel is called…' && !waiting.ask
  && mentionPosts().slice(before).map((x) => `${x.mentioned} ${x.join} ${x.name}`).join() === 'C9 false ', { waiting, posts: mentionPosts().slice(before) });
await page.click('#channel button.mention[data-channel="C9"]', { scroll: true });
await settle();
const again = await js(`(() => { const ns = document.querySelectorAll('#c-5\\\\.2 > .main > .note'); return { notes: ns.length, text: ns[0]?.textContent || '', kind: ns[0]?.dataset.kind || '' }; })()`);
check('... and a second click while slk is still asking sends nothing more and leaves the one line', mentionPosts().length === before + 1 && again.notes === 1 && again.kind === 'busy'
  && again.text === 'Asking Slack what that channel is called…', { again, posts: mentionPosts().slice(before) });
state.named('refused', 'You are not in #roof-deck. slk joins it only after you confirm.');
await settle();
const askedNamed = await L();
check('... and once slk has Slack\'s name the question names the channel by it, not by the label, and the waiting words go', askedNamed.ask === 'You are not in #roof-deck. Join it and open it?' && !askedNamed.note, askedNamed);
await page.click('#c-5\\.2 .notice.ask-join .yes');
await settle();
p = mentionPosts().at(-1);
check('... and Join sends the open with the join flag and Slack\'s name', p.mentioned === 'C9' && p.join === true && p.name === 'roof-deck', p);
await page.asReader('document.activeElement.blur()');
await page.click('#channel button.mention[data-channel="C9"]', { scroll: true });
await settle();
state.named('failed', "Slack did not tell slk that channel's name (channel_not_found). Nothing was joined.");
await settle();
const noName = await L();
check('when Slack gives no name, slk\'s sentence shows under the message and nothing is asked', noName.note === "Slack did not tell slk that channel's name (channel_not_found). Nothing was joined." && noName.kind === 'failed' && !noName.ask
  && !(await js('slk.holding()')), noName);
await page.asReader('document.activeElement.blur()');
// Esc stops the page waiting for the open while slk still asks Slack:
// the same mention clicked again sends nothing more and leaves the one
// line.
before = mentionPosts().length;
await page.click('#channel button.mention[data-channel="C9"]', { scroll: true });
await settle();
await page.key('Escape');
await settle();
await page.click('#channel button.mention[data-channel="C9"]', { scroll: true });
await settle();
const afterEsc = await js(`(() => { const ns = document.querySelectorAll('#c-5\\\\.2 > .main > .note'); return { notes: ns.length, text: ns[0]?.textContent || '', kind: ns[0]?.dataset.kind || '' }; })()`);
check('after Esc stops the page waiting, a click on the same mention sends nothing more and leaves the one line', mentionPosts().length === before + 1 && afterEsc.notes === 1
  && afterEsc.kind === 'busy' && afterEsc.text === 'Asking Slack what that channel is called…', { afterEsc, posts: mentionPosts().slice(before) });
// He goes on to another mention and its question opens; Slack's name for
// the first then arrives. The open question is about its own channel
// still, in its words and in what Join sends, and the first mention's
// message says nothing was asked.
await page.click('#channel button.mention[data-channel="C7"]', { scroll: true });
await settle();
const otherAsk = await Q();
state.named('refused', 'You are not in #roof-deck. slk joins it only after you confirm.');
await settle();
const keptAsk = await Q();
const keptLabel = await js("document.querySelector('#c-5\\\\.0 .notice.ask-join')?.getAttribute('aria-label') || ''");
const lateName = await L();
const lateHeld = await js('slk.holding()');
state.refuse = 'Slack did not let you join it (not_allowed).';
await page.click('#c-5\\.0 .notice.ask-join .yes');
await settle();
p = mentionPosts().at(-1);
check('Slack\'s name for one mention, come after he opened the question on another, leaves that question naming its own channel, and its Join joins that one',
  otherAsk.shows && otherAsk.text === 'You are not in #launch-retro. Join it and open it?' && keptAsk.shows && keptAsk.text === otherAsk.text && keptLabel === otherAsk.text
  && p.mentioned === 'C7' && p.join === true && p.name === 'launch-retro', { otherAsk, keptAsk, keptLabel, p });
check('... and the first mention\'s message says nothing was asked, with no question under it and the waiting words gone',
  lateName.note === 'You went on before slk answered, so nothing was asked. Open the mention again to join it.' && !lateName.ask, lateName);
check('... and nothing holds: the late answer moved nothing', !lateHeld);
await page.asReader('document.activeElement.blur()');

// ---------- the workspace switcher ----------
const W = () => js(`(() => { const pick = document.querySelector('#list .ws .ws-pick'); const m = document.querySelector('.ws-menu');
  return { pick: !!pick, name: pick?.querySelector('.ws-nm').textContent, dot: !!pick && getComputedStyle(pick.querySelector('.dot')).display !== 'none',
    open: !m.hidden, rows: [...m.querySelectorAll('.wsrow')].map((r) => r.dataset.team + (r.hasAttribute('aria-current') ? '*' : '') + (r.classList.contains('unread') ? '!' : '')),
    at: m.querySelector('.wsrow.at')?.dataset.team, note: m.querySelector('.ws-note').textContent,
    top: Math.round(m.getBoundingClientRect().top), under: Math.round(document.querySelector('#list .ws').getBoundingClientRect().bottom) }; })()`);
let w = await W();
check('the workspace name is a button, still the name, with a dot for unread elsewhere', w.pick && w.name === 'Tidewater Bikes' && w.dot, w);
await page.click('#list .ws-pick');
await settle();
w = await W();
check('a click opens the menu under the name: every workspace, the current one marked, the unread one marked', w.open && w.rows.join() === 'T1*,T2,T3!' && w.top === w.under && w.at === 'T1', w);
check('the key line names the menu keys', /Switch/.test(await keyline()) && /Close/.test(await keyline()));
await page.shot('moves-workspaces-1440.png');
await page.size(760, 900);
await page.click('#list .ws-pick').catch(() => {});
await settle();
if (!(await W()).open) await page.click('#list .ws-pick');
await settle();
await page.shot('moves-workspaces-760.png');
await page.key('Escape');
await settle();
check('Esc closes it', !(await W()).open);
await page.size(1440, 900);
await page.click('#list .ws-pick');
await settle();
state.hold = true;
await page.key('ArrowDown');
await page.key('Enter');
await settle();
p = postsOf('switch-workspace').at(-1) || {};
check('↓ and Enter ask slk to switch to the next workspace, from the one the page shows', p.type === 'switch-workspace' && p.to === 'T2' && p.team === 'T1', p);
check('while slk switches the menu says so', (await W()).note === 'Switching…', await W());
await page.key('Escape');
await settle();

// Typed into the channel's box, then switched with 2: nothing carries.
await page.click('#col-chan textarea');
await page.type('a note for the kiosk team');
await page.asReader('document.activeElement.blur()');
await settle();
before = s.posts.length;
await page.key('2');
await sleep(600);
p = s.posts.slice(before).find((x) => x.type === 'switch-workspace');
check('2 switches to the second workspace from anywhere', p?.to === 'T2' && p.team === 'T1', s.posts.slice(before));
w = await W();
check('the page follows slk: the list, the switcher and the column show the other workspace', w.name === 'Harbor Loop Co-op' && w.dot
  && await js("document.querySelector('#chan-head').textContent").then((t) => t.includes('dock-schedule')), w);
check("the channel box does not carry the other workspace's text", await js("document.querySelector('#col-chan textarea').value") === '');
check('no message is selected in the new workspace', await js("!document.querySelector('#channel .msg.sel')"));
await page.click('#list .ws-pick');
await settle();
check('the menu marks the new workspace current', (await W()).rows.join() === 'T1,T2*,T3!', await W());
await page.key('Escape');

// All keys lists the moves, and the switch while there are workspaces to
// switch to.
await page.key('?');
await settle();
const allKeys = await js("document.querySelector('.allkeys .groups').textContent");
check('All keys lists every move', ['Go to next unread conversation', 'Go to previous unread conversation', 'Go to previous mention', 'Go back', 'Go forward', 'Open or leave Activity', 'Open a pasted Slack link', 'Switch workspace'].every((x) => allKeys.includes(x)), allKeys);
await page.key('Escape');

// With one workspace nothing new shows, and 1-9 ask nothing.
state.many = false;
s.push('workspaces');
await settle();
w = await W();
check('with one workspace the name is plain text again after the list draws', !w.pick || (s.push('list'), await settle(), !(await W()).pick), w);
await page.endHold(); // the list drawn again under his keys, if it moved them
before = s.posts.length;
await page.key('2');
await settle();
check('with one workspace 2 asks nothing', s.posts.length === before, s.posts.slice(before));
await page.key('?');
await settle();
check('and All keys does not list switching', !(await js("document.querySelector('.allkeys .groups').textContent")).includes('Switch workspace'));
await page.key('Escape');

check('the page threw nothing', page.scriptErrors().length === 0, page.scriptErrors());
done();
