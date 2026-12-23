// Sending and leaving a form: what Slack gets for a submit and a close,
// what a refusal shows, and what an update of the modal keeps.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { boxHas, formRows, input, openForm, option, own, relayInGeneral, section, statusBar, textInput, ticket, viewUpdated } from './relay.mjs';

const submits = (w) => w.slack.sent('views.submit');
const closes = (w) => w.slack.sent('views.close');
const focused = (tui, label) => tui.until(boxHas(new RegExp(`^› ${label}\\b`)), `the focus on the input "${label}" (› before its label)`);
const FOOTER = 'tab next · ctrl+s File · esc Discard';

// filled opens the ticket form on #general's newest message and fills
// what it requires: a title, and the urgency "High". The focus is left
// on the urgency.
async function filled(t, slack) {
  const { w, tui } = await relayInGeneral(t, slack);
  const modal = ticket(w);
  await openForm(w, tui, modal);
  await focused(tui, 'Title');
  await tui.type('Screen 4 is dark');
  await tui.keys('Tab', 'Tab');
  await focused(tui, 'Urgency');
  await tui.keys('j', 'Space');
  await tui.until((s) => boxHas(/^\(•\) High$/)(s) && boxHas(/^Screen 4 is dark/)(s), 'the form filled: a title, and "High" chosen');
  return { w, tui, modal };
}
// Slack keeps its answer to a method back until the test lets it go. The
// fake records a request when it is answered, so a test sees a request
// that is kept back only once it lets the answer go, and lets it go
// before slk gives up on it (ten seconds).
async function keptBack(w, method, answer = { ok: true }) {
  let letGo;
  const kept = new Promise((resolve) => (letGo = resolve));
  await w.slack.answer(method, async () => { await kept; return answer; });
  return letGo;
}

behavior('tui-apps/form-submit', 'Ctrl+S on a form that passes its checks sends Slack one views.submit with view_id, client_token (web-<milliseconds>) and state: a text input\'s type and value, the chosen option of radio buttons and a select, null for an empty text and for no choice; the footer says "Sending…" and Esc waits; when Slack accepts the box closes and a toast says "Sent to <app>"', async (t) => {
  const { w, tui, modal } = await filled(t);
  const accept = await keptBack(w, 'views.submit');
  await tui.keys('C-s');
  await tui.until(boxHas(/Sending…/), 'the footer saying "Sending…"');
  await tui.keys('Escape');
  await stays(async () => boxHas(/Sending…/)(await tui.screen()) && closes(w).length === 0, 'the form still sending after Esc, with no views.close', 1500);
  accept();
  const submit = await w.slack.until(() => submits(w)[0], 'a views.submit for the form');

  const fields = own(submit);
  assert.deepEqual(Object.keys(fields).sort(), ['client_token', 'state', 'view_id'], 'the fields of the submit');
  assert.equal(fields.view_id, modal.id, 'view_id is the modal\'s');
  assert.match(fields.client_token, /^web-\d{13}$/, 'client_token is web-<milliseconds>');
  assert.deepEqual(JSON.parse(fields.state), { values: {
    b_title: { title: { type: 'plain_text_input', value: 'Screen 4 is dark' } },
    b_notes: { notes: { type: 'plain_text_input', value: null } },
    b_urgency: { urgency: { type: 'radio_buttons', selected_option: option('High', 'high') } },
    b_team: { team: { type: 'static_select', selected_option: null } },
  } }, 'state holds each input by block and action id: a text\'s value, the option chosen, null for an empty text and for no choice');

  const sent = await tui.until((s) => statusBar(s).includes('Sent to Relay'), 'the toast "Sent to Relay" once Slack accepts');
  assert.equal(formRows(sent).length, 0, 'the box is closed');
  assert.equal(submits(w).length, 1, 'one views.submit');
});

behavior('tui-apps/form-submit-once', 'while a form\'s submit is on its way, Ctrl+S again sends Slack no second views.submit, also after the app has updated the modal in between', async (t) => {
  const { w, tui, modal } = await filled(t);
  const accept = await keptBack(w, 'views.submit');
  await tui.keys('C-s');
  await tui.until(boxHas(/Sending…/), 'the first submit on its way (the footer says "Sending…")');
  await tui.keys('C-s');
  await w.slack.send(viewUpdated({ ...modal, blocks: [section('Relay is looking at it'), ...modal.blocks] }));
  await tui.until(boxHas(/^Relay is looking at it$/), 'the modal as the app updated it');
  await tui.keys('C-s');
  // Slack answers every submit it was kept from answering: a second one would be recorded now.
  accept();
  await w.slack.until(() => submits(w).length > 0, 'the views.submit, answered');
  await stays(() => submits(w).length === 1, 'one views.submit, though Ctrl+S was pressed twice more while the first was unanswered', 2500);
});

behavior('tui-apps/form-submit-refused', 'when the app rejects fields or Slack refuses a submit, the form stays open with everything typed and takes keys again: the app\'s message shows under its field ("! Say more"), messages for fields the form does not have show above the footer joined by " · ", and Slack\'s error code shows there too, "refused" when Slack gives none', async (t) => {
  const { w, tui } = await filled(t);
  const above = (screen) => formRows(screen).at(-2);

  await w.slack.answer('views.submit', () => ({ ok: true, response_action: 'errors', errors: { b_title: 'Say more' } }));
  await tui.keys('C-s');
  const rejected = await tui.until(boxHas(/^! Say more$/), 'the app\'s message "! Say more"');
  const rows = formRows(rejected);
  assert.match(rows[rows.findIndex((row) => /^Title\b/.test(row)) + 2], /^! Say more$/, 'under the field it is about');
  assert.ok(boxHas(/^Screen 4 is dark/)(rejected) && boxHas(/^\(•\) High$/)(rejected), 'with everything typed and chosen still there');
  assert.equal(rows.at(-1), FOOTER, 'and the footer no longer says "Sending…"');
  await tui.keys('BTab', 'BTab');
  await focused(tui, 'Title');
  await tui.type(' now');
  await tui.until(boxHas(/^Screen 4 is dark now/), 'the form taking keys again: " now" typed into the title');

  await w.slack.answer('views.submit', () => ({ ok: true, response_action: 'errors', errors: { b_gone: 'Not here', b_also: 'Nor here' } }));
  await tui.keys('C-s');
  await tui.until((s) => /^! (Not here · Nor here|Nor here · Not here)$/.test(above(s)), 'the messages for fields the form does not have, above the footer, joined by " · "');

  await w.slack.answer('views.submit', () => ({ ok: false, error: 'view_not_found' }));
  await tui.keys('C-s');
  await tui.until((s) => above(s) === '! view_not_found', 'Slack\'s error code above the footer ("! view_not_found")');

  await w.slack.answer('views.submit', () => ({ ok: false }));
  await tui.keys('C-s');
  const refused = await tui.until((s) => above(s) === '! refused', '"! refused" above the footer when Slack gives no code');
  assert.ok(boxHas(/^Screen 4 is dark now/)(refused), 'the form is still open with what was typed');
});

// The row of the box under an input's label: what the input holds.
const under = (screen, label) => {
  const rows = formRows(screen);
  const at = rows.findIndex((row) => new RegExp(`^(› )?${label}\\b`).test(row));
  return at < 0 ? undefined : rows[at + 1];
};

behavior('tui-apps/form-updated-keeps-input', 'when the app updates the modal of an open form, the form shows the updated modal, each input the update still has, found by its block and action ids, keeps what was typed or chosen, and the focus stays on its input; an update for another modal changes nothing', async (t) => {
  const { w, tui, modal } = await filled(t);
  const [title, notes, urgency, team] = modal.blocks;
  // Notes typed and a team chosen too, and the focus back on the urgency.
  await tui.keys('BTab');
  await focused(tui, 'Notes');
  await tui.type('Seen at nine');
  await tui.keys('Tab', 'Tab');
  await focused(tui, 'Team');
  await tui.keys('Down', 'Enter');
  await tui.until(boxHas(/^\(•\) Desk$/), '"Desk" chosen in the select');
  await tui.keys('BTab');
  await tui.until((s) => boxHas(/^› Urgency\b/)(s) && boxHas(/^Desk ▾$/)(s) && under(s, 'Notes') === 'Seen at nine', 'the form filled in every input, the focus on the urgency');

  await w.slack.send(viewUpdated({ ...ticket(w, { id: 'V0OTHER' }), blocks: [section('This is another modal')] }));
  await stays(async () => !boxHas(/another modal/)(await tui.screen()), 'the form as it was after an update for another modal', 1500);

  // The update puts a new text input where the title was, first among
  // the inputs, and every input it keeps at another place than it had.
  await w.slack.send(viewUpdated({ ...modal, blocks: [section('Relay found two like it'), input('b_floor', 'Floor', textInput('floor')), urgency, team, title, notes] }));
  const updated = await tui.until(boxHas(/^Relay found two like it$/), 'the updated modal: its new section');
  const rows = formRows(updated);
  const labels = rows.map((row) => /^(?:› )?(Floor|Urgency|Team|Title|Notes)\b/.exec(row)?.[1]).filter(Boolean);
  assert.deepEqual(labels, ['Floor', 'Urgency', 'Team', 'Title', 'Notes'], 'the inputs in the update\'s order, its new one first');
  assert.equal(under(updated, 'Title'), 'Screen 4 is dark', 'the title keeps what was typed, under its own label');
  assert.equal(under(updated, 'Notes'), 'Seen at nine', 'the notes keep what was typed, under their own label');
  assert.doesNotMatch(under(updated, 'Floor'), /Screen 4|Seen at nine/, 'the new input holds nothing of what was typed in another');
  assert.ok(boxHas(/^\(•\) High$/)(updated), 'the urgency keeps what was chosen');
  assert.equal(under(updated, 'Team'), 'Desk ▾', 'the team keeps what was chosen');
  assert.ok(boxHas(/^› Urgency\b/)(updated), 'the focus stays on its input, though it moved in the form');
  assert.equal(rows.filter((row) => row.startsWith('› ')).length, 1, 'and on no other');
});

behavior('tui-apps/view-without-body-is-fetched', 'when Slack sends a view_updated that names an open form\'s view and carries "view": null, slk asks Slack for it with views.get (view_id) and shows it; when that request fails nothing changes and slk goes on handling the events that follow', async (t) => {
  const { w, tui, modal } = await filled(t);
  let held = { ok: false, error: 'view_not_found' };
  await w.slack.answer('views.get', () => held);
  const gets = () => w.slack.sent('views.get');

  await w.slack.send(viewUpdated(modal, { inline: false }));
  await w.slack.until(() => gets().length === 1, 'a views.get for the view the event named');
  assert.deepEqual(own(gets()[0]), { view_id: modal.id }, 'with its view_id');
  await stays(async () => { const s = await tui.screen(); return boxHas(/^Screen 4 is dark/)(s) && boxHas(/^› Urgency\b/)(s); }, 'the form as it was after a views.get that failed', 1500);

  held = { ok: true, view: { ...modal, blocks: [section('Relay fetched this one'), ...modal.blocks] } };
  await w.slack.send(viewUpdated(modal, { inline: false }));
  const fetched = await tui.until(boxHas(/^Relay fetched this one$/), 'the view slk fetched with views.get, shown as if the event had carried it');
  assert.ok(boxHas(/^Screen 4 is dark/)(fetched), 'with what was typed kept');
  assert.equal(gets().length, 2, 'the event after the failed one was handled');
});

behavior('tui-apps/form-esc-closes-in-slack', 'Esc on a form closes the box, leaves slk in normal mode and sends Slack one views.close with the modal\'s view_id and root_view_id and a new client_token; when that request fails nothing is shown', async (t) => {
  const { w, tui, modal } = await filled(t);
  await w.slack.answer('views.close', () => ({ ok: false, error: 'internal_error' }));
  await tui.keys('Escape');
  await tui.until((s) => formRows(s).length === 0 && /^\s*NORMAL\b/.test(statusBar(s)), 'the box closed, in normal mode');
  const close = await w.slack.until(() => closes(w)[0], 'a views.close for the modal');
  const fields = own(close);
  assert.deepEqual(Object.keys(fields).sort(), ['client_token', 'root_view_id', 'view_id'], 'the fields of the close');
  assert.deepEqual([fields.view_id, fields.root_view_id], [modal.id, modal.root_view_id], 'view_id and root_view_id are the modal\'s');
  assert.match(fields.client_token, /^web-\d{13}$/, 'client_token is web-<milliseconds>');
  assert.notEqual(fields.client_token, w.slack.sent('apps.actions.v2.execute')[0].fields.client_token, 'and not the run\'s');
  await stays(async () => closes(w).length === 1 && !/fail|could not|internal_error/i.test(statusBar(await tui.screen())), 'one views.close, and nothing said when Slack refuses it', 1500);
});
