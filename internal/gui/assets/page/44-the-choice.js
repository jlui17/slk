const choice = (() => {
  // chosen: { place, gen, waiting, waitingType, since, sent, at }: where
  // the reader chose (a keyboardAt) and the counter it refers to; the
  // request of his act the keys wait for, its type and token; every
  // request his act sent; actedAt when it was written (a later act
  // makes the requests no longer his last act's); and keysMovedAt (write).
  let chosen = null;
  let counter = null; // the counter of the last commit applied
  // approved: part -> the target he last approved for it. A part with
  // no entry, or another target, is not approved: with his keys there
  // the choice follows (W4), at the end of the act that put them there
  // (judgeEnd) or at his next act (the gate). approved.keysIn is the
  // ground focus he last put his keys in (groundOf): written only by
  // land.
  let approved = Object.freeze({});
  // closedOver is the choice W2 wrote when his request closed a layer and
  // left his keys in a ground focus that is not the one he put them in:
  // what was under the layer changed while it was open.
  let closedOver = null;
  const keep = () => {
    try {
      const { place } = chosen;
      sessionStorage.setItem(keptGenKey, JSON.stringify({
        ...chosen.gen, approved,
        place: { key: place.key, parts: place.parts, focus: place.focus, letters: place.letters, lettersArriveLater: place.lettersArriveLater, names: place.names },
      }));
    } catch {
      // A page with no storage opens as a new one after a reload.
    }
  };
  const kept = () => {
    try {
      const k = JSON.parse(sessionStorage.getItem(keptGenKey));
      const gen = counterOf(k);
      return gen && k.place?.parts && k.approved ? { gen, place: k.place, approved: k.approved } : null;
    } catch {
      return null;
    }
  };
  // chosen is frozen through and through (but the layers and messages its
  // place names, which are the page's): what choice hands out cannot be
  // written through. keysMovedAt is slk's count of moves of his keys
  // (keysMovedBySlk) when the place was taken: a write that keeps the
  // place he chose (W5, actSent) keeps it.
  const write = (c) => {
    const place = c.place.names ? c.place : { ...c.place, names: namesOf(c.place) };
    chosen = Object.freeze({
      ...c,
      keysMovedAt: c.place === chosen?.place ? chosen.keysMovedAt : keysMovedBySlk,
      place: Object.freeze({ ...place, letters: Object.freeze(place.letters.map((l) => Object.freeze([...l]))) }),
      gen: c.gen && Object.freeze({ ...c.gen }),
      sent: Object.freeze([...c.sent]),
    });
    keep();
  };
  // approve approves, for each part listed, the target it has in place.
  const approve = (parts, place) => {
    const next = { ...approved };
    if (parts.includes('keysIn')) throw new Error('approve: keysIn is land\'s');
    const names = place.names || namesOf(place);
    for (const p of parts) {
      if (place.parts[p]) next[p] = place.parts[p];
      else delete next[p];
      remember(place.parts[p], names[p]);
    }
    approved = Object.freeze(next);
  };
  // ofLastAct says whether by is a request of his last act: the one the
  // keys wait for or one his act sent, with no act of his since.
  const ofLastAct = (by) => !!chosen && !!by && chosen.at === actedAt && (by === chosen.waiting || chosen.sent.includes(by));
  const isApproved = (place) => (approved[place.focus.part] || '') === (place.parts[place.focus.part] || '');
  // land writes approved.keysIn for decl, the declaration of the act or
  // the writer: 'list', 'channel' or 'thread' names the ground part his
  // keys go to, and the ground focus there is approved when his keys are
  // in that part (in another, nothing is written, and the fourth clause
  // holds); 'returns', 'opens a layer' and 'stays' write nothing. The one
  // place keysIn is written (tools/pagetest/static.mjs).
  const land = (place, decl) => {
    const g = groundOf(place);
    if (!g || !(decl || '').split('|').filter((d) => groundParts.includes(d)).includes(columnOfPart(g.part))) return;
    approved = Object.freeze({ ...approved, keysIn: g });
    if (chosen) keep();
  };
  // groundOk is the fourth clause: when his keys are in the ground (no
  // layer takes his next key), the whole ground focus is the one he put
  // them in.
  const groundOk = (place) => !groundPart(place.focus.part) || JSON.stringify(approved.keysIn || null) === JSON.stringify(groundOf(place));
  // closedOverNow: his request closed a layer over a ground that
  // changed, and he has not chosen since.
  const closedOverNow = () => !!chosen && closedOver === chosen;
  // landNow: a declaration of his act's, where his keys are now, in a
  // part whose target he approved.
  const landNow = (decl) => {
    const place = keyboardAt();
    if (chosen && isApproved(place)) land(place, decl);
  };
  // landUnder: the ground under any layer is where he put his keys,
  // unless they were in a field (where they go back to, not the column),
  // when his window's width moved them to the column that shows
  // (columns.js) or slk's terminal showed it to him (W3).
  const landUnder = (back = false) => {
    const g = back ? groundBack() : groundUnder();
    if (chosen && isApproved(g) && (back || !JSON.parse(approved.keysIn?.focus || '{}').field)) land(g, columnOfPart(g.focus.part));
  };
  // mayTake asks, for W7 and W8, which take where his keys are now with
  // no act or commit of his: slk moved nothing since he chose, its place
  // counter or his keys (the count chosen noted), and he approved the
  // part they are in. Writes nothing.
  const mayTake = (place) => !!chosen && sameCounter(counter, chosen.gen) && chosen.keysMovedAt === keysMovedBySlk && isApproved(place);
  const admits = (place = keyboardAt()) => !!chosen && sameCounter(counter, chosen.gen) && samePlace(chosen.place, place) && isApproved(place) && groundOk(place);
  // admitsText: slk moved nothing since he chose, and what moved is only
  // where in its part his cursor is, in a part he approved: in the
  // ground, the part and target he last put his keys in (keysIn), and
  // no layer of his closed over a ground that changed.
  const admitsText = (place = keyboardAt()) => !!chosen && sameCounter(counter, chosen.gen) && JSON.stringify(chosen.place.parts) === JSON.stringify(place.parts) && isApproved(place) && !closedOverNow() && (!groundPart(place.focus.part) || (approved.keysIn?.part === place.focus.part && approved.keysIn?.target === (place.parts[place.focus.part] || '')));
  return {
    chosen: () => chosen,
    counter: () => counter,
    landNow,
    landUnder,
    // approved is what he approved, part by part.
    approved: () => approved,
    // closed forgets what he approved of a layer place no longer has: a
    // layer that opens again is a new one. A ground part keeps it: the
    // thread slk closes and opens again is the one he approved.
    closed(place) {
      approve(Object.keys(approved).filter((p) => p.startsWith('layer ') && !place.parts[p]), place);
    },
    // admits is the gate's test: the counter of the last commit applied
    // is chosen's, the keys are where he chose, and the part they are in
    // shows what he approved there.
    admits,
    admitsText,
    // look notes, just before commit's parts are applied, what the
    // writers ask of that time; t0 is when the page asked for it; was is
    // the place then, so a writer approves what the commit changed.
    look: (commit, t0) => ({ commit, t0, before: counterOf(commit.before), after: counterOf(commit.place), admitted: admits(), was: keyboardAt() }),
    // applied takes the counter of the commit just applied (a snapshot's
    // too).
    applied(seen) {
      counter = seen.after;
    },
    // firstPaint sets chosen once, at the first paint after slk's store is
    // fed: the place painted. A new tab approves every part it shows (the
    // page opening is his act) at the counter of the commit painted. A
    // reload keeps the tab's last counter and what he approved, so a part
    // that changed since, or a counter that moved, is W4's to take at his
    // next act; another slk process approved nothing of his. It answers
    // what the tab kept, or null for a new tab.
    firstPaint(seen) {
      if (chosen) return false;
      const was = kept();
      let place = keyboardAt();
      if (!was) {
        approve(Object.keys(place.parts), place);
        land(place, columnOfPart(place.focus.part));
      } else if (was.gen.process === seen.after?.process) {
        approved = Object.freeze({ ...was.approved });
        // The reload puts his keys back in the ground part he had put
        // them in, when it still shows the same target (what was selected
        // is not kept, so his next key acts on what the page shows now);
        // with a target that changed they stay where the page loaded them.
        const k = approved.keysIn;
        const back = k && k.part !== place.focus.part && place.parts[k.part] === k.target;
        if (back && k.part === 'list') slk.list?.enter();
        else if (back) {
          const at = performance.now();
          slk.focusColumn(document.getElementById(k.part), { at, acted: () => actedAt > at });
        }
        if (back) place = keyboardAt();
        const g = groundOf(place);
        if (k && g && k.part === g.part && k.target === g.target) land(place, columnOfPart(g.part));
      }
      write({ place, gen: was?.gen || seen.after, sent: [], at: actedAt });
      return { kept: was };
    },
    // W1: his act the gate let act ends, and the keys are where it left
    // them; the counter stays. A part whose target his act made or changed
    // (a layer he opened, a cover) is his, and approved. If the part the
    // keys end in shows a target he has not approved, nothing is written
    // here: judgeEnd, its one caller, has the choice follow (W4) and
    // writes the end again, unless the act was refused.
    actEnds(a, place) {
      if (!a.admitted || !chosen) return false;
      if (a.from) approve(changedParts(a.from, place).filter((p) => place.parts[p]), place);
      if (!isApproved(place)) return false;
      // Under a layer open at the end, what the act declared lands in the
      // ground under it: the field or control of the ground his cursor is
      // on (a menu his press on that control opened, where the cursor
      // comes back to), or the column's selection his act made.
      const decl = declaredBy(a, place);
      const at = decl && !groundPart(place.focus.part) ? keyboardAt(cursorBack(), { under: true }) : place;
      if (isApproved(at)) land(at, decl);
      // A request of his act that names where it goes (namesPlace) lands
      // his keys as its type declares (landings): its own landing (W2)
      // then puts them where he named.
      for (const id of a.sent) {
        const type = sentRequests.get(id)?.type;
        if (namesPlace[type] && isApproved(place)) land(place, landings[type]);
      }
      if (!groundOk(place)) return false;
      // A move of the pointer, or an act that moved nothing and sent
      // nothing (a second press on a button still sending), leaves his
      // requests where they were: what he sent before it still settles
      // where slk's answer leaves the keys.
      const idle = a.kind === 'hover' || (!a.sent.length && samePlace(chosen.place, place));
      const sent = idle ? [...new Set([...chosen.sent, ...a.sent])] : a.sent;
      write(a.moving
        ? { place, gen: chosen.gen, waiting: a.moving, waitingType: a.movingType, since: a.movingSince, sent, at: actedAt }
        : { place, gen: chosen.gen, sent, at: actedAt });
      return true;
    },
    // W1, after the act: a request sent on the live ticket of his last
    // act (slk.post's since) is that act's request too.
    actSent(id) {
      if (!chosen || chosen.at !== actedAt) return false;
      write({ ...chosen, sent: [...chosen.sent, id] });
      return true;
    },
    // W2: a commit by a moving request of his last act (or one whose
    // answer the page itself lands his keys on, slk.pageLands), with the counter
    // before it his choice's and the gate admitting just before it: the
    // keys are where it leaves them, at its counter, and what it changed
    // is approved. endsWait: it settles the request the keys wait for.
    moverCommit(seen, endsWait) {
      const by = seen.commit.by;
      const as = sentRequests.get(by);
      // One the page lands moves no place of slk's: a commit of it that
      // does is not his.
      const landed = slk.pageLands.has(as?.type) && sameCounter(seen.after, chosen.gen);
      if (!ofLastAct(by) || !(as?.moves || landed) || !sameCounter(seen.before, chosen.gen) || !seen.admitted) return false;
      const waits = endsWait ? {} : { waiting: chosen.waiting, waitingType: chosen.waitingType, since: chosen.since };
      const place = keyboardAt();
      const sent = sentRequests.get(by);
      approve([...new Set([...changedParts(seen.was, place), ...namedLanding(sent, place)])], place);
      land(place, landings[sent.type] === 'here' ? sent.from : landings[sent.type] || '');
      write({ place, gen: seen.after, ...waits, sent: chosen.sent, at: chosen.at });
      if (Object.keys(seen.was.parts).some((p) => p.startsWith('layer ') && !place.parts[p]) && !groundOk(place)) closedOver = chosen;
      return true;
    },
    // W3: a commit of a key in slk's terminal, with the counter before it
    // his choice's, the gate admitting just before it, and the key proven
    // later than his last act in the page (keyLaterThanAct). What it
    // changed is approved.
    terminalCommit(seen) {
      const { commit } = seen;
      if (!chosen || !keyLaterThanAct(commit, seen.t0)) return false;
      if (!sameCounter(seen.before, chosen.gen) || !seen.admitted) return false;
      const place = keyboardAt();
      approve(changedParts(seen.was, place), place);
      // He looked at the terminal, which showed him the ground, under
      // any layer his keys are in: closing it lands where the cursor goes
      // back to, as that ground is now (groundBack), a box too.
      if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));
      else landUnder(true);
      write({ place, gen: seen.after, sent: [], at: actedAt });
      return true;
    },
    // W4: slk moved since he chose, or the browser took the cursor from
    // where his act left it (a field his own press hid): his keys are
    // where they are now (place), at the counter of the last commit
    // applied, and every part the page shows is approved. Nothing is said
    // and nothing is held: the gate asks for it at his next act, and the
    // end of an act for where that act left his keys.
    follows(at) {
      if (!chosen) return false;
      const place = at || keyboardAt();
      approve(Object.keys({ ...approved, ...place.parts }).filter((p) => p !== 'keysIn'), place);
      if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));
      else landUnder(true);
      write({ place, gen: counter, sent: [], at: actedAt });
      return true;
    },
    // W5: his request was refused or failed, or slk settled it where W2
    // could not take it, or he gave up waiting for it: the keys stay where
    // his act left them, at his choice's counter, and the request is no
    // longer his. A counter that moved meanwhile is followed at his next
    // input (W4).
    stayPut() {
      if (!chosen) return false;
      write({ place: chosen.place, gen: chosen.gen, sent: [], at: actedAt });
      return true;
    },
    // W6: a commit by a request of his last act that is no mover (a star,
    // a reaction), which moved nothing of slk's (the counter before and
    // after it his choice's), with the gate admitting just before it: the
    // keys are where it leaves them (Star turns Unstar), and what it
    // changed is approved.
    ownCommit(seen) {
      const by = seen.commit.by;
      const as = sentRequests.get(by);
      if (!ofLastAct(by) || !as || as.moves || !sameCounter(seen.before, chosen.gen) || !sameCounter(seen.after, chosen.gen) || !seen.admitted) return false;
      const place = keyboardAt();
      approve(changedParts(seen.was, place), place);
      write({ ...chosen, place });
      return true;
    },
    // W9: the app's answer to his own press took the button his keys were
    // on (slk.pressAnswered), in a commit by no request that moved nothing
    // of slk's (the counter before and after it his choice's), the press
    // (id) a request of his last act, the gate admitting just before it,
    // and his keys still in the ground part they were in, on the target
    // it showed: the keys are on the message he pressed in (watchTyping
    // selects it), or on the page's selection once that message is gone.
    // No part is approved: the part shows the target he approved.
    pressAnswered(seen, id, place) {
      const part = seen.was.focus.part;
      if (!ofLastAct(id) || !seen.admitted || !sameCounter(seen.before, chosen.gen) || !sameCounter(seen.after, chosen.gen)) return false;
      if (!groundPart(part) || place.focus.part !== part || (place.parts[part] || '') !== (seen.was.parts[part] || '') || !isApproved(place)) return false;
      land(place, columnOfPart(part));
      write({ ...chosen, place });
      return true;
    },
    // W7: his window's width moved his keys to the column that shows
    // (columns.js). The ground under any layer is where he put them when
    // he approved its target (landUnder); no part is approved here. With
    // slk unmoved since he chose (mayTake) and his keys still in the
    // layer they were in, they are where they are now. A layer the width
    // closed (a menu or picker whose message it hid), or no layer, leaves
    // chosen as it was: his next key follows where they are (W4).
    // W8: his press refused where slk drew what he pressed again, slk
    // unmoved since he chose (mayTake; inside his own request's wait slk
    // may have moved his keys): the keys are where the
    // page gave the cursor back, in a place he approved. What his last
    // act sent and waits for stays his: the refused press sent nothing.
    givenBack() {
      const place = keyboardAt();
      if (!mayTake(place)) return false;
      write({ ...chosen, place });
      if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));
      return true;
    },
    windowMoves() {
      landUnder();
      if (!chosen) return false;
      const place = keyboardAt();
      const took = mayTake(place) && place.focus.part.startsWith('layer ') && place.focus.part === chosen.place.focus.part;
      if (took) write({ ...chosen, place });
      return took;
    },
  };
})();

