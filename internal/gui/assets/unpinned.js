// The thread view takes any thread, pinned or not (docs/fork.md, "Open
// threads show in the sidebar"). In the t3 look t, and the button in the
// thread's header, show the open thread in the thread view: it fills the
// room right of the sidebar and has a row there, its pinned row or a row
// under "Not pinned". The sidebar draws that row at once, in his act
// (pinned.js, showEarly), dim until slk lists the thread (show-thread-full),
// so the row is there after a reload and in every slk on the cache. In
// the thread view t goes back to the Slack view, the thread at its
// right, and the row stays until he closes the thread (q) or pins it.
// The slk look has no views: t is zoom.js's full screen there, and in
// the picker's view too.
//
// What he opens from the thread view lands where he sees it. A Slack
// link's thread fills the view, with its row in the sidebar at once
// (opening), and the linked message is selected (landing.js). What is no
// thread, a conversation from Jump or a linked message that has none,
// shows in the Slack view (toSlack): the thread view would hide it.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const view = () => frameEl.dataset.view || '';
  const applies = () => document.documentElement.dataset.look === 't3' && (view() === 'slack' || view() === 'thread');
  const on = () => view() === 'thread';

  // list has slk list the thread t, which is not pinned. One with no row
  // gets its row now, drawn as waiting until slk lists it, and the row
  // goes with slk's words if slk refuses. One listed already keeps its
  // row where it is (a row keeps the place it came in at), and slk hears
  // he opened it again, which counts for which thread a sixth pushes
  // out.
  async function list(t) {
    if (!t.listed) slk.pinnedList?.showEarly({ ...t, waits: true });
    const id = newID();
    const res = await slk.post({ type: 'show-thread-full', id, team: t.team, channel: t.channel, thread: t.thread, message: '' });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state !== 'refused' && state !== 'failed') return;
        slk.pinnedList?.dropEarly(t.key);
        slk.toast(reason, state);
      });
      return;
    }
    slk.pinnedList?.dropEarly(t.key);
    slk.toast(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
  }

  // show is t in the Slack view: the thread view, the keyboard in the
  // thread, and a row for a thread that has none.
  function show() {
    const key = thread.firstElementChild?.dataset.thread;
    if (!key || !slk.pinned.view('thread')) return;
    slk.pinnedList?.leave();
    slk.list?.leave();
    slk.focusColumn(thread);
    const t = slk.threadState?.thread();
    if (t && t.key === key && !t.pinned) list(t);
  }

  function toggle() {
    if (on()) slk.pinned.view('slack');
    else show();
    slk.redrawMarks(); // the header's button says where t goes now
    slk.keyline();
  }

  // opening is a Slack link (url) he opens from the thread view: the
  // sidebar draws a row for the thread the link names, saying "Opening…"
  // and drawn as waiting, until slk lists the thread, opens a message
  // that has no thread, or refuses (done). null outside the thread view.
  const linkGlyph = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M7 9a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8M9 7a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.8-.8"/></svg>';
  function opening(url) {
    if (!applies() || !on()) return null;
    const u = new URL(url);
    const [, channel, p] = u.pathname.match(/^\/archives\/([A-Z0-9]+)\/p(\d+)$/i) || [];
    if (!channel) return { done() {} };
    // A link to a reply names its thread; one to any other message names
    // the message, which is the thread's root when it has one.
    const ts = u.searchParams.get('thread_ts') || `${p.slice(0, -6)}.${p.slice(-6)}`;
    const key = `${channel}/${ts}`;
    slk.pinnedList?.showEarly({ key, channel, thread: ts, title: 'Opening…', where: u.hostname.replace(/\.slack\.com$/, ''), glyph: linkGlyph, text: '', waits: true });
    return { done: () => slk.pinnedList?.dropEarly(key) };
  }

  // toSlack shows the Slack view in place of the thread view: inside his
  // act, or with since (slk.may). With since slk has moved already, while
  // the thread view hid the conversation, so his keys go to it now.
  // slkMoved says slk has moved to a conversation (a walk): the Slack
  // view shows whatever he did since (slk.pinned.view), and keys he had
  // in the thread go to the conversation as the thread closes
  // (slk.focusColumn: the keyboard's column no longer shows).
  function toSlack(since = null, slkMoved = false) {
    if (!applies() || !on() || !slk.pinned.view('slack', since, slkMoved)) return;
    if (since) slk.focusColumn(channel, since);
    slk.redrawMarks();
    slk.keyline();
  }

  slk.threadFull = { applies, on, toggle, opening, toSlack };
})();
