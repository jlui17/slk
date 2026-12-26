  // The transcript keeps to its newest line while he has it there: as
  // lines come, and as the panel's height changes (the window, the card
  // over the box).
  let atEnd = true;
  // A draw that finds the transcript at its end places it alone: the
  // browser does not anchor its scroll through that draw (it does
  // through a draw that finds him above the end, and keeps what he reads
  // where it is as lines above change). Chrome's anchoring made up for
  // height the transcript had lost at its end (a turn's work folding, at
  // every turn's end) by moving it to its new end by itself in the draws
  // after, which left follow no way to go (docs/fork.md, "The transcript
  // follows a new line by a short glide"). Set as a draw begins, and as
  // his scroll leaves the end or comes back to it (seeEnd): in the
  // transcript's scroll listener as his hover is (slk.hisHover), since
  // set plainly in a scroll of his, a change of the page there took what
  // his scroll brought into view away from him (the click guard); from
  // every other caller of seeEnd plainly.
  const anchoring = (end) => { if ((talk.style.overflowAnchor === 'none') !== end) talk.style.overflowAnchor = end ? 'none' : ''; };
  anchoring(true);
  // endAt is where the transcript rests at its end. His first message on
  // its way is all a transcript holds until slk draws the session: where
  // the view holds that bubble whole from its top, the transcript rests
  // there, with the room over the bubble, since its end would cut the
  // bubble's top for the empty room under it (a first message of three
  // lines at 760x700).
  const endAt = (t) => {
    const only = t.children.length === 1 && t.firstElementChild.matches('.sp-you.sp-pending') ? t.firstElementChild : null;
    const whole = only && only.getBoundingClientRect().bottom - t.getBoundingClientRect().top + t.scrollTop <= t.clientHeight;
    return whole ? 0 : t.scrollHeight;
  };
  // The transcript's last lines are none of its text: the line that
  // says what runs now, or waits on an ask, and the line of the
  // background work over it. A cut to the end leaves them on the px
  // they stood on; a glide would take them under the lower edge at
  // every line that comes and bring them back, at the spot he looks at
  // while a reply comes. So through a glide they hold their place: hold
  // says, on each of them (--hold), how far over the transcript's lower
  // edge it stands where the glide will rest, and the styles keep each
  // there on the panel's ground (.sp-holds, session-tools.css), so the
  // new lines come up from behind them. On the lines, not on the
  // transcript: a property written there restyles every element of the
  // transcript when its value changes (docs/fork.md, "The transcript
  // follows a new line by a short glide"). Nothing is written at a step.
  // Called with the transcript where it will rest; they are let go
  // wherever a glide ends (toEnd, and the frame a scroll of his ends it).
  const tailRow = ':is(.sp-working, .sp-wants)', tailWork = ':is(.sp-workfold, p.sp-work)';
  const tail = () => {
    const last = talk.lastElementChild;
    const row = last?.matches(tailRow) ? last : null;
    const over = row ? row.previousElementSibling : last;
    return [row, over?.matches(tailWork) ? over : null];
  };
  let rests = []; // what the last hold said for each of them
  // stand writes that on the lines as they are now: a draw through a
  // glide that changes one puts another element in its place.
  const stand = () => tail().forEach((e, i) => { if (e && rests[i] && e.style.getPropertyValue('--hold') !== rests[i]) e.style.setProperty('--hold', rests[i]); });
  const hold = (on) => {
    if (!on) {
      if (talk.classList.contains('sp-holds')) talk.classList.remove('sp-holds');
      return;
    }
    // A line is kept over the foot of the transcript's own room, which
    // ends its padding above the lower edge.
    const foot = talk.getBoundingClientRect().top + talk.clientTop + talk.clientHeight - parseFloat(getComputedStyle(talk).paddingBottom);
    rests = tail().map((e) => e && `${foot - e.getBoundingClientRect().bottom}px`); // both read before either is written
    stand();
    if (rests.some(Boolean)) talk.classList.add('sp-holds');
  };
  const toEnd = () => {
    glide = null;
    stride = null;
    hold(false);
    slk.ownScroll(talk, (t) => { t.scrollTop = endAt(t); });
    slk.ownGlideEnd(talk);
  };
  const endSlack = 4; // px short of its end at which the transcript still counts as there
  const fromEnd = () => talk.scrollHeight - talk.clientHeight - talk.scrollTop;
  const endInView = () => fromEnd() <= endSlack;
  // A line slk draws at the transcript's end while he has it there
  // brings the transcript to its new end by a short glide, where it cut
  // there in one frame (docs/fork.md, "The transcript follows a new line
  // by a short glide"). The line is drawn at once; only the place the
  // transcript is scrolled to eases, over the page's one time (--reveal,
  // motion.css), each step a scroll of the page's own (slk.ownScroll),
  // so the still rule judges what moves as it judges a cut. A line that
  // comes while it glides aims it again from where it is. Through a
  // glide the transcript counts as at its end (seeEnd, trimTop): the
  // button to the end stays away and the top edge cuts no line.
  //
  // follow cuts to the end, as before, when the end is no further than
  // the slack the transcript may rest short of it, with reduced motion
  // set, when the end is more than the view's height away (a glide never
  // falls behind what comes), while a turn's work folds (the fold's own
  // motion), and while a scroll of his may be on its way (his wheel on
  // the transcript, a scroll key, his press held). Every other way to
  // the end but his own (goEnd, below) is a cut and ends a glide (toEnd):
  // another thread, a change of the panel's size, his own message, a fold
  // he opens.
  let glide = null; // { from, to, t0, ms, end, at }: where it began and where it goes, when it began, how long it takes, the end it was aimed at, where its last step left it
  let glideFrame = 0;
  const endTop = () => Math.max(0, Math.min(endAt(talk), talk.scrollHeight - talk.clientHeight));
  const revealMs = () => {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--reveal').trim();
    return parseFloat(v) * (v.endsWith('ms') ? 1 : 1000);
  };
  const follow = (his = false) => {
    const end = endTop();
    if (glide && Math.abs(end - glide.end) < 1) return stand(); // the end it goes to stands: a draw that added no line
    // His own way to the end (goEnd) from further than the view's height
    // begins that far short of the end: a cut to there, and the glide
    // from there.
    const from = his ? Math.max(talk.scrollTop, Math.ceil(end - talk.clientHeight) + 1) : talk.scrollTop;
    if (end - from <= endSlack || noMotion.matches || end - from > talk.clientHeight || folding.size || slk.hisScrollOn(talk)) return toEnd();
    // Where it will rest is where a cut leaves it: at its end, or short
    // of it by what keeps the line at the top edge whole (trimTop). The
    // transcript is put there, read, and put back before a frame is drawn.
    toEnd();
    trimTop();
    const to = talk.scrollTop;
    if (to - from <= endSlack) return;
    hold(true);
    slk.ownScroll(talk, (t) => { t.scrollTop = from; });
    glide = { from, to, t0: performance.now(), ms: revealMs(), end, at: from };
    glideFrame ||= requestAnimationFrame(glideStep);
  };
  // goEnd is his own way to the end, G and the button to the end
  // (toend.js): the same glide, from where the transcript stands, or from
  // the view's height short of the end when it stands further away (no
  // glide is longer than what the view shows, and none takes more than
  // the page's one time). The transcript counts as at its end from the
  // press itself, as through any glide (seeEnd): the button goes in the
  // press's frame, and a line that comes is followed. Said here, not
  // left to the event of the scroll follow makes: a draw of slk's that
  // comes before that event and finds the transcript not at its end
  // follows nothing and leaves the browser's scroll anchoring on, and
  // when it takes a line off above the view the anchoring moves the
  // transcript, which the glide's first step reads as a scroll of his:
  // it ended where it stood, short of the end, following nothing. A
  // press during a glide is a cut, as before: the transcript counted as
  // at its end already.
  const goEnd = () => {
    if (glide) return toEnd();
    stride = null; // a step of his on its way: the way to the end goes from where it stands
    follow(true);
    seeEnd();
  };
  // k and j move the transcript a step (keyStep px) by the same short
  // glide, where each cut there in one frame: stepBy is their move. A
  // press goes a step from where the transcript stands, easing out over
  // the page's one time; one that comes while a step is on its way goes
  // a step from where that one was going, so as many k as j leave the
  // transcript where it was. A key he holds keeps it going: a repeat
  // that comes inside the page's time of the key before it is a step
  // more, and the transcript goes from where it stands to there at one
  // speed, in one and a half times what his keyboard's repeats take
  // (runMs). So it runs half a step behind his key, at the speed the
  // keyboard repeats at, as it went by cuts: a repeat that comes late by
  // less than half a repeat finds it still on its way, where a step
  // gone in the repeat's own time had arrived, stood, and then caught
  // up at twice the speed. It stops with the last step: a release the
  // page never got leaves it no further than his last repeat sent it.
  // Any other press eases out as a tap: the hold's first, its first
  // repeat (it comes after the keyboard's delay), and the repeats of a
  // keyboard slower than a step. A step that reaches the end is his way
  // to the end (goEnd). While a step is on its way the transcript is not
  // at its end (seeEnd, trimTop): he left it, and a line that comes is
  // not followed.
  //
  // It is one step, as before, with reduced motion set, while a turn's
  // work folds, and while a scroll of his own may be on its way (his
  // wheel within the last half second: a trackpad's tail would end a
  // glide short of its step, and G cuts there too); and j during a
  // line's glide is a scroll toward the end, which ends that glide at
  // the end (glideStep). k during one ends it where it stands and goes
  // from there.
  let stride = null; // { from, to, t0, ms, run, at, drawn }: as a glide's, whether it goes at one speed (a key held), and whether a frame has drawn it
  let strideFrame = 0;
  let stepKeyAt = 0; // when the last k or j came, by its event's time
  let repeats = []; // how long the repeats of the key he holds took to come, the last three
  // runMs is how long a held key's step takes: one and a half times the
  // usual of the last three repeats (the middle one: a late repeat and
  // the early one after it change nothing), and no longer than a tap.
  const runMs = (tap) => Math.min(tap, 1.5 * Math.max(16, [...repeats].sort((a, b) => a - b)[repeats.length >> 1]));
  // strideAt is where the step s has the transcript at time t.
  const strideAt = (s, t) => {
    const p = Math.min(1, (t - s.t0) / s.ms);
    return s.from + (s.to - s.from) * (s.run ? p : 1 - (1 - p) ** 3);
  };
  const stepBy = (by, e) => {
    const since = e.timeStamp - stepKeyAt;
    stepKeyAt = e.timeStamp;
    if (noMotion.matches || folding.size || (glide && by > 0) || slk.hisScrollOn(talk)) return slk.ownScroll(talk, (t) => { t.scrollTop += by; });
    const end = endTop();
    // A step is on its way only while the transcript stands where the
    // step's last frame left it: another scroll since (a draw that took a
    // line off the top, the browser holding the scroll in range) has
    // ended it, which the step itself learns at its next frame, and a
    // key that comes before that frame goes from where the transcript
    // stands, not from where the old step was going.
    const on = stride && Math.abs(talk.scrollTop - stride.at) <= 1 ? stride : null;
    const to = Math.max(0, Math.min(end, (on ? on.to : talk.scrollTop) + by));
    if (end - to <= endSlack) return goEnd();
    // Nowhere to go (k at the top). With a step on its way there is: the
    // step that goes on from here is the one that ends it (a j in the
    // frame of a k leaves the transcript where it stands).
    if (!on && Math.abs(to - talk.scrollTop) < 1) return;
    if (glide) {
      glide = null;
      hold(false);
    }
    const ms = revealMs();
    const run = e.repeat && since < ms;
    repeats = run ? [...repeats.slice(-2), since] : [];
    // It goes from where the step on its way has it now, by that step's
    // own clock, not from where the last frame put it: a key comes
    // between two frames, and from the frame's place every key would
    // lose the time since that frame (16 ms of a repeat's 33). A step no
    // frame has drawn yet has it where it stands: a j in the frame of a
    // k leaves it there, however long the k's own call took.
    const t0 = performance.now();
    stride = { from: on?.drawn ? strideAt(on, t0) : talk.scrollTop, to, t0, ms: run ? runMs(ms) : ms, run, at: talk.scrollTop, drawn: false };
    seeEnd();
    strideFrame ||= requestAnimationFrame(strideStep);
  };
  // strideStep is one frame of a step of his. Another scroll than its
  // own (his wheel, the browser holding the scroll in range) ends it
  // where the transcript stands, as it ends a glide.
  function strideStep() {
    strideFrame = 0;
    const s = stride;
    if (!s) return;
    const now = performance.now();
    const p = Math.abs(talk.scrollTop - s.at) > 1 ? NaN : Math.min(1, (now - s.t0) / s.ms);
    if (p < 1) strideFrame = requestAnimationFrame(strideStep); // asked for first, as a glide's
    if (!Number.isNaN(p)) {
      slk.ownGlide(talk, () => {
        slk.ownScroll(talk, (t) => { t.scrollTop = strideAt(s, now); });
        s.at = talk.scrollTop;
        s.drawn = true;
        trimTop();
      });
    }
    if (p < 1) return;
    stride = null;
    slk.ownGlideEnd(talk);
    seeEnd();
  }
  // glideStep is one frame of a glide. It ends the glide, where the
  // transcript stands, in the frame another scroll than its own moved
  // the transcript (his wheel, his key, the browser holding the scroll
  // in range): whether that is the end is then read as after any scroll.
  // How far it is on its way is by the clock the glide began by, not by
  // the frame's own time (static.mjs: no script reads one).
  function glideStep() {
    glideFrame = 0;
    const g = glide;
    if (!g) return;
    if (Math.abs(talk.scrollTop - g.at) > 1) {
      // Toward the end (his wheel down, his j): the end is where he
      // sends it, and where it was going. Left where his scroll put it,
      // short of the end, it was no longer at its end and followed
      // nothing more.
      if (talk.scrollTop > g.at) {
        toEnd();
        return trimTop();
      }
      glide = null;
      hold(false);
      slk.ownGlideEnd(talk);
      return seeEnd();
    }
    const p = (performance.now() - g.t0) / g.ms;
    if (!(p < 1) || endTop() - talk.scrollTop > talk.clientHeight) {
      toEnd();
      return trimTop();
    }
    // The next frame is asked for first: a step that throws leaves the
    // glide on its way, not stuck short of its end.
    glideFrame = requestAnimationFrame(glideStep);
    // The guard measures once, at the glide's end, not at each step
    // (slk.ownGlide).
    slk.ownGlide(talk, () => {
      slk.ownScroll(talk, (t) => { t.scrollTop = g.from + (g.to - g.from) * (1 - (1 - p) ** 3); }); // eases out
      g.at = talk.scrollTop;
      trimTop(); // the clip for where it stands in this frame; the scroll's event comes with the next
    });
  }
  // seeEnd reads whether the transcript is at its end. inScroll says the
  // transcript's scroll listener calls it.
  const seeEnd = (inScroll = false) => {
    atEnd = !!glide || (!stride && endInView());
    // Above the end the browser keeps what he reads in place from his
    // scroll on, not from slk's next draw (anchoring). In the scroll's
    // listener it is set as his hover is, which the guard takes for no
    // change of the page: set plainly in his scroll, it took what the
    // scroll brought into view away from him for the still time. Only
    // there: slk.hisHover hands every change waiting to the guard as the
    // page's own, and a draw of slk's reaches seeEnd too (a fold that
    // settles in the draw), whose changes are slk's apply's.
    if (inScroll) slk.hisHover(() => anchoring(atEnd));
    else anchoring(atEnd);
    // A glide's step set the clip for where it left the transcript, in
    // its own frame: the event of that scroll finds it there and reads
    // nothing again (trimTop reads every line at the top edge). Whatever
    // else changed there, the glide's next step comes before a frame is
    // drawn and sets the clip anew.
    const stepped = glide || stride; // a step of his key sets the clip in its own frame too
    if (!stepped || Math.abs(talk.scrollTop - stepped.at) > 1) trimTop();
    oMoved();
  };
  // slk holds the transcript at its end, so the line its top edge runs
  // through there is slk's to answer for: trimTop takes that line off
  // whole. It clips the transcript from its top to the foot of the line
  // the edge runs through, and the reader has every line whole or not at
  // all. With no line to take off it gives the clip back to the
  // stylesheet, which keeps one there that takes nothing off
  // (session.css, .sp-scroll): a clip that comes to the transcript, or
  // goes from it, has Chrome work out the paint of every element under
  // it again, 4 to 7 ms of a frame beside a long session's, and a new
  // value of a clip that is there does not (docs/fork.md, "The
  // transcript follows a new line by a short glide"). The end stays at
  // the end: nothing moves, but for a line that
  // stands above the edge by no more than the slack the end has
  // (endSlack), where the transcript rests that much short of its end
  // and the line is whole. That keeps the line turnWork put at the
  // view's top there. A box the edge runs through goes with its lines
  // when none of them is left, and is cut as it was while it still has
  // lines to show (a code block, the reader's own message, a list under
  // its rule). Once he
  // scrolls away from the end the transcript is his to place, and its
  // edge is any scroller's.
  const trimTop = () => {
    let cut = 0;
    if ((glide || (!stride && endInView())) && talk.scrollTop > 0) {
      const top = talk.getBoundingClientRect().top;
      const under = (c) => c.getBoundingClientRect().bottom > top;
      let at = [...talk.children].find(under);
      // The edge runs through an open turn's work: through one line of it.
      if (at?.matches('.sp-turnfold[open]') && !under(at.firstElementChild)) at = [...at.lastElementChild.children].find(under) || at;
      // What is under a shut fold has a box where it would lie, and is
      // no line of the transcript's (checkVisibility).
      const within = at ? [at, ...at.querySelectorAll('*')].filter((e) => e.checkVisibility()) : [];
      // What a line is made of, each with the node it is of: its text,
      // the boxes set in it (a word of code, a failure's mark and word)
      // and its icons.
      const parts = [];
      if (at) {
        for (let w = document.createTreeWalker(at, NodeFilter.SHOW_TEXT), n; (n = w.nextNode());) {
          if (!n.parentElement.checkVisibility()) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          for (const b of r.getClientRects()) parts.push([n, b]);
        }
      }
      for (const e of within) if (e.matches('svg') || getComputedStyle(e).display.startsWith('inline')) for (const b of e.getClientRects()) parts.push([e, b]);
      const through = (b, y) => b.height > 0 && b.top < y - 0.5 && b.bottom > y + 0.5;
      // One part may reach a pixel or two under the others: the edge
      // goes down until it runs through none.
      let edge = top;
      let above = 0; // how far the line the edge runs through stands above it
      for (let hit; (hit = parts.filter(([, b]) => through(b, edge))).length;) {
        above = Math.max(above, ...hit.map(([, b]) => top - b.top));
        edge = Math.max(...hit.map(([, b]) => b.bottom));
      }
      if (above && above <= endSlack - fromEnd() && !folding.size && !glide) { // a fold's motion, and a glide, go through many places: the transcript rests where they end
        slk.ownScroll(talk, (t) => { t.scrollTop -= above; });
        return trimTop(); // from where it rests now: the foot of a box may be left there
      }
      // A box left with none of its lines under the edge, and less than
      // a line of itself, is the foot of something gone (the reader's
      // own message, a code block): it goes with them.
      const feet = within.filter((e) => {
        const b = e.getBoundingClientRect();
        return through(b, edge) && b.bottom - edge < lineHeight && !parts.some(([of, p]) => p.bottom > edge + 0.5 && e.contains(of));
      });
      if (feet.length) edge = Math.max(...feet.map((e) => e.getBoundingClientRect().bottom));
      cut = Math.ceil(edge - top);
    }
    talk.style.clipPath = cut ? `inset(${cut}px 0 0 0)` : '';
  };
  talk.addEventListener('scroll', () => {
    seeEnd(true);
    settleTurns();
  }, { passive: true });
  new ResizeObserver(() => {
    fitForms();
    fitWork();
    fitBySlk();
    fitCalls();
    if (atEnd && shownFor) toEnd();
    trimTop();
    oMoved();
  }).observe(talk);

  // After every batch of parts, once the thread's part and this one are
  // both applied.
  slk.marks.push({ clear() {}, apply: draw });
  new MutationObserver(() => {
    draw();
    slk.keyline();
  }).observe(frameEl, { attributes: true, attributeFilter: ['data-view'] });


