// list: the channel list, the reader's status and presence, and people's
// cards, with slk gui serving and the page's requests made by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { elements, noElementOf, plain, served, shows, text } from './byhand.mjs';

const NAMES = {
  workspace: 'Kiosk <b onmouseover=alert(1)>bold</b> "q"',
  section: '<i>Sites</i> "out" & about',
  person: 'ben<i onclick=alert(2)>x</i>"',
  status: '<s>busy</s>"><script>alert(3)</script>',
  title: 'Fitter <u>u</u> "lead"',
  email: 'ben"><b>@kiosk.example',
};

// The kiosk with markup in every name the list and a card draw: the
// workspace's, a section's, a person's (in a direct message's row), a
// status's, a title's and an email.
const marked = () => {
  const data = kiosk();
  data.team.name = NAMES.workspace;
  data.users[1].slack = { profile: { display_name: NAMES.person, title: NAMES.title, email: NAMES.email, status_text: NAMES.status, status_emoji: ':wave:' } };
  data.channels.push({ id: 'D0BEN', name: 'ben', slack: { is_im: true, is_channel: false, user: 'U0BEN' }, messages: [{ from: 'ben', text: 'A direct word.' }] });
  data.channels[0].messages.push({ from: 'ben', text: 'Ask <@U0CLEO> about the keys.' });
  return data;
};
// Slack's sections with one of the reader's own, named with markup, that
// holds #launch.
const withSection = (w) =>
  w.slack.adjust('users.channelSections.list', (standard) => {
    const [channels, ...rest] = standard.channel_sections;
    const own = { ...channels, channel_section_id: 'L0SITES', name: NAMES.section, type: 'standard', next_channel_section_id: channels.channel_section_id, channel_ids_page: { channel_ids: ['C0LAUNCH'], count: 1 } };
    const left = channels.channel_ids_page.channel_ids.filter((id) => id !== 'C0LAUNCH');
    return { ...standard, channel_sections: [own, { ...channels, channel_ids_page: { channel_ids: left, count: left.length } }, ...rest], count: standard.count + 1 };
  });

behavior('list/escapes-slack-text', 'a workspace, a section, a conversation or a status whose name holds markup, such as a script tag or a quote mark, shows in the list as the characters typed; no element or attribute comes from it', async (t) => {
  const { r } = await served(t, { workspace: marked() }, withSection);
  const list = await until(async () => {
    const html = await r.part('list');
    return text(html).includes(NAMES.person) && html;
  }, 'the direct message\'s row in the list');
  const shown = text(list);
  for (const [what, name] of [['the workspace\'s name', NAMES.workspace], ['the section\'s name', NAMES.section], ['the conversation\'s name', NAMES.person]]) assert.ok(shown.includes(name), `${what} shows as the characters typed, ${name}: ${shown}`);
  const tags = elements(list, 'list');
  assert.ok(tags.some((el) => Object.values(el.attributes).includes(NAMES.status)), 'the status shows as the characters typed, as the label of its mark');
  noElementOf(list, 'list');
});

behavior('list/open-conversation-refused-unknown', 'an open-conversation naming another workspace, a conversation slk does not have, or no conversation opens nothing and is refused: "slk has switched to another workspace, so nothing was opened." or "slk has no such conversation in this workspace, so nothing was opened."', async (t) => {
  const { w, r, general, launch } = await served(t);
  const asked = w.slack.requests.length;
  const NO_SUCH = 'slk has no such conversation in this workspace, so nothing was opened.';
  for (const [what, fields, reason] of [
    ['another workspace', { channel: launch.id, team: 'T0ELSEWHERE' }, 'slk has switched to another workspace, so nothing was opened.'],
    ['a conversation slk does not have', { channel: 'C0NOSUCH' }, NO_SUCH],
    ['a person\'s id in a conversation\'s place', { channel: 'U0BEN' }, NO_SUCH],
    ['no conversation', {}, NO_SUCH],
  ]) {
    assert.equal(await r.refused({ type: 'open-conversation', ...fields }, `the open-conversation naming ${what}`), reason, `an open-conversation naming ${what} is refused with its reason`);
    assert.equal(await shows(r), general.id, `slk still shows #general after an open-conversation naming ${what}`);
  }
  await w.slack.sync();
  assert.deepEqual(w.slack.requests.slice(asked).map((q) => q.method), [], 'slk asked Slack for nothing');
});

// The rows of slk's status menu, as the page's presence part gives them.
const rows = async (r) => [...(await r.part('presence')).matchAll(/<button[^>]*data-kind="([^"]*)" data-label="([^"]*)"([^>]*)>/g)].map(([, kind, label, more]) => ({ kind, label: plain(label), current: more.includes('aria-current') }));
const row = async (r, find) => {
  const all = await rows(r);
  const found = all.find(find);
  if (!found) throw new Error(`slk's status menu has no such row. Its rows: ${all.map((x) => `${x.kind} "${x.label}"`).join(', ')}`);
  return found;
};
// What slk asked Slack that changes presence, do not disturb or status,
// from request number `from` on: "<method> <the fields that say what>".
const CHANGES = { 'users.setPresence': ['presence'], 'dnd.setSnooze': ['num_minutes'], 'dnd.endSnooze': [], 'dnd.endDnd': [], 'users.profile.set': ['profile'] };
const changes = (w, from) => w.slack.requests.slice(from).filter((q) => q.method in CHANGES).map((q) => [q.method, ...CHANGES[q.method].map((f) => q.fields[f])].join(' '));
// The status a users.profile.set asked for.
const statusSet = (change) => JSON.parse(change.slice('users.profile.set '.length));
const now = () => Math.floor(Date.now() / 1000);

// menu is slk gui with its status menu opened from the page, so that slk
// has asked Slack for the statuses used lately.
async function menu(t, recent = []) {
  const s = await served(t, undefined, (w) => w.slack.answer('users.customStatus.list', () => ({ ok: true, statuses: recent })));
  await s.r.act({ type: 'presence-open' });
  await s.w.slack.until(() => s.w.slack.sent('users.customStatus.list').length, 'slk asking Slack for the statuses used lately, the menu opening');
  await s.w.slack.sync();
  s.from = s.w.slack.requests.length;
  // chosen posts the page's choice of a row and answers what slk asked
  // Slack for it; choose holds that to one change, and answers it.
  s.chosen = async (chosen, more = {}) => {
    const before = changes(s.w, s.from).length;
    const id = await s.r.act({ type: 'presence', kind: chosen.kind, label: chosen.label, ...more });
    const o = await s.r.settled(id, `the outcome of choosing "${chosen.label}"`);
    assert.equal(o.state, 'done', `choosing "${chosen.label}" is done: ${o.reason}`);
    await s.w.slack.sync();
    return changes(s.w, s.from).slice(before);
  };
  s.choose = async (chosen, more) => {
    const made = await s.chosen(chosen, more);
    assert.equal(made.length, 1, `choosing "${chosen.label}" sent Slack one request: ${made.join(', ')}`);
    return made[0];
  };
  return s;
}

behavior('list/presence-choice-acts-as-the-terminal', 'a presence action naming a row of slk\'s menu by its kind, its label and, for a snooze, its minutes sends Slack the request that row sends: users.setPresence for Active and Away, dnd.setSnooze for a snooze, dnd.endSnooze and then dnd.endDnd to turn do not disturb off, users.profile.set for a preset, a recent status or a clear', async (t) => {
  const s = await menu(t, [{ text: 'At the dock', emoji: ':anchor:', date_created: now() - 3600, date_expire: 0 }]);
  const { w, r } = s;

  assert.equal(await s.choose(await row(r, (x) => x.kind === 'away')), 'users.setPresence away', 'Away');
  await until(async () => (await row(r, (x) => x.kind === 'away')).current, 'Away as the current row once Slack says so');
  assert.equal(await s.choose(await row(r, (x) => x.kind === 'active')), 'users.setPresence auto', 'Active');

  // A snooze, and turning it off.
  assert.equal(await s.choose(await row(r, (x) => x.label === 'Snooze for 20 minutes'), { minutes: 20 }), 'dnd.setSnooze 20', 'a snooze of 20 minutes');
  const off = await until(async () => (await rows(r)).find((x) => /resume|turn off|end/i.test(x.label) && x.kind !== 'snooze'), 'a row that turns do not disturb off, once snoozed');
  // That row ends a snooze and a do-not-disturb schedule alike: two
  // requests, the second after the first is answered.
  const before = changes(w, s.from).length;
  await s.chosen(off);
  await w.slack.until(() => changes(w, s.from).length >= before + 2, 'slk asking Slack to end the snooze and then the schedule');
  await w.slack.sync();
  assert.deepEqual(changes(w, s.from).slice(before), ['dnd.endSnooze', 'dnd.endDnd'], 'turning do not disturb off sends dnd.endSnooze, then dnd.endDnd, and nothing else');
  await until(async () => !(await rows(r)).some((x) => x.label === off.label), 'the row that turns do not disturb off gone, once it is off');
  await w.slack.sync();
  s.from = w.slack.requests.length;

  // A preset, a recent status, and a clear.
  const preset = statusSet(await s.choose(await row(r, (x) => x.label === 'Working from home')));
  assert.deepEqual([preset.status_text, preset.status_emoji], ['Working from home', ':house:'], 'the preset\'s text and emoji');
  const recent = statusSet(await s.choose(await row(r, (x) => x.label.includes('At the dock'))));
  assert.deepEqual([recent.status_text, recent.status_emoji, recent.status_expiration], ['At the dock', ':anchor:', 0], 'the recent status\'s text and emoji, never clearing');
  const clear = await until(async () => (await rows(r)).find((x) => /clear/i.test(x.label)), 'a row that clears the status, once Slack says it is set');
  const cleared = statusSet(await s.choose(clear));
  assert.deepEqual([cleared.status_text, cleared.status_emoji], ['', ''], 'the clear sets no text and no emoji');
});

behavior('list/presence-stale-row-refused', 'a presence action for a row slk\'s menu does not hold now (a snooze that ended, a status that was cleared, a recent status Slack dropped, or one row\'s kind under another row\'s label) changes nothing and is refused: "That choice is no longer in slk\'s status menu, so nothing was changed. The menu shows what it offers now."; a page showing another workspace is refused with "slk has switched to another workspace, so nothing was done."', async (t) => {
  const STALE = 'That choice is no longer in slk\'s status menu, so nothing was changed. The menu shows what it offers now.';
  const s = await menu(t);
  const { w, r } = s;
  const all = await rows(r);
  const away = all.find((x) => x.kind === 'away');
  const active = all.find((x) => x.kind === 'active');
  const snooze = all.find((x) => x.label === 'Snooze for 20 minutes');
  for (const [what, fields, reason] of [
    ['one row\'s kind under another row\'s label', { kind: away.kind, label: active.label }, STALE],
    ['a row\'s kind under a label slk never showed', { kind: away.kind, label: 'Set yourself as away' }, STALE],
    ['a snooze\'s label under the kind of Away', { kind: away.kind, label: snooze.label, minutes: 20 }, STALE],
    ['a recent status Slack dropped', { kind: 'recent', label: 'At the dock' }, STALE],
    ['a status to clear when none is set', { kind: 'clear', label: 'Clear status' }, STALE],
    ['a snooze to end when none runs', { kind: 'end-snooze', label: 'Resume notifications' }, STALE],
    ['a kind slk has none of', { kind: 'no-such-kind', label: away.label }, STALE],
    ['no kind and no label', { kind: '', label: '' }, STALE],
    ['a row of the menu, from a page showing another workspace', { kind: away.kind, label: away.label, team: 'T0ELSEWHERE' }, 'slk has switched to another workspace, so nothing was done.'],
  ]) assert.equal(await r.refused({ type: 'presence', ...fields }, `the presence action for ${what}`), reason, `a presence action for ${what} is refused with its reason`);
  await stays(async () => {
    await w.slack.sync();
    return changes(w, s.from).length === 0;
  }, 'no request to Slack that changes presence, do not disturb or status', 1000);
  // The row as the menu holds it goes through.
  assert.equal(await s.choose(away), 'users.setPresence away', 'the row as slk\'s menu holds it is taken');
});

behavior('list/set-status-acts-as-the-dialog', 'a set-status with a text, an emoji and a clear-after choice sends Slack the users.profile.set the terminal\'s status dialog would send for the same three, with the end time worked out when slk acts', async (t) => {
  const s = await menu(t);
  const { w, r } = s;
  const choices = [...(await r.part('presence')).matchAll(/<i data-i="(\d+)">([^<]*)<\/i>/g)].map(([, i, words]) => [Number(i), plain(words)]);
  const index = (words) => choices.find(([, w_]) => w_ === words)?.[0];
  assert.ok(index('Don\'t clear') !== undefined && index('30 minutes') !== undefined && index('1 hour') !== undefined, `the form's choices of when a status clears: ${JSON.stringify(choices)}`);
  const set = async (fields) => {
    const before = changes(w, s.from).length;
    const at = now();
    const id = await r.act({ type: 'set-status', ...fields });
    const o = await r.settled(id, 'the outcome of the set-status');
    assert.equal(o.state, 'done', `the set-status is done: ${o.reason}`);
    await w.slack.sync();
    const made = changes(w, s.from).slice(before);
    assert.equal(made.length, 1, `one request to Slack for the set-status: ${made.join(', ')}`);
    return { ...statusSet(made[0]), at, by: now() };
  };
  const never = await set({ text: 'On site', emoji: 'hammer', clear: index('Don\'t clear') });
  assert.deepEqual([never.status_text, never.status_emoji, never.status_expiration], ['On site', ':hammer:', 0], 'a status that does not clear: its text, its emoji in colons, and no end time');
  for (const [words, seconds] of [['30 minutes', 1800], ['1 hour', 3600]]) {
    const timed = await set({ text: 'At the dock', emoji: 'anchor', clear: index(words) });
    assert.deepEqual([timed.status_text, timed.status_emoji], ['At the dock', ':anchor:'], `clearing after ${words}: the text and the emoji`);
    assert.ok(timed.status_expiration >= timed.at + seconds - 1 && timed.status_expiration <= timed.by + seconds + 1, `clearing after ${words}: the end time is ${seconds} s after slk acted (${timed.status_expiration}, asked between ${timed.at} and ${timed.by})`);
  }
  const bare = await set({ text: 'No emoji here', emoji: '', clear: index('Don\'t clear') });
  assert.equal(bare.status_text, 'No emoji here', 'a status with a text alone');
});

// card reads the page's profile part: the person it is for, and its words.
const card = async (r) => {
  const html = await r.part('profile');
  return { user: html.match(/data-user="([^"]*)"/)?.[1] || '', words: text(html), html };
};

behavior('list/profile-only-for-a-person-the-message-shows', 'a profile action shows a card only when the person is the message\'s author or one the message mentions as drawn; otherwise it is refused: "That message does not mention that person, so slk shows no profile.", the sentence of a message that is gone, and the workspace sentence ending "so nothing was sent." when the page is behind', async (t) => {
  const { w, r, general } = await served(t, { workspace: marked() });
  await until(async () => text(await r.part('channel')).includes('about the keys'), 'the newest message on the page');
  const [mentions, plainOne] = [w.workspace.history('general')[0], w.workspace.history('general').find((m) => m.text === 'The kiosk screens arrive on Thursday.')];
  const ask = (message, user, more = {}) => ({ type: 'profile', channel: general.id, message: message.ts, user, ...more });
  const NOT_MENTIONED = 'That message does not mention that person, so slk shows no profile.';

  for (const [what, fields, reason] of [
    ['someone the message neither is by nor mentions', ask(mentions, 'U0ANA'), NOT_MENTIONED],
    ['someone another message mentions', ask(plainOne, 'U0CLEO'), NOT_MENTIONED],
    ['someone slk does not know', ask(mentions, 'U0NOBODY'), NOT_MENTIONED],
    ['a message that is gone', ask({ ts: '1.000100' }, 'U0BEN'), 'That message is no longer in the conversation, so nothing was sent.'],
    ['a message in a conversation slk does not show', { ...ask(mentions, 'U0BEN'), channel: 'C0LAUNCH' }, 'This conversation is no longer open in slk, so nothing was sent.'],
    ['a page that is behind, in another workspace', ask(mentions, 'U0BEN', { team: 'T0ELSEWHERE' }), 'slk has switched to another workspace, so nothing was sent.'],
  ]) {
    assert.equal(await r.refused(fields, `the profile action for ${what}`), reason, `a profile action for ${what} is refused with its reason`);
    assert.equal((await card(r)).user, '', `no card is sent for ${what}`);
  }

  // The author, named or not, and one the message mentions.
  for (const [what, asked, user, name] of [['the message\'s author', 'U0BEN', 'U0BEN', NAMES.person], ['one the message mentions', 'U0CLEO', 'U0CLEO', 'cleo'], ['nobody, which is the message\'s author', '', 'U0BEN', NAMES.person]]) {
    const id = await r.act(ask(mentions, asked));
    assert.equal((await r.settled(id)).state, 'done', `a profile action for ${what} is taken`);
    const shown = await until(async () => {
      const c = await card(r);
      return c.user === user && c;
    }, `the card of ${what}`);
    assert.ok(shown.words.includes(name), `the card names ${what}: ${shown.words}`);
  }
});

behavior('list/profile-email-only-on-the-card', 'a person\'s email reaches the page on the card and nowhere else: no outcome text, no other part and no line slk gui prints holds it, also after it was copied', async (t) => {
  const data = marked();
  const EMAIL = 'ben.okafor@kiosk.example';
  data.users[1].slack.profile.email = EMAIL;
  const { w, r, app, general } = await served(t, { workspace: data });
  await until(async () => text(await r.part('channel')).includes('about the keys'), 'the newest message on the page');
  const newest = w.workspace.history('general')[0];
  const id = await r.act({ type: 'profile', channel: general.id, message: newest.ts, user: 'U0BEN' });
  await r.settled(id);
  await until(async () => {
    const c = await card(r);
    return c.user === 'U0BEN' && c.words.includes(EMAIL);
  }, 'ben\'s card, with his email');

  // The reader copies it, and asks for what slk refuses.
  const copy = await r.settled(await r.act({ type: 'copy-profile', user: 'U0BEN', what: 'email' }), 'the outcome of copying the email');
  assert.notEqual(copy.state, 'refused', `copying the email of the card slk shows is not refused: ${copy.reason}`);
  await r.refused({ type: 'copy-profile', user: 'U0CLEO', what: 'email' }, 'copying the email of a card slk does not show');
  await r.refused({ type: 'profile', channel: general.id, message: newest.ts, user: 'U0ANA' }, 'a profile the message does not show');

  const { parts } = await r.snapshot();
  for (const [name, html] of Object.entries(parts)) if (name !== 'profile') assert.ok(!html.includes(EMAIL) && !html.includes('kiosk.example'), `the ${name} part holds the email: ${text(html).slice(0, 300)}`);
  assert.ok(!(await app.log()).includes('kiosk.example'), 'nothing slk gui printed holds the email');
  const debug = await w.exec(['sh', '-c', `grep -rl "kiosk.example" ${w.paths.work} ${w.paths.home} 2>/dev/null || true`]);
  assert.equal(debug.stdout.trim(), '', 'no file slk wrote beside its data holds the email');
});

behavior('list/profile-escapes', 'a person\'s name, title, status or email that holds markup shows as typed on the card and in a row of the New message picker, and no element or attribute comes from it', async (t) => {
  const { w, r, general } = await served(t, { workspace: marked() });
  await until(async () => text(await r.part('channel')).includes('about the keys'), 'the newest message on the page');
  const id = await r.act({ type: 'profile', channel: general.id, message: w.workspace.history('general')[0].ts, user: 'U0BEN' });
  await r.settled(id);
  const shown = await until(async () => {
    const c = await card(r);
    return c.user === 'U0BEN' && !c.words.includes('Loading profile') && c;
  }, 'ben\'s card, filled from Slack');
  for (const [what, words] of [['the name', NAMES.person], ['the title', NAMES.title], ['the status', NAMES.status], ['the email', NAMES.email]]) assert.ok(shown.words.includes(words), `${what} shows on the card as typed, ${words}: ${shown.words}`);
  noElementOf(shown.html, 'profile');
  assert.equal(elements(shown.html, 'profile').find((el) => 'data-name' in el.attributes)?.attributes['data-name'], NAMES.person, 'the card\'s own name for the person is the name as typed');

  // A row of the New message picker.
  await r.settled(await r.act({ type: 'people-list' }));
  const people = await until(async () => {
    const got = await r.get('/people?q=ben');
    return got.status === 200 && JSON.parse(got.body);
  }, 'the people the picker lists for "ben"');
  const ben = people.rows.find((p) => p.id === 'U0BEN');
  assert.ok(ben, `ben is among the people: ${JSON.stringify(people.rows.map((p) => p.id))}`);
  assert.equal(ben.name, NAMES.person, 'the row\'s name is the name as typed');
  assert.ok(text(ben.html).includes(NAMES.person), `the row shows the name as typed: ${text(ben.html)}`);
  noElementOf(ben.html, 'people row');
});
