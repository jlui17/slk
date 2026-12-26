// The columns: the channel's and the thread's, by the frame's rule
// (slk.layout.besideFrom). With no thread open in slk the channel shows
// alone; with one open, the thread sits beside the channel from
// besideFrom and takes its place under it. The page shows what slk shows:
// going back or closing the thread here closes it in slk, and the page
// follows. The keyboard (slk.col) goes to a thread that opens on the
// reader's ask (one the reader went on from, or that slk opened of its
// own accord, leaves it where it is), comes back to the channel when the
// thread closes, and h and l move it between the list and the columns
// that show.
const frame = document.getElementById('frame');
const wideQuery = matchMedia(`(min-width: ${slk.layout.besideFrom}px)`);
const narrowQuery = matchMedia('(max-width: 899px)'); // P1.5's one-column width (picker.css)
const threadHidden = () => !!slk.picker?.slackLike() && narrowQuery.matches && slk.col === channel && shown().thread !== '' && !thread.closest('.col').getClientRects().length;

// shown says what the page shows now: a conversation (even a line saying
// what slk shows instead), and the open thread's key ('' for none). Under
// besideFrom a view of the page's own (search, views.js) takes the
// column back from the thread while it shows.
// The picker (picker.js) shows no thread: its right column is the
// preview.
function shown() {
  const covered = (frame.classList.contains('covered') && !wideQuery.matches) || slk.picker?.hidesThread();
  return { channel: !!channel.firstElementChild, thread: covered ? '' : thread.firstElementChild?.dataset.thread || '' };
}

// keyboardColumn is where the keyboard goes: a thread that just opened
// takes it, and a column that is not shown gives it up.
let lastThread = '';
// A thread opens on the page's ask: Enter on a message, a row of a view
// (the Inbox's too), a search result, a jump, a pin, a pinned thread's
// row, a link button on an app's Home. The keyboard goes to it with that
// ask's token (slk.late), as slk's focus goes to the thread it opens. A
// link in a message (open-link) is no ask: slk opens its thread and keeps
// its focus (threadPage.linkNav, internal/ui/reducer_links_fork.go).
const threadOpened = slk.late('thread', { asks: ['open-thread', 'threads-open', 'activity-open', 'drafts-open', 'inbox-open', 'open-search-result', 'jump-to-mark', 'back-jump', 'pins-open', 'apphome-press', 'open-pinned-thread', 'pin-thread'] });
// One closes on q (or its ✕, or its back link): the keyboard leaves it
// with that ask's token, so his next key goes where it went.
const threadClosed = slk.late('thread close', { asks: ['close-thread'] });
// P1.5: in the Slack and pick views the columns under besideFrom are
// picker.js's rooms, which show the keyboard's column, so there the
// thread does not take the channel's place and the keyboard stays.
function keyboardColumn(s, opened) {
  if (!s.channel) return thread;
  // The thread view draws no conversation (look-t3-pinned.css): when its
  // thread closes, his keys stay in the thread's column, where the view
  // says no thread is open.
  if (!s.thread) return frame.dataset.view === 'thread' && document.documentElement.dataset.look === 't3' ? thread : channel;
  if (opened || (!wideQuery.matches && !slk.picker?.slackLike())) return thread;
  return slk.col;
}

// placeOf is where each stream was scrolled to when last shown, and in
// which conversation or thread: another one opens at its newest message.
// A scroll keeps it, as a window change can hide a column too.
const placeOf = new Map();
function noteColumnPlace(col, s) {
  const h = s.clientHeight;
  if (h) placeOf.set(s, { conv: col.firstElementChild?.dataset.thread, top: s.scrollTop, bottom: s.scrollTop + h >= s.scrollHeight - 4 });
  return h;
}
for (const [col, s] of [[channel, chanStream], [thread, stream]]) s.addEventListener('scroll', () => noteColumnPlace(col, s), { passive: true });

// keepPlaces runs change, which may hide or show the columns cols, and
// gives a column shown again the place it had: a column the frame hides
// loses its scroll.
function keepPlaces(change, cols) {
  const was = cols.map(([col, s]) => noteColumnPlace(col, s));
  change();
  cols.forEach(([col, s], i) => {
    if (was[i] || !s.clientHeight) return;
    const p = placeOf.get(s);
    const keep = p && p.conv === col.firstElementChild?.dataset.thread && !p.bottom;
    slk.ownScroll(s, (el) => { el.scrollTop = keep ? p.top : el.scrollHeight; });
  });
}
// P1.5: in a narrow window the Slack and pick views show the keyboard's
// column (picker.js's data-room), and either column can come back.
slk.keepPlaces = (change) => keepPlaces(change, [[channel, chanStream], [thread, stream]]);

// The frame's classes, the page's title, and the thread header's back
// link and close button follow every batch of parts. The close button is
// one element, left in the header through a redraw of the marks (as
// header.js leaves its ⋯): a press a commit of slk's spans keeps its
// click. It says the thread it closes (data-for), so the button for
// another thread is another control.
const closeButton = document.createElement('button');
closeButton.type = 'button';
closeButton.className = 'x';
closeButton.title = 'Close thread   q';
closeButton.setAttribute('aria-label', 'Close thread');
closeButton.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
const columns = {
  clear() {},
  apply() {
    const s = shown();
    const opened = s.thread !== '' && s.thread !== lastThread;
    const closed = !s.thread && !!lastThread && !slk.picker?.hidesThread();
    // The channel's place is kept while a thread takes its column, and
    // given back after.
    keepPlaces(() => {
      frame.classList.toggle('has-channel', s.channel);
      frame.classList.toggle('has-thread', s.thread !== '');
      // P1.5: a thread slk opens takes the narrow Slack view's one
      // column (picker.css), as it takes the channel's place in the slk
      // look, and the keyboard follows it there.
      if (opened && slk.picker?.slackLike()) frame.dataset.room = 'right';
    }, [[channel, chanStream]]);
    slk.focusColumn(keyboardColumn(s, opened), opened ? threadOpened.since() : closed ? threadClosed.since() : null);
    if (!slk.picker?.hidesThread()) lastThread = s.thread; // the thread hidden under the picker is no new one after it
    const inner = s.channel && s.thread ? head.firstElementChild : null;
    const place = slk.place(thread.firstElementChild);
    if (!inner) closeButton.remove();
    else {
      if (closeButton.dataset.for !== place) closeButton.dataset.for = place;
      if (closeButton.parentElement !== inner) inner.append(closeButton);
    }
    if (!s.channel) return;
    const title = (s.thread ? head : chanHead).firstElementChild?.dataset.title;
    document.title = title || 'slk';
    // The back link names where q goes back to: the view slk shows in the
    // channel column (a thread opened from Threads), else the channel,
    // which its tooltip calls what slk's header does (data-back). In a
    // narrow window it closes the thread, so it names its thread as the
    // close button does (data-for): slk leaves it in the page when
    // another thread's header reads the same.
    const where = head.querySelector('.where');
    if (where) {
      where.dataset.channel ??= where.textContent;
      const view = slk.viewTitle?.();
      where.textContent = view || where.dataset.channel;
      where.setAttribute('role', 'button');
      if (where.dataset.for !== place) where.dataset.for = place;
      const back = view || head.firstElementChild.dataset.back;
      where.title = back ? `Back to ${back}   q` : '';
    }
  },
};
slk.marks.push(columns);

wideQuery.addEventListener('change', () => {
  const was = slk.col;
  columns.clear();
  columns.apply();
  slk.focusColumn(keyboardColumn(shown(), false));
  if (slk.col !== was) slk.windowMoved();
  slk.keyline();
});

// places are where the keyboard can be, left to right as the frame shows
// them: the pinned threads' sidebar (pinned.js), the channel list
// (list.js), the channel, and the thread, or the picker's preview in its
// place (picker.js), then the open thread's Claude Code panel
// (session.js). In a view of the pinned frame (look-t3-pinned.css)
// a slot the view hides is no place (a column the view hides, not a
// stream a cover of the page's own hides inside it). In the Slack and
// pick views a narrow window shows only some of the columns, those
// round the keyboard (picker.css): each is a place all the same.
function places() {
  const s = shown();
  const slack = slk.picker?.slackLike();
  const hides = (el) => !!frame.dataset.view && !slack && !(el.closest('.col') || el).getClientRects().length;
  const out = slk.pinnedList?.reachable() ? ['pinned'] : [];
  if (slk.list?.shown() && !hides(list)) out.push('list');
  if (s.channel && (!s.thread || wideQuery.matches || slack) && !slk.zoomed?.() && !hides(channel)) out.push(channel); // zoom.js hides it
  if (slk.picker?.place()) out.push('preview');
  else if (!s.channel || s.thread) out.push(thread);
  if (slk.session?.reachable()) out.push('session');
  return out;
}

// keyboardPlace is the place the keyboard is in, as places names it.
const keyboardPlace = () => (slk.pinnedList?.active() ? 'pinned' : slk.list?.active() ? 'list' : slk.picker?.active() ? 'preview' : slk.session?.active() ? 'session' : slk.col);

// leftOf and rightOf are where h and l take the keyboard, as slk's h and
// l move between its panes: l goes on round to the first, h stops at the
// leftmost side list (the pinned sidebar, else the channel list), and
// with neither both go round. null: nowhere else.
function step(d) {
  const all = places();
  const i = all.indexOf(keyboardPlace());
  if (all.length < 2 || i < 0) return null;
  if (d < 0 && (all[0] === 'list' || all[0] === 'pinned')) return i > 0 ? all[i - 1] : null;
  return all[(i + d + all.length) % all.length];
}
function go(p) {
  if (!p) return;
  if (p === 'session') return slk.session.enter();
  slk.session?.leave();
  if (p === 'pinned') return slk.pinnedList.enter();
  slk.pinnedList?.leave();
  if (p === 'list') return slk.list.enter();
  slk.list?.leave();
  if (p === 'preview') return slk.picker.enter();
  slk.picker?.leave();
  slk.focusColumn(p);
}
slk.columns = { places, step, go, at: keyboardPlace };

for (const [name, key, arrow, d, order] of [['column-left', 'h', 'ArrowLeft', -1, 95], ['column-right', 'l', 'ArrowRight', 1, 96]]) {
  slk.action({
    name,
    label: 'Move between columns',
    hint: 'Columns',
    key,
    order,
    // P1.5 and P1.6 joined: under 900 px plain Slack shows one column,
    // so while the keyboard is in the conversation and the open thread is
    // hidden, the way to it comes right after Move on the key line, where
    // the selected message's keys would cut it. Elsewhere the line is as
    // before (a message's D Delete still shows at 760, edit.mjs).
    get line() {
      return threadHidden() ? 6 : undefined;
    },
    group: 'Move',
    inList: true,
    applies: () => step(d) !== null,
    run: () => go(step(d)),
  });
  slk.key(arrow, () => go(step(d)));
}

// say puts a line under the thread's header for a while, where q, the
// back link and ✕ act: why slk did not close the thread.
const headNote = document.createElement('p');
headNote.className = 'note head-note';
headNote.setAttribute('role', 'status');
head.after(headNote);
let saying = 0;
function say(text, kind) {
  headNote.textContent = text;
  headNote.dataset.kind = kind;
  clearTimeout(saying);
  saying = setTimeout(() => { headNote.textContent = ''; }, 6000);
}

// closingThread is the thread a close was asked for, until slk answers
// it, he stops waiting for it (Esc: the same q asks again) or closeBound
// passes: while it is going, the key line names no key of it (q itself,
// Reply, and the thread's state's, threadstate.js). closingEnds ends it
// for the request closingID.
let closingThread = '';
let closingID = '';
let closingEnds = null;
const closeBound = 10_000;
slk.stoppedWaiting((id) => id === closingID && closingEnds?.()); // page.js, giveUpWait
slk.threadClosing = () => closingThread !== '' && closingThread === thread.firstElementChild?.dataset.thread;
// The frame says so, for the head's key caps (threadstate.css): after
// every batch too, since the thread the page shows may be another by then.
const drawClosing = () => frameEl.classList.toggle('thread-closing', slk.threadClosing());
slk.marks.push({ clear() {}, apply: drawClosing });

// closeThread asks slk to close the thread the page shows, as q does in
// slk.
async function closeThread() {
  const root = thread.firstElementChild?.dataset || {};
  if (!root.thread) return;
  const [ch, ts] = root.thread.split('/');
  say('', '');
  const id = newID();
  const key = root.thread;
  const closed = () => {
    clearTimeout(bound);
    if (closingThread !== key) return;
    closingThread = '';
    drawClosing();
    slk.keyline();
  };
  const bound = setTimeout(closed, closeBound);
  closingThread = key;
  [closingID, closingEnds] = [id, closed];
  drawClosing();
  slk.keyline();
  // A thread the sidebar lists without a pin leaves it with the close
  // (pinned.js), in the same act: slk is asked for that first, while its
  // place is the one this act names, and for the close once it has
  // taken that (after), so the close's move of slk's place refuses
  // neither.
  const unlisted = slk.pinnedList?.closeUnpinned(root.thread) || null;
  const res = await slk.post({ type: 'close-thread', id, team: root.team || '', channel: ch, thread: ts, message: '' }, unlisted ? { after: unlisted } : {});
  if (res?.status === 202) {
    slk.track(id, (state, reason) => {
      if (state !== 'pending') closed();
      if (state === 'refused' || state === 'failed') say(reason, state);
    });
    return;
  }
  closed();
  say(res?.text || 'slk did not answer. Press q or ✕ again.', 'failed');
}

// q closes the thread, the header's back link and ✕ too.
slk.action({
  name: 'close-thread',
  label: 'Close thread',
  key: 'q',
  order: 90,
  group: 'Thread',
  applies: () => shown().channel && shown().thread !== '' && !slk.threadClosing(),
  run: closeThread,
});
head.addEventListener('click', (e) => {
  if (e.target.closest('.x') || (e.target.closest('.where') && !wideQuery.matches)) closeThread();
});
