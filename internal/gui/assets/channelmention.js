// A #channel mention opens the channel in slk: a click, or Enter on a
// mention the cursor is on (Tab reaches it). A channel the user is in
// opens at once. One they are not in is asked about first, under the
// message, with Cancel focused: only Join has slk join it and open it,
// because a join shows to everyone in the channel. slk's terminal click
// joins without asking; the page is more careful on purpose, as the
// Slack app previews such a channel rather than join it. slk refusing,
// or Slack refusing the join, says why under the message.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // slk's refusal of a mention that would join without the user's yes
  // (gui.MentionJoinAsk); the page asks on it.
  const joinAsk = 'You are not in that channel. slk joins it only after you confirm.';
  // The same refusal for a channel slk had no name for at the click: slk
  // asked Slack what it is called and says the name with it
  // (gui.MentionJoinAskNamed), so the question names the channel.
  const joinAskNamed = /^You are not in #(.+)\. slk joins it only after you confirm\.$/;
  // slk's refusal of a join asked with no name for a channel it has since
  // learned the name of (gui.MentionNowKnown): the next question names it.
  const nowKnown = /^slk now knows this channel as #(.+)\. Ask again\.$/;
  const learned = new Map(); // channel id -> slk's name, from nowKnown
  const unanswered = new Set(); // "message channel" of each open with no join slk has not answered
  // The question, made once and put under the message the mention is in.
  // It names the channel by slk's own name for it (the mention's
  // data-name), never the label the message's author wrote.
  const el = document.createElement('div');
  el.className = 'notice ask-join';
  el.setAttribute('role', 'alertdialog');
  el.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg>'
    + '<span class="txt"><b></b> Join it and open it?</span>'
    + '<span class="do"><button type="button" class="btn main yes">Join</button>'
    + '<button type="button" class="btn no">Cancel <kbd>Esc</kbd></button></span>';
  const yes = el.querySelector('.yes');
  const no = el.querySelector('.no');
  const ask = slk.ask.kind('join');
  const late = slk.late('join question', { asks: ['open-mentioned-channel'] });

  // open asks slk to open the mention's channel; join says the user said
  // yes to joining it. slk's refusal of one asked with no yes is the
  // question, asked only if the reader did nothing since and the message
  // is still selected and on screen when slk's answer comes (slk.ask,
  // with the open's token). For a channel slk has no name for, slk asks
  // Slack for the name first: a note says so while it waits, and the
  // refusal then carries the name the question shows.
  async function open(msg, channel, name, join) {
    // A mention opened again while slk has not answered its open (it is
    // asking Slack for the name) is not sent again: one question to
    // Slack, one line under the message.
    const key = `${msg.id} ${channel}`;
    if (!join && unanswered.has(key)) return;
    const id = newID();
    notes.delete(msg.id);
    redraw();
    if (!join) unanswered.add(key);
    const sent = slk.post({ type: 'open-mentioned-channel', id, ...slk.target(msg), mentioned: channel, name, join });
    const since = late.of(id);
    const res = await sent;
    if (res?.status !== 202) {
      unanswered.delete(key);
      note(msg.id, 'failed', res?.text || 'slk did not answer. Look at slk, then open the channel again.');
      return;
    }
    let asking = null; // the note that says slk is asking Slack for the name
    slk.track(id, (state, reason) => {
      if (state === 'pending') {
        // An open with no join waits only while slk asks Slack what the
        // channel is called.
        if (!join) asking ??= note(msg.id, 'busy', 'Asking Slack what that channel is called…');
        return;
      }
      if (!join) unanswered.delete(key);
      const named = state === 'refused' && !join && reason.match(joinAskNamed);
      if (named) {
        name = named[1];
        learned.set(channel, name);
      }
      if (asking && notes.get(msg.id) === asking) {
        notes.delete(msg.id);
        redraw();
      }
      if (state === 'refused' && (reason === joinAsk || named) && !join) {
        const said = name ? `You are not in #${name}.` : 'You are not in this channel, and slk does not know its name.';
        // Every mention shares the one question element, so its words
        // are written where it is put: only once this question opens. An
        // answer that comes after he went on opens none (slk.ask), and
        // the question open for another mention keeps its own words.
        const under = slk.ask.under(msg);
        ask({
          msg, el, focus: no, since, target: `join ${channel}`,
          put: (q) => {
            q.setAttribute('aria-label', `${said} Join it and open it?`);
            q.querySelector('b').textContent = said;
            return under(q);
          },
          missed: 'You went on before slk answered, so nothing was asked. Open the mention again to join it.',
          answers: [{ label: 'Join', button: yes, sends: 'open-mentioned-channel', run: () => open(msg, channel, name, true) }],
          dismiss: { label: 'Cancel', button: no },
        });
      } else if (state === 'refused' || state === 'failed') {
        const known = state === 'refused' && reason.match(nowKnown);
        if (known) learned.set(channel, known[1]);
        note(msg.id, state, reason);
      }
    });
  }

  // A click on a mention selects its message, as a click on the message
  // does, and opens the channel.
  function mentionClicked(b) {
    const m = b.closest('article.msg');
    if (!m) return;
    select(m);
    open(slk.message(m), b.dataset.channel, b.dataset.name || learned.get(b.dataset.channel) || '', false);
  }

  const mentionIn = (e) => e?.closest?.('.stream-in button.mention[data-channel]');
  for (const col of document.querySelectorAll('.stream-in')) col.addEventListener('click', (e) => {
    const b = mentionIn(e.target);
    if (!b || e.button !== 0) return;
    e.preventDefault();
    mentionClicked(b);
  });

  // Enter on a mention the cursor is on opens it, ahead of the page's own
  // Enter, which opens the selected message's thread.
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.key !== 'Enter' || slk.top()) return;
    const b = mentionIn(document.activeElement);
    if (!b) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    mentionClicked(b);
  }, true);
})();
