// The form an app opens: how a modal is drawn over the screen, which
// keys it takes, and what it checks before anything is sent.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { actions, boxEdges, boxHas, button, formRows, header, input, modalView, openForm, option, plain, relayInGeneral, runShortcut, section, statusBar, textInput, ticket, viewOpened } from './relay.mjs';

const submits = (w) => w.slack.sent('views.submit');
const focused = (tui, label) => tui.until(boxHas(new RegExp(`^› ${label}\\b`)), `the focus on the input "${label}" (› before its label)`);

behavior('tui-apps/form-draws', 'a modal slk can draw shows as a box with its title, its blocks and a footer: a header, a section\'s text, a context block, a rule for a divider, each input with its label ("optional" when it is, › before the focused one), a text input\'s placeholder or starting value, radio buttons as "( )" and "(•)", a select as "Choose an option ▾", its placeholder or its chosen option, open to six options at most when focused; the footer reads "tab next · ctrl+s <submit> · esc <close>", with "Cancel" and no ctrl+s for a modal that names neither', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const modal = modalView(w, [
    header('Ticket details'),
    section('Tell *Relay* what broke'),
    { type: 'context', block_id: 'c1', elements: [{ type: 'mrkdwn', text: 'Tickets go to the floor team' }] },
    { type: 'divider', block_id: 'd1' },
    input('b_title', 'Title', textInput('title', { placeholder: plain('A short title') })),
    input('b_notes', 'Notes', textInput('notes', { initial_value: 'Seen at nine' }), { optional: true }),
    input('b_urgency', 'Urgency', { type: 'radio_buttons', action_id: 'urgency', options: [option('Low', 'low'), option('High', 'high')], initial_option: option('High', 'high') }),
    input('b_team', 'Team', { type: 'static_select', action_id: 'team', options: Array.from({ length: 8 }, (_, i) => option(`Team ${i + 1}`, `t${i + 1}`)) }),
    input('b_area', 'Area', { type: 'static_select', action_id: 'area', placeholder: plain('Pick an area'), options: [option('Lobby', 'lobby')] }),
    input('b_shift', 'Shift', { type: 'static_select', action_id: 'shift', options: [option('Early', 'early'), option('Late', 'late')], initial_option: option('Late', 'late') }),
  ]);
  await openForm(w, tui, modal);
  const rows = formRows(await focused(tui, 'Title'));
  const has = (re, what) => assert.ok(rows.some((row) => re.test(row)), what);
  assert.match(rows[0], /File a ticket/, 'the modal\'s title heads the box');
  has(/^Ticket details$/, 'the header');
  has(/^Tell Relay what broke$/, 'the section\'s text, its bold drawn and not spelled with asterisks');
  has(/^Tickets go to the floor team$/, 'the context block');
  has(/^─+$/, 'a rule for the divider');
  has(/short title/, 'the text input\'s placeholder');
  has(/^Notes\s+optional$/, '"optional" beside the label of an optional input');
  has(/^Seen at nine/, 'a text input\'s starting value');
  has(/^\( \) Low$/, 'a radio button not chosen');
  has(/^\(•\) High$/, 'the radio button the modal starts with');
  has(/^Choose an option ▾$/, 'a select with no placeholder');
  has(/^Pick an area ▾$/, 'a select\'s placeholder');
  has(/^Late ▾$/, 'a select\'s chosen option');
  assert.equal(rows.at(-1), 'tab next · ctrl+s File · esc Discard', 'the footer, with the modal\'s own labels');

  await tui.keys('Tab', 'Tab', 'Tab');
  const open = formRows(await focused(tui, 'Team'));
  assert.equal(open.filter((row) => /^\(.\) Team \d$/.test(row)).length, 6, 'a focused select opens to six options at most');

  await tui.keys('Escape');
  await tui.until((s) => formRows(s).length === 0, 'the form closed');
  await openForm(w, tui, modalView(w, [section('Nothing to fill in')], { id: 'V0READ', title: 'Just read', submit: null, close: null }));
  const bare = formRows(await tui.screen());
  assert.match(bare.at(-1), /esc Cancel$/, 'the footer says "esc Cancel" for a modal that names no close');
  assert.doesNotMatch(bare.at(-1), /ctrl\+s/, 'and has no ctrl+s for a modal with no submit');
});

behavior('tui-apps/form-fits-terminal', 'every row of a form\'s box is exactly as wide as the box, eighty columns at most; in a terminal shorter than the form the title, the footer and the focused input stay in view and the rest scrolls', async (t) => {
  {
    const { w, tui } = await relayInGeneral(t);
    await openForm(w, tui, ticket(w));
    const edges = boxEdges(await focused(tui, 'Title'));
    assert.ok(edges.length > 8 && edges.every(([left, right]) => left === edges[0][0] && right === edges[0][1]), 'every row of the box is as wide as the box');
    assert.ok(edges[0][1] - edges[0][0] + 1 <= 80, 'the box is eighty columns at most');
  }
  {
    const { w, tui } = await relayInGeneral(t, { rows: 14 });
    await openForm(w, tui, ticket(w));
    const top = formRows(await focused(tui, 'Title'));
    assert.match(top[0], /File a ticket/, 'the title is in view');
    assert.equal(top.at(-1), 'tab next · ctrl+s File · esc Discard', 'the footer is in view');
    assert.ok(!top.some((row) => /Team/.test(row)), 'the form is taller than the terminal: its last input is out of view');

    await tui.keys('Tab', 'Tab', 'Tab');
    const end = formRows(await focused(tui, 'Team'));
    assert.match(end[0], /File a ticket/, 'the title stays in view when the form scrolls to the focused input');
    assert.equal(end.at(-1), 'tab next · ctrl+s File · esc Discard', 'and so does the footer');
    assert.ok(!end.some((row) => /^Title\b/.test(row)), 'the rest scrolled away: the first input is out of view');
  }
});

behavior('tui-apps/form-keys-stay-in-form', 'every key goes to an open form: q, j, i, ., : and ? are typed into the focused text input, Tab and Shift+Tab move between inputs and wrap around, Enter starts a new line in a multi-line input and does nothing in a one-line input, and in radio buttons and a select j, k, Down and Up move and Space or Enter chooses', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  await openForm(w, tui, ticket(w));
  await focused(tui, 'Title');
  await tui.type('qji.:?');
  const typed = await tui.until(boxHas(/^qji\.:\?/), 'q, j, i, ., : and ? typed into the focused text input, none taken as a command of slk');
  assert.ok(boxHas(/^› Title/)(typed) && !typed.includes('Keybindings'), 'the form is still what the keys go to');

  await tui.keys('Enter', 'Tab');
  const notes = await focused(tui, 'Notes');
  assert.ok(boxHas(/^qji\.:\?\s*$/)(notes), 'Enter did nothing in the one-line input');
  await tui.type('one');
  await tui.keys('Enter');
  await tui.type('two');
  await tui.until((s) => { const rows = formRows(s); const at = rows.findIndex((row) => /^one\s*$/.test(row)); return at >= 0 && /^two/.test(rows[at + 1] || ''); }, 'a new line in the multi-line input after Enter: "one", then "two" on the next row');

  await tui.keys('Tab');
  await focused(tui, 'Urgency');
  await tui.keys('j', 'Space');
  await tui.until(boxHas(/^\(•\) High$/), '"High" chosen by j and Space');
  await tui.keys('Up', 'Enter');
  const low = await tui.until(boxHas(/^\(•\) Low$/), '"Low" chosen by Up and Enter');
  assert.ok(boxHas(/^\( \) High$/)(low), 'one radio button is chosen at a time');

  await tui.keys('Tab');
  await focused(tui, 'Team');
  await tui.keys('Down', 'Enter');
  await tui.until(boxHas(/^(\(•\) Desk|Desk ▾)$/), '"Desk" chosen in the select by Down and Enter');

  await tui.keys('Tab');
  await focused(tui, 'Title');
  await tui.keys('BTab');
  await focused(tui, 'Team');
  assert.equal(submits(w).length, 0, 'nothing was sent');
});

behavior('tui-apps/form-checks-before-sending', 'Ctrl+S on a form with a required input left empty, or a text shorter or longer than the modal allows, sends Slack nothing and says under each failing input "! Required", "! At least N characters" or "! At most N characters" ("1 character" for one); an optional input may be empty', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const base = ticket(w);
  await openForm(w, tui, { ...base, blocks: [...base.blocks, input('b_code', 'Code', textInput('code', { max_length: 1 }), { optional: true })] });
  await focused(tui, 'Title');
  const count = (screen, re) => formRows(screen).filter((row) => re.test(row)).length;

  await tui.keys('C-s');
  const empty = await tui.until(boxHas(/^! Required$/), '"! Required" under an empty required input');
  assert.equal(count(empty, /^! Required$/), 2, 'under the two required inputs (Title, Urgency), and under none of the optional ones');
  const rows = formRows(empty);
  assert.match(rows[rows.findIndex((row) => /^› Title/.test(row)) + 2], /^! Required$/, 'the line stands under its input');

  await tui.type('ab');
  await tui.keys('C-s');
  await tui.until(boxHas(/^! At least 3 characters$/), '"! At least 3 characters" under a text of two');
  await tui.type('cdefghijklmnopqrstuvwxy');
  await tui.keys('C-s');
  await tui.until(boxHas(/^! At most 20 characters$/), '"! At most 20 characters" under a text of twenty-five');
  await tui.keys('BTab');
  await focused(tui, 'Code');
  await tui.type('xy');
  await tui.keys('C-s');
  await tui.until(boxHas(/^! At most 1 character$/), '"! At most 1 character" under a text of two in an input that allows one');
  await stays(() => submits(w).length === 0, 'no views.submit for a form that fails its checks', 1500);
});

behavior('tui-apps/form-needs-slack', 'a modal with a part slk cannot draw or send (a row of buttons, a section with a control beside it, an input that is not a text, radio buttons or a select, a block of another type) shows its title, "This form needs Slack" and the footer "o open in browser · esc <close>"; Ctrl+S sends nothing; o closes the modal in Slack (views.close) and opens the browser on the message\'s link', async (t) => {
  const { w, tui, browser } = await relayInGeneral(t);
  const modal = modalView(w, [section('Pick what to do with it'), actions('a1', button('Approve', 'approve'), button('Reject', 'reject'))]);
  const run = await runShortcut(w, tui);
  await w.slack.send(viewOpened(modal, run.fields.client_token));
  const shown = await tui.until(boxHas(/^This form needs Slack$/), 'the box saying "This form needs Slack"');
  const rows = formRows(shown);
  assert.match(rows[0], /File a ticket/, 'under the modal\'s title');
  assert.equal(rows.at(-1), 'o open in browser · esc Discard', 'the footer offers the browser and no ctrl+s');
  assert.ok(!rows.some((row) => /Approve/.test(row)), 'the part slk cannot draw is not drawn');

  await tui.keys('C-s');
  await stays(async () => submits(w).length === 0 && boxHas(/^This form needs Slack$/)(await tui.screen()), 'nothing sent by Ctrl+S, and the box as it was', 1500);

  await tui.keys('o');
  await w.slack.until(() => w.slack.sent('views.close').length === 1, 'a views.close for the modal when o leaves for the browser');
  assert.equal(w.slack.sent('views.close')[0].fields.view_id, modal.id);
  await until(async () => (await browser.calls()).length === 1, 'the browser opened by o');
  const reminder = w.workspace.channel('C0GENERAL').messages.at(-1);
  assert.deepEqual(await browser.calls(), [[`https://${w.workspace.team.domain}.slack.com/archives/C0GENERAL/p${reminder.ts.replace('.', '')}`]], 'on the link of the message the shortcut ran on');
  await tui.until((s) => formRows(s).length === 0, 'the box closed');

  // The other parts slk cannot draw or send, each in a modal that is
  // otherwise one slk fills in: a title to type, and a submit.
  const fillable = input('b_title', 'Title', textInput('title'));
  const parts = {
    'a section with a button beside it': section('Pick what to do with it', 's1', button('Approve', 'approve')),
    'an input that is a date picker': input('b_day', 'Day', { type: 'datepicker', action_id: 'day' }),
    'a block of type image': { type: 'image', block_id: 'i1', image_url: 'https://example.com/floor-plan.png', alt_text: 'The floor plan' },
  };
  let nth = 0;
  for (const [part, block] of Object.entries(parts)) {
    const again = await runShortcut(w, tui);
    await w.slack.send(viewOpened(modalView(w, [fillable, block], { id: `V0PART${++nth}` }), again.fields.client_token));
    const needs = formRows(await tui.until(boxHas(/^This form needs Slack$/), `the box saying "This form needs Slack" for a modal with ${part}`, 8000));
    assert.equal(needs.at(-1), 'o open in browser · esc Discard', `no ctrl+s in the footer of a modal with ${part}`);
    assert.ok(!needs.some((row) => /^(› )?Title\b/.test(row)), `the input beside ${part} is not there to fill in`);
    await tui.keys('C-s');
    await stays(async () => submits(w).length === 0 && boxHas(/^This form needs Slack$/)(await tui.screen()), `nothing sent by Ctrl+S for a modal with ${part}, and the box as it was`, 1000);
    await tui.keys('Escape');
    await tui.until((s) => formRows(s).length === 0, 'the box closed by Esc');
  }
});

behavior.todo('tui-apps/form-unreadable', 'a modal that cannot be read opens no form and a toast says "Could not read the form from <app>"', 'risk D: no test');

behavior('tui-apps/quit-prompt-over-overlay', 'Ctrl+C over a form or the shortcuts box shows the quit prompt over it; cancelled, the keys go back to the form with what was typed still there; if the box closed while the prompt was up (the ten seconds of a run ended), cancelling lands in normal mode', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  await openForm(w, tui, ticket(w));
  await focused(tui, 'Title');
  await tui.type('Screen 4');
  await tui.until(boxHas(/^Screen 4/), 'the text typed into the form');
  await tui.keys('C-c');
  await tui.until((s) => s.includes('Quit slk?'), 'the quit prompt over the form');
  await tui.keys('Escape');
  const back = await tui.until((s) => !s.includes('Quit slk?'), 'the quit prompt cancelled');
  assert.ok(boxHas(/^Screen 4/)(back), 'the form is there with what was typed');
  await tui.type(' is dark');
  await tui.until(boxHas(/^Screen 4 is dark/), 'the keys going to the form again after the prompt: "Screen 4 is dark"');
  await tui.keys('Escape');
  await tui.until((s) => formRows(s).length === 0, 'the form closed');

  // The shortcuts box, waiting on a run whose ten seconds end under the prompt.
  await runShortcut(w, tui);
  await tui.until(boxHas(/Waiting for Relay…/), 'the box waiting for the run');
  await tui.keys('C-c');
  await tui.until((s) => s.includes('Quit slk?'), 'the quit prompt over the shortcuts box');
  await stays(async () => (await tui.screen()).includes('Quit slk?'), 'the quit prompt up while the run\'s ten seconds end', 11500);
  await tui.keys('Escape');
  const landed = await tui.until((s) => !s.includes('Quit slk?'), 'the quit prompt cancelled');
  await tui.until((s) => /^\s*NORMAL\b/.test(statusBar(s)) && formRows(s).length === 0, 'normal mode with no box, once the prompt is cancelled after the box closed under it');
  assert.ok(!boxHas(/Waiting for Relay…/)(landed), 'the box that closed under the prompt does not come back');
});

behavior.todo('tui-apps/workspace-switch-closes-overlay', 'when slk switches to another workspace the shortcuts box or the form closes, and an open modal is closed in Slack', 'a world holds one workspace: there is no second workspace for slk to switch to');

behavior.todo('tui-apps/dialogs-solid-on-transparent', 'with appearance.transparent_background on, a form, a Home confirm box and the profile card are filled with the theme\'s background, cell for cell as with the option off', 'the terminal door reads the screen as plain text: it gives no colour, so a filled cell cannot be told from a see-through one');

behavior('tui-apps/help-lists-keys', 'the help lists . as "run an app\'s shortcut on message" and m as "app\'s Home or Messages tab"', async (t) => {
  const { tui } = await relayInGeneral(t);
  const row = (key, desc) => (screen) => screen.split('\n').some((line) => new RegExp(`│\\s+▌?\\s*${key}\\s+${desc}\\s`).test(line));
  await tui.keys('?');
  await tui.until((s) => s.includes('Keybindings'), 'the help');
  await tui.keys('/');
  await tui.type('shortcut');
  await tui.until(row('\\.', 'run an app\'s shortcut on message'), 'the help\'s row ".  run an app\'s shortcut on message"');
  await tui.keys('Escape');
  // Esc and a key right after it reach slk as one key with Alt: the
  // search is seen left before the next key is pressed.
  await tui.until((s) => s.includes('Press / to search'), 'the search left by Esc ("Press / to search")');
  await tui.keys('/');
  await tui.type('Messages');
  await tui.until(row('m', 'app\'s Home or Messages tab'), 'the help\'s row "m  app\'s Home or Messages tab"');
});
