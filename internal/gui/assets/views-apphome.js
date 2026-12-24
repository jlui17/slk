// An app's Home (views.js): while slk shows an app's direct message's
// Home tab, the page shows it in the channel column, its blocks as a
// message's draw, each button and select a row that j and k move
// between. Enter or a click presses a button through slk, as Enter on it
// does in slk's terminal; a button that asks first asks under its row,
// in the app's words. Enter on a select puts the keyboard in it: the
// arrows move its choice, Enter sends it and Esc puts back what it
// showed; a choice made with the mouse sends at once. A link button
// opens its link as Enter does in slk. A form the app opens in answer
// opens over the page (forms.js).
//
// The Home and Messages tabs show over the Home and over the app's
// messages; a click on one shows it in slk. m with the keyboard in the
// channel column switches to the other tab, as m does in slk's messages
// pane, where it marks nothing (an app with only a Home has no tabs, and
// m there is the mark's).
(() => {
  const homeOf = () => document.querySelector('.vin .vw[data-view="apphome"]');
  const askHome = slk.ask.kind('apphome-confirm');

  // press sends the control as the page drew it (its data-drawn), so slk
  // presses nothing the app redrew since.
  function press(row, v, fields = {}) {
    const home = homeOf();
    if (!home) return;
    v.send('apphome-press', { channel: home.dataset.channel, view: home.dataset.homeView, block: row.dataset.block, action: row.dataset.action, drawn: row.dataset.drawn, ...fields });
  }

  const TABS = "The app's Home or Messages tab";
  const homeTabs = () => (homeOf() ? document.querySelector('.vhead .apptabs') : null); // views.js puts the Home's header over it

  (slk.viewDefs ||= []).push({
    name: 'apphome',
    keys: [{ key: 'm', label: TABS, hint: () => 'Messages', inActions: "Show the app's Messages tab", applies: () => !!homeTabs(), run: () => post('apphome-tab', homeTabs(), { tab: 'messages' }) }],
    open(row, v) {
      const kind = row.dataset.kind;
      if (kind === 'needs-slack') return v.say('This control needs Slack.', 'blocked');
      if (kind === 'select') {
        slk.cursor(row.querySelector('select'));
        return;
      }
      if (row.dataset.askTitle !== undefined) {
        const drawn = row.dataset.drawn; // the question is about the button as drawn now
        return v.ask(row, {
          title: row.dataset.askTitle || 'Are you sure?',
          text: row.dataset.askText || '',
          yes: row.dataset.askYes || 'Yes',
          kind: askHome,
          sends: 'apphome-press',
          run: () => press(row, v, { drawn, confirmed: true }),
        });
      }
      press(row, v);
    },
  });

  // say puts slk's refusal under the view's header.
  function say(kind, text) {
    const note = document.querySelector('.vnote');
    if (!note) return;
    note.textContent = text;
    note.dataset.kind = kind;
  }

  async function post(type, nav, fields, since = null) {
    const id = newID();
    say('', '');
    const res = await slk.post({ type, id, team: nav.dataset.team, channel: nav.dataset.channel, thread: '', message: '', ...fields }, { since });
    if (res?.status !== 202) return say('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
    slk.track(id, (state, reason) => {
      if (state === 'refused' || state === 'failed') say(state, reason);
    });
  }

  // choose sends the choice sel shows, and gives the keyboard back to the
  // rows. A choice made in the browser's own list comes in a change event
  // that is no act of the reader's: it is sent on the ticket of the act
  // that put the cursor in sel, only while sel is the control it was then
  // and he did nothing since; else nothing is sent and the note says why.
  const tickets = new WeakMap(); // a select -> the ticket of the act that focused it
  function choose(sel) {
    const row = sel.closest('.hrow');
    const home = homeOf();
    const ticket = tickets.get(sel) || null;
    const late = !slk.inAct();
    if (late && (!ticket || ticket.acted())) {
      sel.value = sel.dataset.was;
      return say('refused', 'The page changed before your choice came. Nothing was sent: choose again.');
    }
    // Only the reader's act moves the cursor: after a late choice it stays.
    if (!late) sel.blur();
    slk.keyline();
    if (home && sel.value !== sel.dataset.was) post('apphome-press', home, { view: home.dataset.homeView, block: row.dataset.block, action: row.dataset.action, drawn: row.dataset.drawn, value: sel.value }, late ? ticket : null);
  }
  const isSel = (el) => el?.matches?.('.vin .hrow select');
  document.addEventListener('focusin', (e) => {
    if (!isSel(e.target)) return;
    e.target.dataset.was = e.target.value;
    delete e.target.dataset.keys;
    tickets.set(e.target, slk.ticket(e.target));
  });
  document.addEventListener('change', (e) => {
    if (isSel(e.target) && !e.target.dataset.keys) choose(e.target);
  });
  document.addEventListener('keydown', (e) => {
    const sel = e.target;
    if (!isSel(sel) || e.isComposing) return;
    const step = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key];
    if (step === undefined && e.key !== 'Enter' && e.key !== 'Escape' && e.key !== ' ') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (step !== undefined) {
      const opts = [...sel.options].filter((o) => !o.disabled);
      const i = opts.findIndex((o) => o.value === sel.value);
      const next = opts[Math.max(0, Math.min(opts.length - 1, i + step))];
      if (next) {
        sel.dataset.keys = '1';
        sel.value = next.value;
      }
    } else if (e.key === 'Escape') {
      sel.value = sel.dataset.was;
      sel.blur();
      slk.keyline();
    } else {
      choose(sel);
    }
  }, true);

  // The tabs: over the Home (its part) and over the app's messages (the
  // apptabs part, put under the conversation's header).
  const tabs = document.createElement('div');
  tabs.className = 'apptabs-slot';
  chanHead.after(tabs);
  slk.part('apptabs', (html) => tabs.replaceChildren(html));
  slk.action({
    name: 'app-home-tab',
    label: TABS,
    hint: 'Home',
    inActions: "Show the app's Home tab",
    key: 'm',
    order: 1, // All keys lists it with the Home's m (views.js)
    applies: () => slk.col === channel && !slk.list?.active() && !slk.pinnedList?.active() && !!tabs.querySelector('.apptabs'),
    run: () => post('apphome-tab', tabs.querySelector('.apptabs'), { tab: 'home' }),
  });

  document.addEventListener('click', (e) => {
    const b = e.target.closest('.apptab');
    if (!b || b.getAttribute('aria-current') === 'page') return;
    post('apphome-tab', b.closest('.apptabs'), { tab: b.dataset.tab });
  });
})();
