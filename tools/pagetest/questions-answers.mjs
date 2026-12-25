// The page's questions (slk.ask, ask.js) with their target in view and
// selected: each answer, by a click, by Enter or Space on its button and
// by its letter, sends its action once and ends the question; Esc and
// the dismiss button send nothing, and Space on the dismiss button, its
// keyup 64 ms after its keydown, toasts and holds nothing. The key line names exactly what the
// keys do, with the focus on each button; Tab stays inside the question,
// and an act of his that lets go of the cursor leaves it back on the
// button it was on (page.js, cursorToTop). Each question is shot at 1440 and 760. The questions
// walked are slk.ask's own registry (questions/stub.mjs).
import { setup, openers, opened, readTable, isAnswer, sends, kindsOrFail, state, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('questions-answers');
// NOTICE is every word of a notice of slk moving that the page shows
// (none: the page has no such notice).
const NOTICE = "document.body.innerText.match(/Keys held|slk moved|on its own|Go on/g) || []";
const kinds = await kindsOrFail(h);

const startOf = (o) => ({ width: 1440, thread: true, view: o.view || '' });

for (const kind of kinds) {
  const o = openers[kind];
  await h.reset(startOf(o));
  if (!(await opened(h, kind))) {
    check(`the ${kind} question opens`, false, await h.openLayers());
    continue;
  }
  const table = await readTable(h);
  await h.reset(startOf(o));
  const all = [...table.answers.map((a, i) => ({ ...a, i })), { ...table.dismiss, i: table.answers.length, dismiss: true }];

  // Each answer, each way.
  for (const a of all) {
    const ways = [...(a.button ? ['click', 'Enter', 'Space'] : []), a.dismiss ? 'Escape' : a.key].filter(Boolean);
    for (const way of ways) {
      h.cell(`${kind} ${a.label} ${way}`);
      await h.reset(startOf(o));
      await opened(h, kind);
      await h.keep();
      const n = h.posts();
      if (way === 'click') {
        const [x, y] = await h.js(`(() => { const r = kept[${a.i}].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
        await h.page.mouse(x, y, true);
      } else if (way === 'Space' && a.dismiss) {
        // Its keyup 64 ms after its keydown, as a hand presses it: the
        // answer acted at the keydown, so the keyup has no click left and
        // refuses nothing (page.js, spaceActed).
        await h.page.asReader(`kept[${a.i}].focus()`);
        await h.js("(() => { window.__toasts = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()");
        await h.page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ', unmodifiedText: ' ' });
        await sleep(64);
        await h.page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      } else if (way === 'Enter' || way === 'Space') {
        await h.page.asReader(`kept[${a.i}].focus()`);
        await h.page.key(way === 'Enter' ? 'Enter' : ' ');
      } else {
        await h.page.key(way);
      }
      if (!a.dismiss) await h.until(() => h.since(n).some((p) => isAnswer(p, sends)));
      await sleep(150);
      const posted = h.since(n).filter((p) => isAnswer(p, sends));
      const gone = await h.gone(kind);
      const ok = a.dismiss ? !posted.length : posted.length === 1 && posted[0].type === a.sends;
      const lateUp = way === 'Space' && a.dismiss ? { toasts: await h.js('window.__toasts'), held: await h.js('slk.holding()') } : null;
      const quiet = !lateUp || (!lateUp.toasts.length && !lateUp.held);
      check(`${kind}: ${way} on ${a.label} ${a.dismiss ? 'sends nothing' : `sends ${a.sends} once`} and ends the question${lateUp ? ', its keyup 64 ms later toasting and holding nothing' : ''}`, ok && gone && quiet, { posted, gone, ...lateUp });
    }
  }

  // The key line, with the focus on each button, and Tab moving between
  // the buttons without leaving the question.
  h.cell(`${kind} key line`);
  await h.reset(startOf(o));
  await opened(h, kind);
  const nButtons = await h.keep();
  // Esc for the dismissal is always there, last; with the cursor on the
  // dismissal Enter does the same, and the line says it once ("↵ Esc").
  const want = (focus) => {
    const out = [];
    for (const a of all) {
      if (a.dismiss) continue;
      if (focus === a.label) out.push(`↵ ${a.label}`);
      else if (a.key) out.push(`${a.key} ${a.label}`);
    }
    const no = all.find((a) => a.dismiss);
    return [...out, `${focus === no.label ? '↵' : ''}Esc ${no.label}`];
  };
  const bad = [];
  const seen = new Set();
  for (let t = 0; t <= nButtons; t++) {
    const focus = (await h.focus()).replace(/^answer:/, '');
    const line = await h.line();
    seen.add(focus);
    const answersLine = line.filter((l) => !l.startsWith('Tab '));
    if (JSON.stringify(answersLine) !== JSON.stringify(want(focus))) bad.push({ focus, line, want: want(focus) });
    // Each button's own key cap says what the key line says of it.
    const caps = await h.js('(() => { const q = slk.ask.current(); return [...q.answers, q.dismiss].filter((a) => a.button).map((a) => [a.label, a.button.querySelector(":scope > kbd")?.textContent || ""]); })()');
    const wantCaps = all.filter((a) => a.button).map((a) => [a.label, focus === a.label ? '↵' : a.dismiss ? 'Esc' : a.key || '']);
    if (JSON.stringify(caps) !== JSON.stringify(wantCaps)) bad.push({ focus, caps, wantCaps });
    if (!all.some((a) => a.label === focus)) bad.push({ tab: t, focus, why: 'the focus left the question' });
    await h.page.key('Tab');
  }
  const lastOn = (await h.focus()).replace(/^answer:/, '');
  await h.blur();
  const back = (await h.focus()).replace(/^answer:/, '');
  const backLine = await h.line();
  if (back !== lastOn || JSON.stringify(backLine.filter((l) => !l.startsWith('Tab '))) !== JSON.stringify(want(lastOn))) bad.push({ blurred: true, was: lastOn, back, line: backLine });
  check(`${kind}: the key line, and each button's key cap, name ↵ for the focused button's answer only, each letter, Esc last (with ↵ on the dismissal), and Tab where it goes; Tab never leaves the question, and his act that lets go of the cursor leaves it on the button it was on`, !bad.length && seen.size === nButtons, { bad, seen: [...seen], nButtons });

  // Enter and Space with Ctrl, Alt or Shift on any of its buttons do
  // nothing: the question stays and nothing is sent.
  {
    h.cell(`${kind} modified Enter and Space`);
    await h.reset(startOf(o));
    await opened(h, kind);
    const nButtons = await h.keep();
    const bad = [];
    for (let i = 0; i < nButtons; i++) {
      for (const key of ['Enter', ' ']) {
        for (const mod of ['alt', 'ctrl', 'shift']) {
          if (!(await h.isOpen(kind))) {
            await h.closeAll();
            await opened(h, kind);
            await h.keep();
          }
          await h.js(`kept[${i}].focus()`);
          const n = h.posts();
          await h.page.key(key, { [mod]: true });
          await sleep(120);
          const posted = h.since(n).filter((p) => isAnswer(p, sends));
          const open = await h.isOpen(kind);
          if (posted.length || !open) bad.push({ button: i, key, mod, open, posted: posted.map((p) => p.type) });
        }
      }
    }
    check(`${kind}: Enter and Space with Ctrl, Alt or Shift on each of its buttons send nothing and leave it open`, !bad.length, bad);
  }

  // Asked again while slk has not settled the first answer (after a
  // refresh of every part): the question does not open and nothing is
  // sent twice; once slk settles it, the question opens again.
  {
    h.cell(`${kind} again while pending`);
    await h.reset(startOf(o));
    state.pending = true;
    await opened(h, kind);
    const n = h.posts();
    await h.page.asReader('slk.ask.current().answers[0].button.click()');
    await h.until(() => h.since(n).some((p) => isAnswer(p, sends)));
    await sleep(150);
    h.s.push('channel', 'thread', 'view-drafts', 'outcomes');
    await sleep(300);
    await h.closeAll();
    await h.blur();
    await openers[kind].open(h);
    const again = await h.until(() => h.isOpen(kind), 800);
    if (again) {
      await h.page.asReader('slk.ask.current().answers[0].button.click()');
      await sleep(200);
    }
    const posted = h.since(n).filter((p) => isAnswer(p, sends)).map((p) => p.type);
    for (const oc of state.outcomes) if (oc[1] === 'pending') oc.splice(1, 2, 'refused', 'The check refused it.');
    state.pending = false;
    h.s.push('outcomes');
    await sleep(300);
    await h.closeAll();
    await h.blur();
    const after = await opened(h, kind);
    check(`${kind}: asked again while slk has not settled its answer, it does not open and nothing is sent twice; once slk settles it, it opens`, !again && posted.length === 1 && after, { again, posted, after });
  }

  // A letter in the other case is not the answer's, as the terminal
  // binds only its own: it dismisses the question and sends nothing.
  for (const a of table.answers.filter((x) => x.key && x.key.toUpperCase() !== x.key)) {
    const upper = a.key.toUpperCase();
    h.cell(`${kind} ${upper}`);
    await h.reset(startOf(o));
    await opened(h, kind);
    await h.keep();
    const n = h.posts();
    await h.page.key(upper);
    await sleep(150);
    const posted = h.since(n).filter((p) => isAnswer(p, sends));
    check(`${kind}: ${upper} is not ${a.key}: it sends nothing and ends the question`, !posted.length && (await h.gone(kind)), posted);
  }

  // The focused button shows its ring as the question opens, by a click
  // as much as by a key.
  {
    h.cell(`${kind} focus ring`);
    await h.reset(startOf(o));
    await opened(h, kind);
    const ring = await h.js('(() => { const a = document.activeElement; const q = slk.ask.current(); return { on: !!q && [...q.answers, q.dismiss].some((x) => x.button === a), outline: getComputedStyle(a).outlineStyle }; })()');
    check(`${kind}: the button it focuses as it opens shows its focus ring`, ring.on && ring.outline !== 'none', ring);
  }

  // A click on a hint in the key line does what its key does: an
  // answer's sends it once, Esc's (or ↵'s on the dismissal) dismisses,
  // Tab's moves the focus to the button it names. Under a picker's shade
  // the line is dimmed and the shade takes the click, as any click
  // outside the picker: then it answers nothing.
  {
    h.cell(`${kind} key line clicks`);
    const bad = [];
    for (const a of all) {
      await h.reset(startOf(o));
      await opened(h, kind);
      const hint = await h.js(`(() => { const b = [...document.querySelectorAll('#hints button')].find((e) => e.textContent.trim().replace(/\\s+/g, ' ').endsWith(' ${a.label}')); if (!b) return null; const r = b.getBoundingClientRect(); const at = [r.left + r.width / 2, r.top + r.height / 2]; return { tab: b.textContent.trim().startsWith('Tab'), at, covered: !b.contains(document.elementFromPoint(...at)) }; })()`);
      if (!hint) {
        bad.push({ hint: a.label, found: false });
        continue;
      }
      const n = h.posts();
      await h.page.mouse(hint.at[0], hint.at[1], true);
      if (hint.covered) {
        await sleep(150);
        const posted = h.since(n).filter((p) => isAnswer(p, sends)).map((p) => p.type);
        if (!o.panel || posted.length) bad.push({ hint: a.label, covered: true, posted });
        continue;
      }
      if (hint.tab) {
        await sleep(150);
        const focus = await h.focus();
        if (focus !== `answer:${a.label}`) bad.push({ hint: `Tab ${a.label}`, focus });
        continue;
      }
      if (!a.dismiss) await h.until(() => h.since(n).some((p) => isAnswer(p, sends)), 1500);
      await sleep(150);
      const posted = h.since(n).filter((p) => isAnswer(p, sends)).map((p) => p.type);
      const gone = await h.gone(kind);
      const ok = a.dismiss ? !posted.length : posted.length === 1 && posted[0] === a.sends;
      if (!ok || !gone) bad.push({ hint: a.label, posted, gone });
    }
    check(`${kind}: a click on each hint of the key line does what its key does`, !bad.length, bad);
  }

  // Letters typed in a field while the question is open go into the
  // field and answer nothing: each answer's letter, and the digits.
  if (!o.panel && !o.view) {
    h.cell(`${kind} letters in a field`);
    await h.reset(startOf(o));
    await opened(h, kind);
    await h.aim('#col-chan textarea');
    const typed = table.answers.map((a) => a.key).filter(Boolean).join('') + '12';
    const n = h.posts();
    for (const ch of typed) await h.page.key(ch);
    await sleep(200);
    const posted = h.since(n).filter((p) => isAnswer(p, sends));
    const box = await h.js("document.querySelector('#col-chan textarea').value");
    await h.js("(() => { const t = document.querySelector('#col-chan textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); t.blur(); })()");
    check(`${kind}: "${typed}" typed in the channel box while it is open goes into the box and answers nothing`, !posted.length && box.endsWith(typed), { box, posted });
  }

  // How it looks: at 1440 with a thread beside, and at 760 alone.
  for (const [width, thread] of [[1440, true], [760, false]]) {
    await h.reset({ width, thread, view: o.view || '' });
    await opened(h, kind);
    await sleep(150);
    await h.page.shot(`q-${kind}-${width}.png`);
  }
}

// A key held down that opens a question goes on repeating after it
// opens: the repeats answer nothing.
const held = [
  {
    name: 'Enter held on the More menu\'s preview row', kind: 'remove-preview', sends: 'remove-preview', key: 'Enter',
    open: async () => {
      await h.sel('c-6.0');
      await h.press('M');
      await h.until(() => h.js("[...document.querySelectorAll('#more-menu .more-row')].some((b) => b.textContent.includes('preview'))"));
      const i = await h.js("[...document.querySelectorAll('#more-menu .more-row')].findIndex((b) => b.textContent.includes('preview'))");
      for (let j = 0; j < i; j++) await h.page.key('ArrowDown');
    },
  },
  {
    name: 'Enter held in the forward picker', kind: 'forward-ask', sends: 'forward', key: 'Enter',
    open: async () => {
      await h.sel('c-6.0');
      await h.press('F');
      await h.until(() => h.js("document.querySelectorAll('.forward-shade .jump-row').length > 0"));
    },
  },
  {
    name: 'Space held on the message bar\'s Delete', kind: 'delete', sends: 'delete', key: ' ',
    open: async () => {
      await h.sel('c-6.0');
      await h.page.mouse(...(await h.js("(() => { const r = document.querySelector('#c-6\\\\.0 .main').getBoundingClientRect(); return [r.left + 40, r.top + 10]; })()")), false);
      await h.until(() => h.js("!!document.querySelector('#c-6\\\\.0 .acts button[data-action=\"delete\"]')"));
      // He puts the cursor on it himself (page.asReader): a script's
      // focus is none of his, and the page holds his Space, saying slk moved.
      await h.page.asReader("document.querySelector('#c-6\\\\.0 .acts button[data-action=\"delete\"]').focus()");
    },
  },
];
for (const c of held.filter((c) => kinds.includes(c.kind))) {
  h.cell(c.name);
  await h.reset({ width: 1440, thread: true });
  await c.open();
  const n = h.posts();
  await h.page.key(c.key, { repeat: 4 });
  await sleep(300);
  const opened = await h.isOpen(c.kind);
  const posted = h.since(n).filter((p) => p.type === c.sends);
  check(`${c.name}: the question opens and the repeats answer nothing`, opened && !posted.length, { opened, posted });
}

// The bar's Delete pressed with the mouse: the question's Delete has the
// focus, and shows it.
if (kinds.includes('delete')) {
  h.cell('delete by a click: focus ring');
  await h.reset({ width: 1440, thread: true });
  await h.sel('c-6.0');
  await h.page.mouse(...(await h.js("(() => { const r = document.querySelector('#c-6\\\\.0 .main').getBoundingClientRect(); return [r.left + 40, r.top + 10]; })()")), false);
  await h.aim('#c-6\\.0 .acts button[data-action="delete"]', { block: 'nearest' });
  await h.until(() => h.isOpen('delete'));
  await h.frame();
  const ring = await h.js("(() => { const a = document.activeElement; return { focus: a.className, outline: getComputedStyle(a).outlineStyle }; })()");
  check('delete opened by a click on the bar: its focused Delete shows its focus ring', ring.focus.includes('yes') && ring.outline !== 'none', ring);
}

// A key cap is no part of what a button is (page.js, slk.identity): the
// press on Join gives it the cursor at its click (as a press on any
// control that is no field does), which turns its cap to ↵ after the
// press began on it, and the click still acts. What each letter acts on
// is part of the place: a question drawn again in place with its answers
// swapped holds the keys.
if (kinds.includes('join')) {
  h.cell('join: press, then click');
  await h.reset(startOf(openers.join));
  await opened(h, 'join');
  const join = "slk.ask.current().answers.find((a) => a.label === 'Join').button";
  const [x, y] = await h.js(`(() => { const r = (${join}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  await h.page.mouse(x, y, false);
  await h.page.untilClickActs([x, y]);
  const n = h.posts();
  const capBefore = await h.js(`(${join}).querySelector('kbd')?.textContent || ''`);
  // The cap as the click's listeners see it, after the page's own.
  await h.js(`(() => { const b = ${join}; window.capAtClick = null; addEventListener('click', () => { capAtClick = b.querySelector('kbd')?.textContent || ''; }, { capture: true, once: true }); })()`);
  await h.page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await h.page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  const capPressed = await h.js('capAtClick');
  await h.until(() => h.since(n).some((p) => isAnswer(p, sends)), 1500);
  const posted = h.since(n).filter((p) => isAnswer(p, sends)).map((p) => p.type);
  check('join: the press on Join turns its cap to ↵ at its click, and the click still sends open-mentioned-channel once', capBefore !== '↵' && capPressed === '↵' && JSON.stringify(posted) === JSON.stringify(['open-mentioned-channel']), { capBefore, capPressed, posted });
}
if (kinds.includes('delete')) {
  h.cell('delete: its answers swapped in place');
  await h.reset(startOf(openers.delete));
  await opened(h, 'delete');
  await h.page.endHold();
  const n = h.posts();
  // A script draws the question again in place with the words of its two
  // answers swapped: y now sits on the button that says Keep. No code of
  // the page's does this (ask.js draws a question once, and ends it when
  // its host is drawn again); the page once held the next key for it.
  // Now y is the answer the question gave y when it opened.
  await h.js(`(() => {
    const [yes, no] = ['Delete', 'Keep'].map((l) => slk.ask.current().answers.concat(slk.ask.current().dismiss).find((a) => a.label === l).button);
    const [ty, tn] = [yes, no].map((b) => [...b.childNodes].find((c) => c.nodeType === 3 && c.textContent.trim()));
    [ty.textContent, tn.textContent] = [tn.textContent, ty.textContent];
  })()`);
  await h.frame();
  await h.page.key('y');
  await sleep(200);
  const notice = await h.js(NOTICE);
  const posted = h.since(n).filter((p) => isAnswer(p, sends)).map((p) => p.type);
  check('delete: a script swaps the words of the question\'s answers in place: the page says nothing, and y is still the answer the question opened with (delete, sent once)', !notice.length && JSON.stringify(posted) === '["delete"]', { notice, posted, line: await h.line() });
}
if (kinds.includes('delete')) {
  h.cell('delete: its letters swapped in place');
  await h.reset(startOf(openers.delete));
  await opened(h, 'delete');
  await h.page.endHold();
  const n = h.posts();
  // A script draws the question again with the same answers in the same
  // places, and only their key caps swapped: y now sits on Keep. No code
  // of the page's does this either; y is the answer the question gave y
  // when it opened.
  await h.js(`(() => {
    const [yes, no] = ['Delete', 'Keep'].map((l) => slk.ask.current().answers.concat(slk.ask.current().dismiss).find((a) => a.label === l).button.querySelector('kbd'));
    [yes.textContent, no.textContent] = [no.textContent, yes.textContent];
    [yes.dataset.letter, no.dataset.letter] = [no.dataset.letter, yes.dataset.letter];
  })()`);
  await h.frame();
  await h.page.key('y');
  await sleep(200);
  const notice = await h.js(NOTICE);
  const posted = h.since(n).filter((p) => isAnswer(p, sends)).map((p) => p.type);
  check('delete: a script swaps the key caps of the question\'s answers in place: the page says nothing, and y is still the answer the question opened with (delete, sent once)', !notice.length && JSON.stringify(posted) === '["delete"]', { notice, posted, line: await h.line() });
}
if (kinds.includes('delete')) {
  // Any key a question does not name dismisses it. A button a script adds
  // to the question later, with a letter on it, is no answer of the
  // question's: that letter dismisses it, as before the button came.
  h.cell('delete: a letter arrives later');
  await h.reset(startOf(openers.delete));
  await opened(h, 'delete');
  await h.page.endHold();
  const n = h.posts();
  await h.js(`(() => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.innerHTML = 'Hide it <kbd>h</kbd>';
    slk.ask.current().answers[0].button.after(b);
  })()`);
  await h.frame();
  await h.page.key('h');
  await sleep(200);
  const notice = await h.js(NOTICE);
  const open = await h.js('!!slk.ask.current()');
  check('delete: a button with a letter that a script adds to the question later: the page says nothing, the letter dismisses the question as any key it does not name, and nothing is sent', !notice.length && !open && !h.since(n).filter((p) => isAnswer(p, sends)).length, { notice, open, line: await h.line() });
}

check('no script errors', !h.page.scriptErrors().length, h.page.scriptErrors());
done();
