// Message shortcuts: the box `.` opens on a message, running one, and
// what becomes of the modal the app answers with.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { boxEdges, formRows, modalView, own, relayInGeneral, runShortcut, section, statusBar, ticket, viewOpened, RELAY } from './relay.mjs';

const box = (screen) => formRows(screen);
const boxSays = (text) => (screen) => box(screen).some((row) => row.includes(text));
const listed = (screen) => box(screen).some((row) => /^▌ File a ticket\s+Relay$/.test(row));
const runs = (w) => w.slack.sent('apps.actions.v2.execute');
const closes = (w) => w.slack.sent('views.close');
const form = (screen) => box(screen).some((row) => /› Title/.test(row));
const normal = (screen) => /^\s*NORMAL\b/.test(statusBar(screen)) && box(screen).length === 0;

behavior('tui-apps/shortcuts-menu-opens', '. on a selected message opens the box "Message actions" in mode SHORTCUTS; the first time it says "Loading shortcuts…" and Slack gets one apps.actions.list, then it lists the message shortcuts, each with its app\'s name, the first marked; later in the session . shows the list at once and asks Slack nothing', async (t) => {
  const { w, tui, held } = await relayInGeneral(t);
  let answer;
  const kept = new Promise((resolve) => (answer = resolve));
  await w.slack.answer('apps.actions.list', async () => { await kept; return { ok: true, app_actions: held.shortcuts }; });
  const lists = () => w.slack.sent('apps.actions.list');

  await tui.keys('.');
  const loading = await tui.until(boxSays('Loading shortcuts…'), 'the box saying "Loading shortcuts…" while Slack has not answered');
  assert.ok(boxSays('Message actions')(loading), 'the box is titled "Message actions"');
  assert.match(statusBar(loading), /^\s*SHORTCUTS\b/, 'the status bar\'s mode reads SHORTCUTS');
  answer();
  const list = await tui.until(listed, 'the list of shortcuts, with "File a ticket   Relay" marked');
  assert.ok(box(list).some((row) => /^\s*Save as note\s+Notes$/.test(row)), 'each shortcut has its app\'s name beside it');
  assert.ok(!boxSays('Open Relay')(list), 'a shortcut that is not a message\'s (global_action) is not listed');
  assert.equal(lists().length, 1, 'one apps.actions.list');

  await tui.keys('Escape');
  await tui.until(normal, 'the box closed');
  await tui.keys('.');
  await tui.until(listed, 'the list again on a second .');
  await stays(() => lists().length === 1, 'no second apps.actions.list in the session', 1500);
});

behavior('tui-apps/shortcuts-menu-states', 'the shortcuts box says "Could not load shortcuts" when Slack\'s answer fails and "No app shortcuts in this workspace" when there is none; a failure is not kept: the next . asks Slack again', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  let fail = true;
  await w.slack.answer('apps.actions.list', () => (fail ? { ok: false, error: 'internal_error' } : { ok: true, app_actions: [] }));
  await tui.keys('.');
  await tui.until(boxSays('Could not load shortcuts'), 'the box saying "Could not load shortcuts"');
  await tui.keys('Escape');
  await tui.until(normal, 'the box closed');

  fail = false;
  await tui.keys('.');
  await tui.until(boxSays('No app shortcuts in this workspace'), 'the box saying "No app shortcuts in this workspace", asked again after the failure');
  assert.equal(w.slack.sent('apps.actions.list').length, 2, 'Slack was asked a second time');
});

behavior('tui-apps/shortcuts-menu-keys-and-scroll', 'in the shortcuts box j, k, Down and Up move the mark and stop at the ends, and Esc closes it; a list longer than the box scrolls to keep the marked row in view and the title shows the rows in view ("N–M of 40"); every row of the box is as wide as the box', async (t) => {
  const many = [{ app_id: RELAY.app, app_name: 'Relay', actions: Array.from({ length: 40 }, (_, i) => ({ action_id: String(300 + i), name: `Shortcut ${String(i + 1).padStart(2, '0')}`, description: '', type: 'message_action' })) }];
  const { tui } = await relayInGeneral(t, { shortcuts: many });
  const marked = (screen) => /^▌ Shortcut (\d\d)/.exec(box(screen).find((row) => row.startsWith('▌')) || '')?.[1];
  const inView = (screen) => box(screen).map((row) => /Shortcut (\d\d)/.exec(row)?.[1]).filter(Boolean).map(Number);
  const title = (screen) => /(\d+)–(\d+) of 40/.exec(box(screen).join('\n'))?.slice(1).map(Number);

  await tui.keys('.');
  const first = await tui.until((s) => marked(s) === '01', 'the list with its first row marked');
  assert.ok(inView(first).length <= 20, 'at most twenty rows of the list show');
  await tui.keys('k', 'Up');
  await tui.keys('j');
  const second = await tui.until((s) => marked(s) === '02', 'the mark on the second row after k and Up at the top, then j: it stopped at the first row');
  assert.equal(inView(second)[0], 1, 'the list has not scrolled yet');
  await tui.keys('Down');
  await tui.until((s) => marked(s) === '03', 'the mark on the third row after Down');

  await tui.keys(...Array(28).fill('j'));
  const deep = await tui.until((s) => marked(s) === '31', 'the mark on row 31 after 28 more j');
  assert.ok(inView(deep).includes(31), 'the list scrolled to keep the marked row in view');
  assert.deepEqual(title(deep), [inView(deep)[0], inView(deep).at(-1)], 'the title shows the rows in view, "N–M of 40"');
  const edges = boxEdges(deep);
  assert.ok(edges.length > 3 && edges.every(([left, right]) => left === edges[0][0] && right === edges[0][1]), 'every row of the box is as wide as the box');

  await tui.keys(...Array(15).fill('j'));
  await tui.until((s) => marked(s) === '40', 'the mark on the last row');
  await tui.keys('j', 'j', 'k');
  await tui.until((s) => marked(s) === '39', 'the mark on row 39 after j twice at the end, then k: it stopped at the last row');
  await tui.keys('Escape');
  await tui.until(normal, 'the box closed by Esc, in normal mode');
});

behavior('tui-apps/shortcut-run', 'Enter on a shortcut sends Slack one apps.actions.v2.execute with action_id, app_id, client_token (web-<milliseconds>) and context, the conversation and time of the message the box was opened on (a reply\'s own, in the thread panel); the box says "Waiting for <app>…"', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const general = w.workspace.channel('C0GENERAL');
  const [, parent, reminder] = general.messages.filter((m) => !m.thread_ts || m.thread_ts === m.ts);
  const run = await runShortcut(w, tui);
  await tui.until(boxSays('Waiting for Relay…'), 'the box saying "Waiting for Relay…"');
  const fields = own(run);
  assert.deepEqual(Object.keys(fields).sort(), ['action_id', 'app_id', 'client_token', 'context'], 'the fields of the run');
  assert.deepEqual([fields.action_id, fields.app_id], ['111', RELAY.app], 'action_id and app_id are the shortcut\'s');
  assert.match(fields.client_token, /^web-\d{13}$/, 'client_token is web-<milliseconds>');
  assert.deepEqual(JSON.parse(fields.context), { channel_id: 'C0GENERAL', message_ts: reminder.ts }, 'context names the conversation and the time of the selected message');
  await stays(() => runs(w).length === 1, 'one apps.actions.v2.execute for the run', 1000);

  // A reply, selected in the thread panel.
  await tui.keys('Escape');
  await tui.until(normal, 'the box closed');
  await tui.keys('k', 'Enter');
  await tui.until((s) => s.includes('I will bring the mounting kit.'), 'the thread with its replies');
  // In the thread's panel the parent is selected first: j selects the first reply.
  await tui.keys('j');
  const again = await runShortcut(w, tui);
  const replies = general.messages.filter((m) => m.thread_ts === parent.ts && m.ts !== parent.ts).map((m) => m.ts);
  const context = JSON.parse(again.fields.context);
  assert.equal(context.channel_id, 'C0GENERAL');
  assert.equal(context.message_ts, replies[0], 'for a reply selected in the thread panel, context names the reply\'s own time');
});

behavior('tui-apps/shortcut-form-claimed-by-token', 'a view_opened opens as a waiting run\'s form only when its client_token is the run\'s: a modal with another token does not open and the box keeps waiting', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const run = await runShortcut(w, tui);
  await tui.until(boxSays('Waiting for Relay…'), 'the box saying "Waiting for Relay…"');

  await w.slack.send(viewOpened(modalView(w, [section('Not what you ran')], { id: 'V0OTHER', title: 'Someone else\'s' }), 'web-1700000000000'));
  await stays(async () => { const s = await tui.screen(); return boxSays('Waiting for Relay…')(s) && !boxSays('Not what you ran')(s); }, 'the box still waiting, with no form, after a modal with another token', 2000);

  await w.slack.send(viewOpened(ticket(w), run.fields.client_token));
  await tui.until(form, 'the form of the modal that carries the run\'s token');
});

behavior('tui-apps/shortcut-run-fails', 'when Slack refuses a shortcut\'s run the box closes and a toast says "<shortcut> failed: <Slack\'s error code>", or "<shortcut> failed: refused" when Slack gives no code', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  await w.slack.answer('apps.actions.v2.execute', () => ({ ok: false, error: 'not_in_channel' }));
  await runShortcut(w, tui);
  const refused = await tui.until((s) => statusBar(s).includes('File a ticket failed: not_in_channel'), 'the toast "File a ticket failed: not_in_channel"');
  assert.equal(box(refused).length, 0, 'the box is closed');

  await w.slack.answer('apps.actions.v2.execute', () => ({ ok: false }));
  await runShortcut(w, tui);
  await tui.until((s) => statusBar(s).includes('File a ticket failed: refused'), 'the toast "File a ticket failed: refused" when Slack gives no code');
});

behavior('tui-apps/shortcut-no-form-in-ten-seconds', 'when no form has come ten seconds after a shortcut\'s run the box closes and a toast says "<app> did not open a form"; a form that did open is not closed when the ten seconds end', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  await runShortcut(w, tui);
  await stays(async () => boxSays('Waiting for Relay…')(await tui.screen()), 'the box waiting through the first eight seconds', 8000);
  const gaveUp = await tui.until((s) => statusBar(s).includes('Relay did not open a form'), 'the toast "Relay did not open a form" once ten seconds passed');
  assert.equal(box(gaveUp).length, 0, 'the box is closed');

  const run = await runShortcut(w, tui);
  await w.slack.send(viewOpened(ticket(w), run.fields.client_token));
  await tui.until(form, 'the form');
  await stays(async () => form(await tui.screen()), 'the form open through the twelve seconds after its run', 12000);
});

behavior('tui-apps/shortcut-late-modal-closed', 'a modal that arrives for a run slk gave up on (Esc while it waited, or Slack refused it) is not drawn, and Slack gets one views.close with view_id, root_view_id and a new client_token; the same modal arriving again sends nothing more', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const run = await runShortcut(w, tui);
  await tui.until(boxSays('Waiting for Relay…'), 'the box saying "Waiting for Relay…"');
  await tui.keys('Escape');
  await tui.until(normal, 'the box closed by Esc');

  const late = ticket(w);
  await w.slack.send(viewOpened(late, run.fields.client_token));
  await w.slack.until(() => closes(w).length === 1, 'a views.close for the modal of the run Esc gave up');
  const close = own(closes(w)[0]);
  assert.deepEqual(Object.keys(close).sort(), ['client_token', 'root_view_id', 'view_id'], 'the fields of the close');
  assert.deepEqual([close.view_id, close.root_view_id], [late.id, late.root_view_id]);
  assert.match(close.client_token, /^web-\d{13}$/);
  assert.notEqual(close.client_token, run.fields.client_token, 'the close has a client_token of its own');
  await w.slack.send(viewOpened(late, run.fields.client_token));
  await stays(async () => closes(w).length === 1 && normal(await tui.screen()), 'no form and no second views.close when the same modal arrives again', 2000);

  // A run Slack refused.
  await w.slack.answer('apps.actions.v2.execute', () => ({ ok: false, error: 'not_in_channel' }));
  const refused = await runShortcut(w, tui);
  await tui.until((s) => statusBar(s).includes('File a ticket failed: not_in_channel'), 'the refusal\'s toast');
  await w.slack.send(viewOpened(ticket(w, { id: 'V0TICKET2' }), refused.fields.client_token));
  await w.slack.until(() => closes(w).length === 2, 'a views.close for the modal of the run Slack refused');
  assert.equal(closes(w)[1].fields.view_id, 'V0TICKET2');
  assert.ok(normal(await tui.screen()), 'and no form');
});

behavior('tui-apps/unasked-modal-toast', 'a modal nothing in slk asked for opens nothing, and a toast says "<title> opened a dialog slk can\'t show yet", or "This command opened a dialog slk can\'t show yet" when the modal has no title', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  await w.slack.send(viewOpened(modalView(w, [section('Set a reminder')], { id: 'V0REMIND', title: 'Remind me' }), 'web-1700000000001'));
  const said = await tui.until((s) => statusBar(s).includes('Remind me opened a dialog slk can\'t show yet'), 'the toast "Remind me opened a dialog slk can\'t show yet"');
  assert.equal(box(said).length, 0, 'nothing opens');

  await w.slack.send(viewOpened(modalView(w, [section('Set a reminder')], { id: 'V0REMIND2', title: null }), 'web-1700000000002'));
  await tui.until((s) => statusBar(s).includes('This command opened a dialog slk can\'t show yet'), 'the toast "This command opened a dialog slk can\'t show yet" for a modal with no title');
});
