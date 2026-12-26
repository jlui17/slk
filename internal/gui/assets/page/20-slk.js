let keyboardCol = document.getElementById('thread'); // slk.col
let supposed = null; // the place slk.supposeKeys asks about, while it asks
const slk = {
  parts: new Map(), // name -> { apply, seen }
  actions: [],
  keys: [],
  modes: [],
  mores: [],
  layers: [],
  marks: [],
  // letsThrough holds, for each part that takes the plain keys ahead
  // of the page (the sidebar, the Claude Code panel, the New thread
  // picker's preview, the Inbox), a function that gives the keys the
  // part leaves to the page while the keyboard is in it, and null while
  // it is not: the list of actions shows a row of Everywhere its key
  // only where pressing the key there runs it (slk.runnable).
  letsThrough: [],

  // Two of the three layout choices: a second column shows from
  // besideFrom (the frame is .wide), and under it a thread takes the
  // channel's place; under listNarrowUnder the channel list is narrower
  // (the frame is .narrow) and Ctrl+B hides it at every width. The third,
  // the box fixed at the bottom of its column, is #compose's place in
  // index.html.
  layout: { besideFrom: 1280, listNarrowUnder: 1000 },

  // part registers the code that shows a part: apply gets the part's
  // HTML parsed, as a DocumentFragment. Parts apply in the order they
  // were registered.
  part(name, apply) {
    this.parts.set(name, { apply, seen: undefined });
  },

  // action registers what an action is: { name, label, hint (its
  // shorter label in the key line, if any), key, icon (the
  // inside of a 16x16 SVG), order (place on the bar and in the key
  // line, and its priority there: the line drops hints from its end
  // until the rest fit), line (its place in the key line when that is
  // not its order), stays (its hint is not one the line drops: keyline),
  // group (in All keys), applies(msg), run(msg) }. msg is the message it acts on, as
  // slk.message gives it, or null with no message selected; an action
  // that needs a message applies to no null. Actions that apply show as
  // buttons on the selected and the hovered message, if they have an
  // icon, and in the key line. Its run is kept apart (actionRuns): only
  // slk.runAction runs it, on the message it acts on then. at:
  // 'everywhere' says it does the same wherever the keyboard is: the list
  // of actions names it once (slk.runnable).
  action(a) {
    // Taken off the action itself, which keeps its getters (a hint that
    // changes with the message).
    actionRuns.set(a, a.run);
    delete a.run;
    this.actions.push(a);
    this.actions.sort((x, y) => x.order - y.order);
  },

  // key registers a key of the page's own: keys like ['j', 'ArrowDown'],
  // or a chord 'g g'; fn runs when no field has the cursor. help, if
  // given, is { label, group } for All keys, and for the list of actions
  // (slk.runnable) applies(), when the key does nothing in some states,
  // at: 'everywhere', when it does the same wherever the keyboard is,
  // and inActions, its words there when they are not the label's. A
  // getter in help stays one, as an action's does (Ctrl+B's label).
  key(keys, fn, help = {}) {
    this.keys.push(Object.defineProperties({ keys: [].concat(keys), fn }, Object.getOwnPropertyDescriptors(help)));
  },

  // more registers what else can run in a place, beyond its keys on the
  // key line: fn(place) is its rows there, [{ label, run, keys, same }], for a
  // place of slk.columns.places() or 'everywhere'. A menu's items, a
  // button with no key of its own. The list of actions shows them
  // (slk.runnable).
  more(fn) {
    this.mores.push(fn);
  },

  // mode registers a state with keys of its own, { active(), hints(),
  // group, all() }: while it is active the key line shows its hints only.
  // A mode with a group has its keys listed in All keys: all() when it
  // has one (every key, whatever the state), else hints(), which must
  // then answer while it is not active. With ahead it is asked before
  // the modes registered earlier (the picker's, over the view in its
  // middle column). With keepsEsc the Esc that ends its line is never
  // dropped for room (keyline).
  mode(m) {
    if (m.ahead) this.modes.unshift(m);
    else this.modes.push(m);
    return m;
  },

  // layer registers something that takes the keys while it is open, { name,
  // label, rank, open(), el() or drawsNothing, mode, target(), close(),
  // inPlace, repeats }: a menu, a picker, a panel over the page, the image
  // viewer, and each kind of question (slk.ask registers those). label names
  // it in a sentence ("the emoji picker"). Keys go to
  // the open layer of the highest rank (top) and to nothing under it: its
  // own keydown listener begins with `if (slk.top() !== layer) return`, and
  // no key of the page's own, nor any other layer's, runs while it is open.
  // el is what it draws: Tab and Shift+Tab stay inside it. A layer that
  // draws nothing but its key line (the wait for a mark letter) has no el
  // and says drawsNothing: the cursor stays where it was when it opened, Tab
  // does nothing, and its key line is its prompt. A layer of rank menu is a
  // menu: a click outside its el closes it (close) and does nothing else,
  // but for one drawn in its place (inPlace), where a click elsewhere is
  // the reader's next act. repeats names its keys that move, which act on while held (every
  // other held key acts once; see Keys below). mode, if
  // given, is its key line, ahead of any other mode's. target, for a
  // layer opened for a message, is that message: the layer ends (close)
  // once it is no longer the target (target.js), and while it is on top
  // only that message has its bar (select.js). lettersArriveLater says its
  // lettered controls arrive after it opened, and every key it does not
  // claim does nothing (samePlace).
  layer(l) {
    this.layers.push(l);
    return l;
  },
  // The ranks, lowest first: what is drawn over a thing ranks above it.
  rank: { question: 1, menu: 2, panel: 3, sheet: 4, viewer: 5 },
  // keepField makes layer, whose keys are field's in panel, take the keys
  // while the cursor is out of panel too: Esc runs close, and any other
  // key puts the cursor back in field, as a click there would.
  keepField(layer, panel, field, close) {
    addEventListener('keydown', (e) => {
      if (slk.top() !== layer || e.isComposing || e.metaKey || panel.contains(document.activeElement)) return;
      if (e.key === 'Tab') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') close();
      else slk.cursor(field);
      slk.keyline();
    }, true);
  },
  // top is the open layer the keys go to, null when none is open.
  top() {
    let t = null;
    for (const l of this.layers) if ((!t || l.rank >= t.rank) && l.open()) t = l;
    return t;
  },

  // col is the messages the keyboard is in: the thread's (#thread) or,
  // when slk shows a conversation, the channel's (#channel, channel.js).
  // j, k, Enter and i act there. Only select.js moves it. While
  // slk.supposeKeys asks about a column of messages, it is that column.
  get col() {
    if (!supposed) return keyboardCol;
    // The panel's keys are over the thread, the preview's over the
    // conversation (session.js and picker.js, enter).
    return supposed.nodeType ? supposed : supposed === 'session' ? thread : supposed === 'preview' ? channel : keyboardCol;
  },
  set col(el) {
    keyboardCol = el;
  },

  // where is the column msg is in, or the keyboard's with no msg:
  // 'channel' or 'thread'.
  where(msg) {
    return (msg?.col || this.col)?.id === 'channel' ? 'channel' : 'thread';
  },

  // message is a message element as actions see it: { el, id, ts, own,
  // pending, place, col }. id is the element's ("m-<ts>" in the thread,
  // "c-<ts>" in the channel), place what its column shows (slk.place),
  // col its column (#thread or #channel). An action that outlives a swap
  // keeps it, and finds its message again with slk.find.
  message(el) {
    if (!el) return null;
    return {
      el, id: el.id, ts: el.id.slice(2), own: el.classList.contains('own'), pending: el.classList.contains('pending'),
      place: this.place(el), col: el.closest('.stream-in'),
    };
  },

  // place names what el's column shows, its workspace and its thread or
  // conversation ("T1 C1/1.0", "T1 C1/"): a message is the same message
  // while its id and its place are.
  place(el) {
    const d = el?.closest('.msgs')?.dataset || {};
    return `${d.team || ''} ${d.thread || ''}`;
  },

  // find is msg's message as the page shows it now, or null once it has
  // left its thread or conversation.
  find(msg) {
    const el = msg && document.getElementById(msg.id);
    return el && this.place(el) === msg.place ? this.message(el) : null;
  },

  // target is what an action on msg (or on the keyboard's column, with
  // no msg) names, so slk can refuse it when it no longer shows it: a
  // thread, or a conversation with no thread.
  target(msg) {
    const [team, where] = (msg ? msg.place : this.place(this.col.firstElementChild)).split(' ');
    const [channel, thread] = (where || '/').split('/');
    return { team, channel, thread, message: msg?.ts || '' };
  },

  // post sends slk an action, { type, id, ...target, ...its own fields },
  // and answers { status, text }, or null when slk did not answer. Every
  // late arrival that answers its type (slk.late) gets the request's
  // token, taken as it is sent, for slk's answer, and every watcher
  // (slk.posted) sees the action and its answer.
  //
  // A request goes only for the reader: while his own key or click is
  // handled, or with since, the live token of his request it follows (it
  // is then the request's token). Only the types slk lists as posted with
  // no act behind them (postedAlone, internal/gui/actions.go, which the
  // page's template carries) go without; any other is refused here, as a
  // fault of the page's, and slk never hears of it. after is a promise the
  // request waits for, taken now and sent once that settles; keepalive
  // sends it as the page goes away. on is what the reader pressed to
  // send it, when that is not what his key or click landed on, and null
  // for a sender that says the wait itself (pending.js).
  post(action, { since = null, after = null, keepalive = false, field = null, on } = {}) {
    if (onAMessage.has(action.type) && !shownMessage(action)) {
      return Promise.resolve({ status: 0, text: 'That names no message the page shows, so nothing was sent.' });
    }
    if (!postedAlone.has(action.type) && !slk.mayWrite(action.type, since)) {
      return Promise.resolve({ status: 0, text: 'The page sends this only for your own key or click.' });
    }
    // stream.js. A write the page makes as it goes away still goes: a
    // reload closes the stream before pagehide, and the draft it carries
    // would be lost; with slk really gone the browser drops it.
    if (!keepalive && slk.streamDown()) return Promise.resolve({ status: 0, text: slk.streamDownText });
    const token = slk.inAct() ? mintToken(true) : since || actedToken;
    const moving = movesPlace(action);
    // Whether it may move slk's place: a commit of the request that moves
    // it is his only then (choice, W2 and W6).
    // by is the act of his that sent it (one sent on the live ticket of
    // his last act is that act's).
    const by = slk.inAct() || (since && !since.acted()) ? act : null;
    // The one send guard (retargeted): the first send or reply from a box
    // (field: the box it reads, wherever the cursor is, its Send too)
    // whose thread or conversation slk changed with no press of his is not
    // sent, once. The box says so in its own note and keeps its text; the
    // Claude Code panel's box, whose words go to the session of the
    // thread shown, says so where it says every refusal (session.js).
    if (sendTypes.has(action.type) && field && retargeted.has(field)) {
      retargeted.delete(field);
      const to = writesToNamed.get(field)?.() || boxNow(field);
      return Promise.resolve({ status: 0, text: `Not sent: this box now ${{ reply: 'replies', send: 'sends' }[action.type] || 'writes'} to ${to}. ${act?.kind === 'key' ? `Press ${slk.enterKey.word()} again to send.` : 'Click Send again.'}` });
    }
    const { team, channel, thread, message, mentioned } = action;
    const view = action.view || (action.type === 'jump' && channel === threadsViewID ? 'threads' : '');
    const slash = slashText.test(action.text || '');
    const named = { type: action.type, team, channel, thread, message, mentioned, view, slash };
    sentRequests.set(action.id, { moves: moving, type: action.type, from: slk.inAct() && act?.from ? columnOfPart(act.from.focus.part) : '', by, named });
    if (sentRequests.size > 256) sentRequests.delete(sentRequests.keys().next().value);
    // A request slk marks as moving the keys, sent by the reader's act:
    // the keys wait for slk's answer to it (chosen).
    if (slk.inAct() && moving) {
      act.moving = action.id;
      act.movingType = action.type;
      act.movingSince = token;
      // The key line names the wait from this press, once it is long
      // enough to notice (openingLine).
      setTimeout(() => {
        if (choice.chosen()?.waiting !== action.id || opening) return;
        opening = true;
        slk.keyline();
      }, waitNamedAfter);
    }
    if (slk.inAct()) act.sent.push(action.id);
    // One sent on the ticket of his act, while he did nothing since, is
    // his act's request too (chosen.sent).
    else if (since && !since.acted()) choice.actSent(action.id);
    for (const a of slk.late.all) if (a.answers(action)) a.heard(action, token);
    // slk's place counter the reader's choice names, taken now, at his
    // act (or on its ticket), and carried with the action however long
    // it waits for after: slk refuses a request that names another
    // (slkMoved, internal/ui). One posted with no act behind it (a read, a save, a look)
    // is about what the page shows, not where he chose: it names the
    // counter of the last commit the page applied (the one being applied,
    // from inside its apply).
    const place = (slk.inAct() || since ? choice.chosen()?.gen : lastSeen?.after || choice.chosen()?.gen) || null;
    const res = (async () => {
      try {
        await after?.catch(() => {});
        const r = await fetch('action', {
          method: 'POST',
          keepalive,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...action, place }),
        });
        return { status: r.status, text: (await r.text()).trim() };
      } catch {
        return null;
      }
    })();
    for (const w of this.postWatchers) w(action, res, on);
    // slk refusing such a request, or not answering, settles it too.
    if (moving) {
      res.then((r) => {
        const c = choice.chosen();
        if (r?.status === 202 || c?.waiting !== action.id) return;
        refusedHere();
      });
    }
    return res;
  },
  postWatchers: [],
  // posted has watch(action, res, on) see every action the page posts, as
  // it posts it, the promise of slk's answer, and post's on.
  posted(watch) {
    this.postWatchers.push(watch);
  },

  // unnamedWait is how long a send or a save shown at once waits for slk
  // to name it after slk queued it (box.js, edit.js) before it says that
  // nothing says how it ended. slk names one in its next commit, and
  // settleLost ends one whose slk started again; this is for what is left:
  // slk stopped and no slk came back, or the same slk never took it from
  // its queue. It is followed on all the same.
  unnamedWait: 30000,
  // track has settle(state, reason, copied, lost, blocks, made) hear
  // where the action id stands each time the outcomes part says so, until
  // it is done, refused or failed; copied is what a copy gave the page to
  // copy (copy.js); lost says slk will never name it again (settleLost): it
  // is failed for want of an answer, and may have gone through; blocks
  // says slk's outcome marks the failure as one that comes again
  // (Outcome.Blocks, actions.go: Slack takes no edit of the message any
  // more), so its sender turns the action off; made is what the action
  // made (settings.js: the theme added).
  tracked: new Map(),
  track(id, settle) {
    // Each that tracks id hears it: its sender, and the sign on what the
    // reader pressed (pending.js).
    // One that throws does not keep the outcome from the next.
    const first = this.tracked.get(id);
    this.tracked.set(id, first ? (...a) => {
      try {
        first(...a);
      } finally {
        settle(...a);
      }
    } : settle);
    // A type slk never names an outcome for is settled by its sender
    // alone: nothing here can tell it lost.
    if (!trackedUnder.has(id) && !neverNamed.has(sentRequests.get(id)?.type)) trackedUnder.set(id, { process: choice.counter()?.process || '', named: false });
    this.settleAll();
  },

  // act runs an action on msg that needs nothing but its target: slk
  // refusing it, or Slack failing it, shows as a note under msg. The same
  // action on msg again, while slk has not answered the first, sends
  // nothing more (pending.js).
  async act(a, msg, fields = {}) {
    const action = { type: a.name, ...this.target(msg), ...fields };
    if (slk.taking(action)) return;
    const id = newID();
    notes.delete(msg.id);
    redraw();
    const res = await this.post({ ...action, id });
    if (res?.status === 202) {
      this.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') note(msg.id, state, reason);
      });
      return;
    }
    // An act that changes nothing (it opens or moves: movers) he can
    // press again; one that changes something he checks first.
    const again = movers.has(a.name) ? `Press ${a.what || a.keyLabel || a.key || a.label} again.` : `Check the message before you ${a.label.toLowerCase()} it again.`;
    note(msg.id, 'failed', res?.text || `slk did not answer. ${again}`);
  },

  // keyline draws the keys that work now, as many as fit whole: the
  // hints at the line's end, the least used, go first, after any hint
  // that says it goes before them (dropFirst: Settings' Move, which
  // stands first in the line as every part's does, and which its panel
  // shows anyway). The line's first hint never goes otherwise. Nor does
  // an Esc that ends the line and closes something open over the page: an
  // open layer's, and a mode's that says keepsEsc (a message box's, on
  // its buttons); the hints before it give way, from the end. Any other
  // mode's line drops from the end, its Esc too (the Claude Code panel's,
  // the typing line's). While a hint says it stays (the keys of a message
  // that was not sent, whose buttons name no key: box.js), those are the
  // hints that never go, in place of the first: every other gives way to
  // them, and in a line too narrow even for them alone (.tight) All keys
  // gives them its room (page.css).
  keyline() {
    // The line's own width, which a toast takes its share of (toasts.css):
    // the side lists beside it make it narrower than the window.
    const line = hints.parentElement;
    line.style.setProperty('--line-w', `${line.clientWidth}px`);
    // over-layer says a layer is open over the page: what the line's end
    // offers only where no layer is open is gone then (palette.css).
    line.classList.toggle('over-layer', !!slk.top());
    line.classList.remove('tight');
    if (opening && choice.chosen()?.waiting) return openingLine();
    const mode = currentMode();
    const now = saidOnce(currentHints());
    const kept = (slk.top() || mode?.keepsEsc) && now.at(-1)?.keys.includes('Esc') ? 1 : 0;
    const some = now.some((h) => h.stays);
    const over = () => hints.scrollWidth > hints.clientWidth;
    // The hints that may go, in the order they do: those that go first,
    // from the line's start, then the others from its end. One stays when
    // none says it does: the line's first of those left.
    const may = now.map((h, i) => i).filter((i) => i < now.length - kept && !now[i].stays);
    const first = may.filter((i) => now[i].dropFirst).slice(0, now.length - kept - 1);
    const goes = [...first, ...may.filter((i) => !first.includes(i)).reverse()];
    if (!some) goes.pop();
    // no-offer says the line has no room for the hints that never go
    // whole beside its end: the end then gives up what it can spare
    // first (palette.css, the offer of the list of actions), and the
    // hints are fitted again. All keys goes after it, and only for
    // hints that stay (.tight).
    for (const noOffer of [false, true]) {
      line.classList.toggle('no-offer', noOffer);
      const els = now.map(hintElement);
      hints.replaceChildren(...els);
      let i = 0;
      if (over()) {
        // Those that cannot fit go together: a layout after each is one a
        // hint. No hint's width depends on the others (page.css). The last
        // ones to go, within the pixel scrollWidth rounds, go one by one.
        const boxes = els.map((el) => el.getBoundingClientRect());
        const gap = boxes.length > 1 ? boxes[1].left - boxes[0].right : 0;
        let wide = boxes.at(-1).right - boxes[0].left;
        for (; i < goes.length && wide > hints.clientWidth + 1; i++) wide -= boxes[goes[i]].width + gap;
        // Too wide with all of them gone: the try with the offer is over.
        if (!noOffer && wide > hints.clientWidth + 1) continue;
        for (const n of goes.slice(0, i)) els[n].remove();
      }
      for (; i < goes.length && over(); i++) els[goes[i]].remove();
      if (!over()) break;
    }
    line.classList.toggle('tight', some && over());
  },
};

