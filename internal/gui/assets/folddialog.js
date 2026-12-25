// The dialog of Folded messages (docs/fork.md, "Folded messages"): it
// makes a rule from a message ("Fold messages like this…" in the
// message's More menu and in the list of actions), makes one from
// nothing (New rule, in the lists of rules: foldlist.js, foldall.js) and
// changes one (Edit rule…, in More and in those lists).
//
// A rule is a name, conditions that must all hold, where it reaches and
// what its line shows. The page keeps no rule and matches none: it asks
// slk (fold-rule-preview) what the rule as the dialog stands would
// match in the thread or the channel it was opened over, after every
// tick and a moment after the last letter, and shows slk's answer under
// the fields: the count, and a message's line as it will look. Opened
// from a message it first asks slk for the rule that message gives (its
// sender's name up to the first number, whether an app sent it), and
// its fields wait for that answer. A rule slk would refuse is said where
// the count stands, in slk's words, and Save waits, dimmed, until the
// rule is one slk takes and has a name. A rule that lacks only its name
// says so beside the Name field, which is marked, as soon as it has a
// condition; Enter and a press on the dimmed Save then go to the name.
//
// slk's answer moves nothing in the dialog: its first frame keeps the
// room of the line that says what it was filled in from, names the
// channel in Where as the column's header does, and every choice is as
// wide as its words in bold, chosen or not.
//
// Where: the three choices are offered and the dialog opens on the
// channel. A choice names the place the dialog was opened over; for a
// rule being changed, the choice it already has keeps the rule's own
// channel and thread. A rule of another channel, changed from All
// rules, is not offered "This thread": that would move it to the thread
// behind the dialog. slk says in the count's place that such a rule
// folds nothing here.
//
// Tab moves between the fields, Enter saves from any of them, Esc, the
// button in its head and a press outside it close it (page.js,
// outsidePress). slk checks the rule as it saves it
// and says in words what it does not take, under the fields. Opened
// from a list of rules it goes back to that list, with the cursor on
// the rule. The button in its head and Esc in the key line say what
// leaving does: "Cancel", or "Back to the list" and "Back to all rules"
// where it goes back to one, and "Discard changes" as soon as a field
// differs from what the dialog opened with, at each letter.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const shade = make('div', 'app-shade fd-shade');
  shade.hidden = true;
  const panel = make('div', 'form-panel st-panel fd-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'fd-title');
  panel.tabIndex = -1;
  panel.innerHTML = '<div class="st-head"><div class="fd-ttl"><h2 class="st-title" id="fd-title"></h2><p class="fd-from"></p></div>'
    + '<button type="button" class="st-close fd-cancel" tabindex="-1"><span class="fd-leave">Cancel</span> <kbd>Esc</kbd></button></div>'
    + '<div class="st-body fd-body"><fieldset class="fd-fields">'
    + '<p class="fd-lab" id="fd-when">Fold a message into one line when all of these are true</p>'
    + '<div class="fd-cond"><label><input type="checkbox" name="sender"><span>The sender\'s name</span></label>'
    + '<span class="st-seg fd-sender" role="group" aria-label="How the sender\'s name matches"><button type="button" data-sender="starts">starts with</button><button type="button" data-sender="is">is exactly</button></span>'
    + '<input type="text" name="sender-words" placeholder="a name" aria-label="The sender\'s name" autocomplete="off" spellcheck="false"></div>'
    + '<div class="fd-cond"><label><input type="checkbox" name="app"><span>It is from an app</span></label></div>'
    + '<div class="fd-cond"><label><input type="checkbox" name="from"><span>Sent from another channel</span></label><span class="fd-why">(ends with “Sent by … in #channel”)</span></div>'
    + '<div class="fd-cond"><label><input type="checkbox" name="starts"><span>The text starts with</span></label>'
    + '<input type="text" name="starts-words" placeholder="words" aria-label="What the text starts with" autocomplete="off" spellcheck="false"></div>'
    + '<button type="button" class="fd-more" aria-expanded="false"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>More conditions</button>'
    + '<div class="fd-rest" hidden>'
    + '<div class="fd-cond"><label><input type="checkbox" name="contains"><span>The text contains</span></label>'
    + '<input type="text" name="contains-words" placeholder="words" aria-label="What the text contains" autocomplete="off" spellcheck="false"></div>'
    + '<div class="fd-cond"><label><input type="checkbox" name="matches"><span>The text matches the regular expression</span></label>'
    + '<input type="text" name="matches-words" placeholder="a pattern" aria-label="The regular expression" autocomplete="off" spellcheck="false"></div>'
    + '</div>'
    + '<p class="fd-lab">Where</p><div class="st-seg fd-where" role="group" aria-label="Where the rule applies">'
    + '<button type="button" data-where="thread">This thread</button><button type="button" data-where="channel">This channel</button><button type="button" data-where="everywhere">Every channel</button></div>'
    + '<p class="fd-lab">Show in the line</p><div class="st-seg fd-show" role="group" aria-label="What the line shows">'
    + '<button type="button" data-show="start">Start of the message</button><button type="button" data-show="after-first-sentence">After the first sentence</button></div>'
    + '<p class="fd-lab">Name</p><div class="fd-named"><input type="text" name="name" class="fd-name" placeholder="a name for this rule" aria-label="The rule\'s name" aria-describedby="fd-needs" autocomplete="off" spellcheck="false">'
    + '<p class="st-note fd-needs" id="fd-needs" role="status" hidden><span class="st-bang">!</span><span>The rule needs a name.</span></p></div>'
    + '</fieldset>'
    + '<div class="fd-match" role="status"></div>'
    + '<p class="st-note fd-said" hidden><span class="st-bang">!</span><span></span></p></div>'
    + '<div class="fd-foot"><button type="button" class="btn main fd-save">Save rule</button></div>';
  // It joins the page as it first opens, after the panel of Settings
  // whose look it shares (settings.css): Settings stays the page's first
  // such panel.
  shade.append(panel);
  const $ = (sel) => panel.querySelector(sel);
  const field = (name) => panel.querySelector(`[name="${name}"]`);
  const fields = $('.fd-fields');
  const match = $('.fd-match');
  const saidEl = $('.fd-said');
  const saveBtn = $('.fd-save');
  const needsEl = $('.fd-needs');
  // says words the choice el: its words, and the same words for the room
  // they take in bold (folddialog.css), so the choice that is chosen
  // changes no choice's width.
  const says = (el, text) => {
    if (el.textContent !== text) el.textContent = text;
    el.dataset.says = text;
  };
  for (const b of panel.querySelectorAll('.st-seg button')) says(b, b.textContent);
  // The conditions that have words: its tick, its words, the rule's key.
  const worded = [['starts', 'starts-words', 'text_starts'], ['contains', 'contains-words', 'text_contains'], ['matches', 'matches-words', 'text_matches']];

  // at is the open dialog, null when closed: { mode ('like', 'new' or
  // 'edit'), place (what the count is over: { team, channel, thread,
  // message }), bind (the channel, thread and conversation name a choice
  // of Where names: slk's, of place), own (for a rule being changed: its
  // own where, channel, thread and conversation), rule (its id, created
  // and on), sender ('starts' or 'is'), where, show, waits (the fields
  // wait for slk's rule), saving, back (the list of rules it goes back
  // to: { word, again(did, rule) }), opened (the rule as the dialog
  // opened with it, shape), filledAt (when slk's rule came into the
  // fields, on the page's clock), needs (the Name field is marked
  // because the rule lacks only its name) }.
  let at = null;
  const fillStill = 400; // ms: the press's still time (page.js, clickStill)

  // ---------- Asking slk ----------

  // asked counts every ask of the page's, from a number of this page's
  // own: slk has one preview part for every page that reads.
  const first = Math.floor(Math.random() * 2 ** 31) * 2 ** 20;
  let asked = first;
  let timer = 0;
  // ruleNow is the rule as the dialog stands.
  function ruleNow() {
    const words = (tick, text) => (field(tick).checked ? field(text).value.trim() : '');
    const sender = words('sender', 'sender-words');
    const kept = at.own?.where === at.where ? at.own : at.bind;
    const rule = {
      ...at.rule, name: field('name').value.trim(), where: at.where, show: at.show,
      channel: at.where === 'everywhere' ? '' : kept.channel || '', thread: at.where === 'thread' ? kept.thread || '' : '',
      sender_starts: at.sender === 'starts' ? sender : '', sender_is: at.sender === 'is' ? sender : '',
      from_app: field('app').checked, from_another_channel: field('from').checked,
    };
    for (const [tick, text, key] of worded) rule[key] = words(tick, text);
    return rule;
  }
  // shape is what of the rule as the dialog stands is his to change: the
  // rule without the channel and thread a choice of Where names, which
  // slk's answer brings.
  const shape = () => JSON.stringify({ ...ruleNow(), channel: '', thread: '' });
  // leaves says what leaving the dialog does, on its button and in the
  // key line: it discards what he changed, or goes back to the list it
  // was opened from.
  const leaves = () => (at.opened !== undefined && shape() !== at.opened ? 'Discard changes' : at.back?.word || 'Cancel');
  const hasCondition = (r) => !!(r.sender_starts || r.sender_is || r.from_app || r.from_another_channel || r.text_starts || r.text_contains || r.text_matches);
  function ask(like = false) {
    clearTimeout(timer);
    if (!at) return;
    at.seq = ++asked;
    slk.post({ type: 'fold-rule-preview', id: newID(), ...at.place, seq: at.seq, ...(like ? { like: true } : { rule: ruleNow() }) });
  }
  const askSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ask(), 150);
  };

  slk.part('fold-rule-preview', (html) => {
    const root = html.firstElementChild;
    if (!at || !root || Number(root.dataset.seq) !== at.seq) return;
    const d = root.dataset;
    at.bind = { channel: d.channel, thread: d.thread, conversation: d.conversation };
    if (at.waits) {
      at.waits = false;
      if (d.like) {
        fill(JSON.parse(d.like), d.textStarts, d.from);
        at.opened = shape();
        at.filledAt = performance.now();
      }
    }
    // The count's own mark goes with the count it came with; one a
    // refused save put on stays until he types there.
    countWrong?.removeAttribute('aria-invalid');
    countWrong = d.field ? wrong(d.field) : null;
    match.replaceChildren(...root.childNodes);
    // Save waits while the count says slk would refuse the rule: he
    // reads why there, and changes the rule.
    at.refused = !!match.querySelector('.fd-refused');
    sync();
  });
  // fieldOf is the dialog's field for a rule's field as slk names it.
  const fieldOf = (name) => ({ name: field('name'), sender_starts: field('sender-words'), sender_is: field('sender-words'), text_starts: field('starts-words'), text_contains: field('contains-words'), text_matches: field('matches-words') })[name];

  // wrong marks the field slk refused, a rule's field as slk names it,
  // and shows it when it is among the conditions that are put away.
  function wrong(name) {
    const el = fieldOf(name);
    if (!el) return null;
    el.setAttribute('aria-invalid', 'true');
    if ($('.fd-rest').contains(el)) more(true);
    return el;
  }
  let countWrong = null; // the field the last count's refusal marked

  // ---------- Drawing ----------

  // fill puts the rule r in the fields. textStarts is words slk offers
  // for "The text starts with", left unticked.
  function fill(r, textStarts = '', from = '') {
    at.rule = { ...(r.id ? { id: r.id } : {}), ...(r.created ? { created: r.created } : {}), on: r.on !== false };
    at.sender = r.sender_is ? 'is' : 'starts';
    at.where = r.where || 'channel';
    at.show = r.show || 'start';
    field('sender').checked = !!(r.sender_starts || r.sender_is);
    field('sender-words').value = r.sender_starts || r.sender_is || '';
    field('app').checked = !!r.from_app;
    field('from').checked = !!r.from_another_channel;
    for (const [tick, text, key] of worded) {
      field(tick).checked = !!r[key];
      field(text).value = r[key] || (key === 'text_starts' ? textStarts : '');
    }
    field('name').value = r.name || '';
    if (from) $('.fd-from').textContent = `Filled in from ${from}`;
    more(!!(r.text_contains || r.text_matches));
  }
  function more(open) {
    $('.fd-more').setAttribute('aria-expanded', String(open));
    $('.fd-rest').hidden = !open;
  }
  // off says whether the button el cannot be pressed now: it is dimmed,
  // takes no hover and no press, and stays where Tab finds it.
  const off = (el, is) => (is ? el.setAttribute('aria-disabled', 'true') : el.removeAttribute('aria-disabled'));
  // lacks is what keeps the rule as the dialog stands from being saved:
  // 'wait' (slk's rule or its answer to a save is on its way), 'rule'
  // (no condition, or one slk would refuse: the count says which),
  // 'name' (all it needs is a name), '' for nothing.
  function lacks() {
    if (at.waits || at.saving) return 'wait';
    const r = ruleNow();
    return at.refused || !hasCondition(r) ? 'rule' : r.name ? '' : 'name';
  }
  // sync puts the dialog's state on its controls, in place.
  function sync() {
    fields.disabled = at.waits;
    const press = (sel, key, value) => {
      for (const b of panel.querySelectorAll(sel)) b.setAttribute('aria-pressed', String(b.dataset[key] === value));
    };
    press('.fd-sender button', 'sender', at.sender);
    press('.fd-where button', 'where', at.where);
    press('.fd-show button', 'show', at.show);
    // A choice of Where says what it names: the rule's own place for
    // the choice a rule being changed already has, else where the dialog
    // was opened.
    const named = (where) => (at.own?.where === where ? at.own : at.bind);
    const thread = $('.fd-where [data-where="thread"]');
    says(thread, at.own?.where === 'thread' && at.own.thread !== at.bind.thread ? 'One thread' : 'This thread');
    // A rule of another channel is not offered the thread behind the
    // dialog: by the place it was opened over, which is there from its
    // first frame.
    thread.hidden = at.own?.where === 'channel' && at.own.channel !== at.place.channel;
    off(thread, !named('thread').thread);
    thread.title = named('thread').thread ? '' : 'No thread is open to make the rule for.';
    const chan = $('.fd-where [data-where="channel"]');
    says(chan, named('channel').conversation || 'This channel');
    off(chan, !named('channel').channel);
    chan.title = named('channel').channel ? chan.textContent : 'No channel is open to make the rule for.';
    off(saveBtn, !!lacks());
    saveBtn.title = lacks() === 'name' ? 'Give the rule a name to save it.' : '';
    // A rule that lacks only its name says so beside the Name field, and
    // marks it, without waiting for Enter; one with no condition yet
    // says nothing of its name. The mark slk's refusal of a name put on
    // the field is not this one, and stays.
    const needs = lacks() === 'name';
    needsEl.hidden = !needs;
    if (needs) field('name').setAttribute('aria-invalid', 'true');
    else if (at.needs) field('name').removeAttribute('aria-invalid');
    at.needs = needs;
    saveBtn.toggleAttribute('aria-busy', !!at.saving);
    const word = leaves();
    if ($('.fd-leave').textContent !== word) $('.fd-leave').textContent = word;
    slk.keyline();
  }
  function say(why) {
    saidEl.lastElementChild.textContent = why || '';
    saidEl.hidden = !why;
    if (why) slk.ownScroll($('.fd-body'), () => saidEl.scrollIntoView({ block: 'nearest' }));
  }

  // ---------- Open and close ----------

  // place is what the dialog counts over: msg's thread or channel, or
  // with no message the column the keyboard is in.
  function show(mode, place, back) {
    if (at) return;
    slk.settings?.close();
    // Until slk answers, the choices of Where name the place itself: the
    // channel's choice reads by its name and can be pressed from the
    // first frame, where it stood dimmed as one that names no channel.
    at = { mode, place, back, bind: { channel: place.channel || '', thread: place.thread || '', conversation: shownName(place) }, own: null, waits: mode === 'like', saving: false, refused: false, needs: false, seq: 0, filledAt: -Infinity };
    $('#fd-title').textContent = { like: 'Fold messages like this', new: 'New rule', edit: 'Edit rule' }[mode];
    // Opened from a message, the line under the title has its room
    // before slk says what the fields were filled in from.
    $('.fd-from').textContent = mode === 'like' ? '\u00a0' : '';
    match.replaceChildren(make('p', 'fd-count', 'Asking slk…'));
    for (const el of fields.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
    countWrong = null;
    say('');
    if (!shade.isConnected) document.body.append(shade);
    shade.hidden = false;
    slk.ownScroll($('.fd-body'), (b) => { b.scrollTop = 0; });
  }
  // shownName is the name of the conversation place is, as the header
  // of its column says it ("#dock-scheduler", a person's name): the
  // choice of Where that names it reads so from the dialog's first
  // frame, and slk's answer brings the same name.
  function shownName(place) {
    if (!place.channel) return '';
    if (place.thread) return document.querySelector('#head .head-in > .where')?.textContent || '';
    return document.querySelector('#chan-head .head-in')?.dataset.title || '';
  }
  // close closes it. did is what a save did, { text, undo, rule }:
  // opened from a list of rules, that list opens again and says it, its
  // cursor on the rule; else the page's toast does. The list comes back
  // with its cursor on a rule Enter turns off or on, when slk answers
  // the save: an Enter within the still time of that was typed with the
  // one that saved, or with the press on Save, before he saw the list,
  // and is no press on the rule (page.js, slk.rowRan). The time told is
  // the list's return and not the key's: slk may take longer to answer
  // than the still time.
  function close(did) {
    if (!at) return;
    clearTimeout(timer);
    const back = at.back;
    const rule = did?.rule || at.rule?.id || '';
    at = null;
    shade.hidden = true;
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
    if (back && did?.text) slk.rowRan('Save rule', performance.now());
    if (back) back.again(did?.text ? did : null, rule);
    else if (did?.text) slk.foldrules.said(did.text, did.undo);
  }
  // like opens the dialog on the rule msg gives, which slk fills in.
  function like(msg) {
    show('like', slk.target(msg));
    if (!at) return;
    fill({ where: 'channel' });
    sync();
    slk.cursor(panel, null, { scroll: false });
    ask(true);
  }
  // blank opens it empty: New rule. edit opens it on the rule id. back,
  // from a list of rules, is how it goes back there: its word for the
  // way out, and again(did, rule), which opens the list again.
  function blank(back) {
    show('new', slk.target(), back);
    if (!at) return;
    fill({ where: 'channel', on: true });
    at.opened = shape();
    sync();
    slk.cursor(field('sender-words'), null, { scroll: false });
    ask();
  }
  function edit(id, back) {
    const kept = slk.foldrules.rules().list.find((r) => r.id === id);
    if (!kept) return void slk.toast('slk has not sent that rule yet. Try again.', 'refused');
    show('edit', slk.target(slk.target.message?.() || undefined), back);
    if (!at) return;
    at.own = { where: kept.rule.where, channel: kept.rule.channel || '', thread: kept.rule.thread || '', conversation: kept.conversation };
    fill(kept.rule);
    at.opened = shape();
    sync();
    slk.cursor(panel, null, { scroll: false });
    ask();
  }

  // save sends the rule; slk checks it. Done, the dialog closes and the
  // page says what the rule folded, with Undo; refused, slk's sentence
  // shows under the fields and its field is marked. The save names the
  // workspace the dialog was opened in, not the one slk shows now: slk
  // refuses it once it has switched, so a rule made over one
  // workspace's thread is never kept for another.
  function save() {
    if (!at || saveBtn.hasAttribute('aria-disabled')) return;
    const mine = at;
    mine.saving = true;
    say('');
    sync();
    slk.foldrules.write({ type: 'save-fold-rule', team: mine.place.team, channel: mine.place.channel, thread: mine.place.thread, rule: ruleNow() }, (text, undo, why, fieldName, rule) => {
      if (at !== mine) return void (text ? slk.foldrules.said(text, undo) : slk.toast(why, 'failed'));
      mine.saving = false;
      if (text) return close({ text, undo, rule });
      if (fieldName) wrong(fieldName);
      say(why);
      sync();
    });
  }

  // ---------- Keys and presses ----------

  const layer = slk.layer({ name: 'fold-rule', label: 'the rule dialog', rank: slk.rank.panel, open: () => !!at, el: () => panel, close: () => close() });
  layer.mode = slk.mode({
    active: () => !!at,
    hints: () => [
      { keys: ['Tab'], label: 'Next field' },
      ...(saveBtn.hasAttribute('aria-disabled') ? [] : [{ keys: ['↵'], label: 'Save rule', run: save }]),
      { keys: ['Esc'], label: leaves(), run: () => close() },
    ],
  });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    } else if (e.key === 'Enter' && !e.target.closest?.('button')) {
      // Enter saves from the panel and from any field; on a button it
      // presses the button.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      // slk's rule came into the fields on its own: an Enter within the
      // still time of it (the Enter that opened the dialog, pressed
      // again) saves no rule he has not read. Nothing else holds Enter
      // back: the count answering his typing does not, nor a field he
      // opened, nor slk's reason for a save it refused.
      if (e.timeStamp - at.filledAt < fillStill) return void slk.toast('slk just filled in the rule. Read it, then press Enter again.', 'refused');
      // A rule that lacks only its name: Enter goes to the name, which
      // the note beside it already asks for.
      if (lacks() === 'name') return void slk.cursor(field('name'), null, { scroll: false });
      save();
    }
  }, true);

  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    // A press on Save while the rule lacks only its name goes to the name.
    if (b?.matches('.fd-save') && at && lacks() === 'name') return void slk.cursor(field('name'), null, { scroll: false });
    if (!b || !at || b.getAttribute('aria-disabled') === 'true') return;
    if (b.matches('.fd-cancel')) return close();
    if (b.matches('.fd-save')) return save();
    if (b.matches('.fd-more')) return more(b.getAttribute('aria-expanded') !== 'true');
    if (b.dataset.sender) at.sender = b.dataset.sender;
    else if (b.dataset.where) at.where = b.dataset.where;
    else if (b.dataset.show) at.show = b.dataset.show;
    else return;
    say('');
    sync();
    ask();
  });
  // A tick asks at once; a letter asks a moment after the last one, and
  // ticks the condition whose words it is.
  fields.addEventListener('change', (e) => {
    if (!at || e.target.type !== 'checkbox') return;
    say('');
    sync();
    ask();
  });
  fields.addEventListener('input', (e) => {
    if (!at || e.target.type !== 'text') return;
    const tick = e.target.name.endsWith('-words') ? field(e.target.name.slice(0, -6)) : null;
    if (tick && e.target.value.trim()) tick.checked = true;
    e.target.removeAttribute('aria-invalid');
    say('');
    sync();
    askSoon();
  });
  slk.folddialog = { like, blank, edit };
})();
