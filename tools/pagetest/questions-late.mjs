// A question that opens on slk's answer (x asks slk about the message's
// previews first; a join asks slk first) opens only when its message is
// still the selected one and passes the check (slk.ask, ask.js). For each
// such question in slk.ask's registry and each way to lose its target
// while slk's answer is on its way (questions/stub.mjs), slk.ask refuses
// to open it, and no answer sends anything.
import { setup, openers, isAnswer, sends, kindsOrFail, losses, answerAll, state, check, sleep } from './questions/stub.mjs';

const targetSel = (o) => `#${o.target.replace('.', '\\.')}`;
import { done } from './lib.mjs';

const h = await setup('questions-late');
const kinds = (await kindsOrFail(h)).filter((k) => openers[k].late);

// What each late question sends, so its answers are known before it opens.
for (const kind of kinds) {
  await h.reset({ width: 1440, thread: true });
  await openers[kind].open(h);
  await h.until(() => h.isOpen(kind));
  const t = await h.table();
  for (const a of t?.answers || []) sends.add(a.sends);
  openers[kind].table = t;
}

// A question asked by a request that moves the keys (x asks for the
// message's More, a join asks to open the channel): the page waits for
// slk's answer ("Opening…"), and a key or a press meanwhile does nothing.
// The reader goes on only once he stops waiting (Esc), as he would.
const stopWaiting = async () => {
  if (!(await h.js('!!slk.chosen()?.waiting'))) return;
  await h.page.key('Escape');
  await h.until(() => h.js('!slk.chosen()?.waiting'), 1000);
};
for (const kind of kinds) {
  const o = openers[kind];
  for (const loss of losses.filter((l) => l.late && (!l.applies || l.applies(o, kind)))) {
    h.cell(`${kind} / late / ${loss.name}`);
    await h.reset(loss.start);
    state.delay = 700;
    const answered = h.s.answered;
    await o.open(h);
    await stopWaiting();
    await loss.run(h, o, true);
    const came = await h.until(() => h.s.answered > answered, 3000);
    await sleep(250);
    const asked = await h.js('asked.slice()');
    const openedOnce = asked.some(([k, r]) => k === kind && r);
    const posted = (await answerAll(h, o.table)).filter((p) => isAnswer(p, sends));
    check(`${kind} / ${loss.name} while slk's answer is on its way: the question does not open, and no answer sends anything`, came && !openedOnce && !posted.length, { came, asked, posted });
    // An answer above can ask slk again; its reply lands before the next
    // cell starts.
    await sleep(state.delay + 200);
  }
}

// The reader goes on to something else while slk's answer is on its way,
// on the same message, with keys a keyboard sends: typing in the channel
// box, the More menu, the delete question. The late question never opens:
// the box keeps the cursor and the text, the menu or the other question
// stays, the next keys answer nothing of it, and a quiet note says to ask
// again.
const box = '#col-chan textarea';
const movesOn = [
  {
    name: 'clicks into the channel box and types',
    run: async () => {
      await h.aim(box, { block: 'nearest' });
      for (const k of 'Looks') await h.page.key(k);
    },
    after: ['y', ' ', 'Enter'],
    holds: () => h.js(`document.activeElement === document.querySelector('${box}') && document.querySelector('${box}').value.startsWith('Looks')`),
  },
  {
    name: 'opens the More menu',
    run: () => h.press('M'),
    after: ['Enter'],
    holds: () => h.js("slk.top()?.name === 'more'"),
  },
  {
    name: 'opens the delete question',
    applies: (o) => o.target === 'c-6.0',
    run: () => h.press('D'),
    after: ['Escape'],
    holds: () => h.isOpen('delete'),
  },
];
for (const kind of kinds) {
  const o = openers[kind];
  for (const m of movesOn) {
    if (m.applies && !m.applies(o)) continue;
    h.cell(`${kind} / late / the reader ${m.name}`);
    await h.reset({ width: 1440, thread: true });
    state.delay = 700;
    const answered = h.s.answered;
    await o.open(h);
    await sleep(100);
    await stopWaiting();
    await m.run();
    const came = await h.until(() => h.s.answered > answered, 3000);
    await sleep(250);
    const asked = await h.js('asked.slice()');
    const openedOnce = asked.some(([k, r]) => k === kind && r);
    const held = await m.holds();
    const n = h.posts();
    const said = await h.js(`document.querySelector(${JSON.stringify(targetSel(o) + ' .note')})?.textContent || ''`);
    for (const k of m.after) await h.page.key(k);
    await sleep(250);
    const posted = h.since(n).filter((p) => isAnswer(p, sends) && openers[kind].table?.answers.some((a) => a.sends === p.type));
    check(`${kind} / the reader ${m.name} while slk's answer is on its way: the question does not open, that stays as it was, a note says to ask again, and the next keys answer nothing of it`,
      came && !openedOnce && held && /ask again|again to/.test(said) && !posted.length, { came, asked, held, said, posted });
    await sleep(state.delay + 200);
  }
}

check('no script errors', !h.page.scriptErrors().length, h.page.scriptErrors());
done();
// page-test: gate areas=hold-press
