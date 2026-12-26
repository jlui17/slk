// A question never outlives what it asks about (slk.ask, ask.js). For
// every question in slk.ask's registry and every way to lose its target
// (questions/stub.mjs: a resize, a thread slk opens at 1100 and 760, slk
// switching the conversation, a part update removing it, a click on
// another message, k, a wheel or a script scrolling it away, another
// question, the workspace menu, a cover, the image viewer over it), the
// question ends by itself, and then no answer (a click on its buttons as
// they were, Enter, Space, each letter) sends anything. Where a way takes
// nothing away (a narrow window in the t3 look's Slack view keeps a
// view's row on the page), the question stays and Enter sends its answer
// once. Then the same cells with the target lost and the answer in one
// task, before any observer can run: the check at answer time alone
// refuses them.
import { setup, openers, opened, readTable, isAnswer, sends, kindsOrFail, losses, answerAll, targetEl, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('questions-lost');
const kinds = await kindsOrFail(h);
const only = process.env.QUESTIONS_LOSSES?.split(',').map(Number);

for (const kind of kinds) {
  const o = openers[kind];
  for (const [li, loss] of losses.entries()) {
    if (only && !only.includes(li)) continue;
    if (loss.applies && !loss.applies(o, kind)) continue;
    const at = { ...o, ...(loss.target ? { target: loss.target } : {}) };
    h.cell(`${kind} / ${loss.name}`);
    await h.reset({ ...loss.start, view: o.view || '' });
    if (loss.open) await loss.open(h);
    else await openers[kind].open(h);
    const isOpen = await h.until(() => h.isOpen(kind));
    await h.frame();
    const table = await readTable(h);
    await h.keep();
    await loss.run(h, at);
    if (loss.stays?.(o)) {
      await sleep(600);
      const stayed = (await h.isOpen(kind)) && !(await h.gone(kind));
      const n = h.posts();
      await h.page.key('Enter');
      await sleep(300);
      const posted = h.since(n).filter((p) => isAnswer(p, sends));
      check(`${kind} / ${loss.name}: what it asks about stays on the page, so the question stays open and Enter sends its answer once`, isOpen && stayed && posted.length === 1, { isOpen, stayed, line: await h.line(), posted });
      continue;
    }
    const ended = await h.until(() => h.gone(kind));
    const line = await h.line();
    const posted = (await answerAll(h, table)).filter((p) => isAnswer(p, sends));
    check(`${kind} / ${loss.name}: the question ends by itself and no answer sends anything`, isOpen && ended && !posted.length, { isOpen, ended, line, posted, fresh: h.fresh });
  }
}

// The target lost and the answer in one task: hidden by visibility, a
// script scrolling it away, the keyboard moving to the other column. Each
// answer way runs in the same task as the loss, so only the check at
// answer time stands between them.
const sameTask = [
  { name: 'hidden by an ancestor', hide: "(q.el.closest('.col, .forward-shade, .st-shade')).style.visibility = 'hidden'", undo: "for (const e of document.querySelectorAll('.col, .forward-shade, .st-shade')) e.style.visibility = ''" },
  { name: 'scrolled away', panel: false, hide: "(() => { const s = q.el.closest('.stream, .vstream'); s.scrollTop += (s.classList.contains('vstream') ? 1 : -1) * s.clientHeight * 1.5; })()", undo: '' },
  // A question about a theme file is in Settings' panel, over the
  // columns: the keyboard is in none of them while it is open.
  { name: 'the keyboard moved to the other column', file: false, hide: "slk.focusColumn(document.getElementById(slk.col.id === 'thread' ? 'channel' : 'thread'))", undo: '' },
];
for (const kind of kinds) {
  const o = openers[kind];
  for (const v of sameTask) {
    if (v.panel === false && o.panel) continue;
    if (v.file === false && o.file) continue;
    for (const way of ['click', 'letter', 'Enter']) {
      h.cell(`${kind} / same task: ${v.name} / ${way}`);
      await h.reset({ width: 1440, thread: true, view: o.view || '' });
      await opened(h, kind);
      const table = await readTable(h);
      const letter = table.answers.find((a) => a.key)?.key;
      if (way === 'letter' && !letter) continue;
      const n = h.posts();
      const fire = way === 'click' ? 'b.click()'
        : way === 'letter' ? `document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(letter || '')}, bubbles: true, cancelable: true }))`
          : "document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))";
      // As one key of the reader's: the keyboard moves only in an act.
      await h.page.asReader(`(() => { const q = slk.ask.current(); const b = q.answers[0].button; b.focus(); ${v.hide}; ${fire}; })()`);
      await sleep(200);
      const posted = h.since(n).filter((p) => isAnswer(p, sends));
      const ended = await h.until(() => h.isOpen(kind).then((x) => !x));
      if (v.undo) await h.js(v.undo);
      check(`${kind} / same task: ${v.name}, then ${way}: nothing is sent and the question ends`, !posted.length && ended, { posted, ended, target: targetEl(o) });
    }
  }
}

check('no script errors', !h.page.scriptErrors().length, h.page.scriptErrors());
done();
// page-test: areas=hold-press
