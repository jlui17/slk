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
  // slk's refusal of a join asked with no name for a channel it has since
  // learned the name of (gui.MentionNowKnown): the next question names it.
  const nowKnown = /^slk now knows this channel as #(.+)\. Ask again\.$/;
  const learned = new Map(); // channel id -> slk's name, from nowKnown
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
  // with the open's token).
  async function open(msg, channel, name, join) {
    const id = newID();
    notes.delete(msg.id);
    redraw();
    const sent = slk.post({ type: 'open-mentioned-channel', id, ...slk.target(msg), mentioned: channel, name, join });
    const since = late.of(id);
    const res = await sent;
    if (res?.status !== 202) {
      note(msg.id, 'failed', res?.text || 'slk did not answer. Look at slk, then open the channel again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'refused' && reason === joinAsk && !join) {
        const said = name ? `You are not in #${name}.` : 'You are not in this channel, and slk does not know its name.';
        el.setAttribute('aria-label', `${said} Join it and open it?`);
        el.querySelector('b').textContent = said;
        ask({
          msg, el, focus: no, since, target: `join ${channel}`,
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
