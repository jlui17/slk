  // ---------- The moves ----------

  // send posts an action on the thread the part was drawn for; a refusal
  // or failure says why in a toast, with what still() says after it if
  // given, and failed(), if given, runs then. heard(state, reason), if
  // given, hears each word of slk's on it.
  // on is slk.post's: null from the box's button, whose next press is
  // another request (other words, Queue then Interrupt), and from the
  // two moves that say their own wait, the interrupt (on every Interrupt
  // of the box) and a choice of an option (on its chip), so the page's
  // sign neither holds the button back nor draws beside theirs. from is
  // the box whose words it sends: the page's send guard keeps back the
  // first one after slk gave the box another thread's session (page.js,
  // retargeted).
  async function send(type, fields = {}, failed = null, heard = null, still = null, on = undefined, from = null) {
    const [channel, ts] = key().split('/');
    const id = newID();
    const says = (why) => [why, still?.()].filter(Boolean).join(' ');
    const res = await slk.post({ type, id, team: root.dataset.team, channel, thread: ts, message: '', ...fields }, { on, field: from });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        heard?.(state, reason);
        if (state !== 'refused' && state !== 'failed') return;
        slk.toast(says(reason), state);
        failed?.();
      });
      return true;
    }
    const why = res?.text || 'slk did not answer. Look at slk, then try again.';
    heard?.('failed', why);
    slk.toast(says(why), 'failed');
    failed?.();
    return false;
  }
  // A start or a continue on a thread listed without a pin pins it (a
  // session needs a pin): its row goes under "Pinned" in the press's own
  // frame, dim until slk answers, as f moves it (pinned.js, moveEarly).
  // null for a pinned thread.
  const pinsEarly = () => slk.pinnedList?.moveEarly(key(), 'pinned') || null;

  // readOptions asks slk for the thread's kept options, which the row
  // before a session shows and a first message starts with. unread holds
  // the threads (boxKey) where slk refused the last ask or failed it,
  // with its reason: Enter there asks again (submit).
  const unread = new Map();
  function readOptions() {
    const k = boxKey();
    unread.delete(k);
    send('read-session-options', {}, null, (state, reason) => {
      if (state === 'refused' || state === 'failed') unread.set(k, reason);
    });
  }

  // ---------- His message, before slk has it ----------

  // A prompt he sends shows at once where slk will draw it, at the
  // transcript's end above the line that says what runs now: his bubble
  // an outline with the quiet ink, a dotted ring at its left, outside
  // its box (session.css): the ring the panel has for what slk does not
  // know yet, grey and still, so one thing turns in the transcript while
  // a turn works. slk's draw with the message in it takes the bubble's
  // place, the same box at the same place: slk counts his prompts in the
  // part (data-prompts), and the page's own bubble goes when that count
  // has passed what it was when he sent it, or at slk's first draw after
  // it said it took the message. When slk refuses it or fails (send
  // hears it), the ring goes and a line comes under the bubble, in the
  // transcript's column: a triangle, "Not sent." in amber and slk's
  // reason, whole at every width (the key line's toast, which says it
  // too where submit gives the words back, is cut in a narrow window and
  // goes after a while). The bubble keeps its box, and no line over it
  // moves. The same when slk says nothing of it for sendWaitMs: slk
  // gives the host 10 s to answer a request, so that long without a
  // word is a slk that started again
  // and will not name the request. A message slk has counted by then
  // was sent, whatever slk said of the request or did not: its bubble is
  // slk's, nothing says "Not sent", and no words go back into the box.
  // The count is on the thread's part, so the wait's end is judged with
  // that thread in the panel (overdue), and slk keeps the count across
  // its own restart (claudesession.EncodeItems). A message that was not
  // sent stays where it stood, as the session's lines come under it,
  // until his next message on the thread.
  const sent = new Map(); // thread -> his messages slk has not drawn: { text, state: 'sending' | 'taken' | 'failed', why, had, at, on, late, lost, began }
  const sendWaitMs = 30000;
  const lostWords = 'slk did not say whether it took your message. Look at the session before you send it again.';
  const ringShape = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>';
  const triangleShape = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/><path d="M8 6.6v3M8 11.3v.1"/></svg>';
  const slkTalk = () => [...(slot('talk')?.children || [])];
  const prompts = () => Number(root?.dataset.prompts) || 0;
  // What stands at the transcript's end whatever comes: the line that
  // says what runs now, and the background line.
  const endOf = (els) => {
    let at = els.length;
    while (at > 0 && els[at - 1].matches('.sp-working, .sp-wants, .sp-workfold, p.sp-work')) at--;
    return at;
  };
  const sentEl = (m) => {
    const failed = m.state === 'failed';
    const you = make('div', failed ? 'sp-you sp-pending sp-unsent' : 'sp-you sp-pending');
    const p = document.createElement('p');
    m.text.split('\n').forEach((line, i) => p.append(...(i ? [document.createElement('br'), line] : [line])));
    const mark = make('span', failed ? 'sp-sendmark sp-notsent' : 'sp-sendmark');
    mark.innerHTML = failed ? triangleShape : ringShape;
    if (failed) {
      const says = document.createElement('span');
      says.append(Object.assign(document.createElement('b'), { textContent: 'Not sent.' }), ` ${m.why}`);
      mark.append(says);
    }
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', failed ? `Not sent. ${m.why}` : 'Sending');
    mark.title = failed ? `Not sent. ${m.why}` : 'Sending: slk has not said yet that it took this message';
    you.append(p, mark);
    return you;
  };
  // placeSent puts them among next, the transcript slk drew: one slk has
  // drawn by now is left out for good.
  const drewSent = () => {
    const list = sent.get(key());
    if (!list) return [];
    // A first message is slk's once slk draws another session than the
    // one he sent it beside (or beside none): it is that session's first.
    const drew = (m) => (m.began === undefined ? prompts() > m.had : m.began !== (root.dataset.began || ''));
    const left = list.filter((m) => !drew(m) && !(m.state === 'taken' && root !== m.on));
    for (const m of list) if (m.state === 'sending' && !left.includes(m)) m.state = 'taken'; // slk counted it
    if (left.length) sent.set(key(), left);
    else sent.delete(key());
    return left;
  };
  // starting says a start of his is on its way on the shown thread: his
  // first message, or the follow's (showSent with first), from his Enter
  // or his press until slk draws the session it started (drewSent takes
  // the message out), refuses it, or says nothing in time (settleSent).
  // While it is, the panel shows the start as taken: the head and the
  // thread header's control say Starting where Working will stand (slk's
  // own word, which the part holds in no slot), the follow and the card
  // are gone (a second press would start a second session), and the box
  // says that it is starting and keeps his next message's words, which
  // Enter sends once the session runs.
  const starting = () => drawn() && (sent.get(key()) || []).some((m) => m.first && m.state !== 'failed');
  // continuing says a continue of his is on its way for the stopped
  // session shown: his c, or his message that resumes it, from the press
  // until slk draws the session again after it said it took the
  // continue (as a start: a part drawn after its done), refuses it, or
  // says nothing in time. While it is, the panel shows the continue as
  // taken, as it shows a start: the head and the thread header's chip
  // say Continuing where Working will stand (slk's own word, which the
  // part holds in no slot), the card is gone, c continues nothing more,
  // and the box says that it is continuing and keeps his next message's
  // words. continuingOn holds, by thread, the session it was pressed
  // beside (data-began), his message if one continued it (m), and the
  // part slk's done was heard on (on).
  const continuingOn = new Map();
  const continueLive = () => {
    const c = continuingOn.get(key());
    if (!c || root.dataset.state !== 'stopped' || c.began !== (root.dataset.began || '') || !root.querySelector(':scope > [data-continuing]')) return false;
    if (c.m) return c.m.state !== 'failed' && (sent.get(key()) || []).includes(c.m);
    return !c.late && !(c.on && c.on !== root);
  };
  const continuing = () => drawn() && !newPart() && continueLive();
  // continueSent keeps that a continue was sent on the shown thread, with
  // his message m if one carried it, and returns what hears slk's word
  // on a c: a refusal ends it at once (send says why in a toast).
  const continueSent = (m = null) => {
    const k = key();
    const c = { began: root.dataset.began || '', m, on: null, late: false };
    continuingOn.set(k, c);
    if (!m) {
      setTimeout(() => {
        if (continuingOn.get(k) !== c || c.on) return;
        c.late = true;
        if (key() === k) {
          draw();
          slk.keyline();
        }
      }, sendWaitMs);
    }
    return (state) => {
      if (continuingOn.get(k) !== c || state === 'pending') return;
      if (state === 'done') c.on = root;
      else continuingOn.delete(k);
      if (key() === k) {
        draw();
        slk.keyline();
      }
    };
  };
  const placeSent = (next) => {
    const left = drewSent();
    if (!left.length) return;
    const end = endOf(next);
    left.forEach((m, added) => next.splice((m.state === 'failed' ? Math.min(m.at, end) : end) + added, 0, sentEl(m)));
  };
  // showSent keeps text as sent, for the draw that follows (submit's,
  // with the transcript at its end); settleSent hears what slk says of
  // it. lost() runs when slk says nothing in time. first says the message
  // starts a session: began is then the session it was sent beside.
  const showSent = (text, lost, first = false, follow = false) => {
    const k = key();
    const list = (sent.get(k) || []).filter((m) => m.state !== 'failed');
    const m = { text, state: 'sending', why: '', had: prompts() + list.length, at: 0, on: null, late: false, lost, began: first ? root.dataset.began || '' : undefined, first, follow, of: k };
    sent.set(k, [...list, m]);
    setTimeout(() => {
      m.late = true;
      if (key() === k) draw(); // which takes out what slk has counted, then gives up on the rest (overdue)
    }, sendWaitMs);
    return m;
  };
  // overdue gives up on the shown thread's messages slk said nothing of
  // in time; draw runs it once placeSent has taken out the ones slk
  // counted.
  const overdue = () => {
    for (const m of sent.get(key()) || []) {
      if (m.state !== 'sending' || !m.late) continue;
      settleSent(m, 'failed', lostWords);
      slk.toast(lostWords, 'failed');
      m.lost();
    }
  };
  // slk's done is heard for a message the wait gave up on too: slk has
  // it after all, and its own draw shows it.
  // A start that failed is no longer on its way (starting): the head goes
  // back to the name alone and the follow comes back, in the draw that
  // marks his words Not sent (submit gives them back to the box). The
  // follow's own message was never his to send again: it goes whole, and
  // the toast says why.
  const settleSent = (m, state, reason) => {
    if (state === 'pending') return;
    if (state === 'done') [m.state, m.on] = ['taken', root];
    else if (m.state !== 'failed') {
      [m.state, m.why, m.at] = ['failed', reason, endOf(slkTalk())];
      if (m.follow) sent.set(m.of, (sent.get(m.of) || []).filter((x) => x !== m));
    }
    draw();
    slk.keyline();
  };

