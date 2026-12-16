// Every layer opened for a message (one whose target() names it: slk.layer
// in page.js, target.js) on the newest message, the oldest one on screen
// and one in the middle, at the sizes given: it opens and stays open, its
// message stays (partly) on screen, it shows whole, slk.placeLayer (target.js)
// placed it for that message, the keys reach every item in it and the
// keyboard's item shows, and Esc closes it with the cursor back where it
// was. The layers come from the page's registry: a layer for a message
// that this walk does not open fails. placement-420.mjs, -560 and -900
// each walk one height at both widths, so each stays inside the time a
// check file has.
import { stub, browser, check, done, sleep, esc, fixture } from '../lib.mjs';
import fs from 'node:fs';

// The thread: nine messages of one kind, of one, two and three lines, the
// kind a layer needs (its own message, someone else's, a link preview, a
// mention, a button that asks first, an image not loaded).
const VARIANTS = ['own', 'other', 'preview', 'mention', 'card', 'held'];
const TEXT = [
  'Short one.',
  'The export ran at two and wrote the first file, then stopped before the second one.',
  'Can someone look at the kiosk at Pier 9 after lunch? It dropped three rentals this morning, and the log from the offline window would help us compare it with the one from Dockside before Monday.',
];
const WHO = ['Ines Okafor', 'Tomás Varga', 'Nadia Brook'];
const N = 9;
const tsOf = (v, i) => `${1796300000 + VARIANTS.indexOf(v) * 10000 + i * 60}.000100`;
function msgHTML(v, i) {
  const text = TEXT[i % 3];
  let body = `<p>${text}</p>`;
  if (v === 'mention') body = `<p>${text} Notes are in <button type="button" class="mention" data-channel="C7" data-name="launch-retro">#launch-retro</button>.</p>`;
  if (v === 'card') body = `<div class="bk"><p>${text}</p></div><div class="buttons"><button type="button" class="btn press main" data-index="0" data-block="b${i}" data-action="ship" data-drawn="d${i}" data-confirm-title="Ship release 4.${i}?" data-confirm-text="It goes out to every customer now." data-confirm-ok="Ship" data-confirm-dismiss="Not yet">Ship it</button></div>`;
  if (v === 'preview') body += '<div class="att"><b>Release 12</b><p>What changed in the kiosk app.</p></div>';
  if (v === 'held') body += `<figure><div class="shot"><div class="held" data-held="ask" data-image="gui-held-${i}" data-host="tiles.example" data-external="1"><span class="hwhat"><span class="hname">Map tiles ${i}</span><span class="hmeta">Not loaded · from tiles.example</span></span><button type="button" class="held-load">Load</button></div></div></figure>`;
  body += '<div class="reacts"><button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>2</button></div>';
  const own = v === 'other' || v === 'card' ? '' : ' own';
  return `<article class="msg${own}" id="m-${tsOf(v, i)}"><time class="time" title="Today">9:${10 + i}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${WHO[i % 3]}</span></div><div class="body">${body}</div></div></article>`;
}
const threadOf = (v) => `<div class="msgs" data-team="T1" data-thread="C1/${tsOf(v, 0)}"><div class="day" id="d-${tsOf(v, 0)}">Today</div>${Array.from({ length: N }, (_, i) => msgHTML(v, i)).join('')}</div>`;

const EMOJI = { used: 2, emoji: ['thumbsup', 'eyes', 'tada', 'white_check_mark', 'rocket', 'bike', 'wrench', 'receipt', 'clock3', 'sparkles', 'fire', 'heart', 'star', 'sun'].map((name, i) => ({ name, react: name, html: String.fromCodePoint(0x1f600 + i) })) };
const fx = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const HASH = '<span class="g" aria-hidden="true">#</span>';
const state = { variant: 'own', outcomes: [], more: null, forwardGen: 0, emojiGen: 0, card: '', shortcuts: '' };
const parts = {
  list: () => fx('merged', 'nothread', 'list.html'),
  'channel-head': () => fx('merged', 'nothread', 'channel-head.html'),
  channel: () => fx('merged', 'nothread', 'channel.html'),
  'channel-box': () => fx('merged', 'nothread', 'channel-box.html'),
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => threadOf(state.variant),
  box: () => `<div data-team="T1" data-thread="C1/${tsOf(state.variant, 0)}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>`,
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  more: () => {
    const a = state.more;
    if (!a) return '';
    const previews = state.variant === 'preview' ? '<li data-preview="1" data-url="https://notes.example/r12">Release 12</li>' : '';
    const reacted = ['eyes', 'tada', 'rocket', 'fire', 'heart', 'bike', 'star', 'sun'].map((e, i) => `<li data-emoji="${e}" data-count="${i + 2}"><i>Ines Okafor</i><i>Tomás Varga</i></li>`).join('');
    return `<div data-id="${esc(a.id)}" data-message="${esc(a.ts)}" data-pieces="d1" data-tab="true" data-pane="true" data-own="${state.variant !== 'other'}"><ul class="pieces"><li data-kind="link" data-text="https://example.com/a" data-detail="">URL</li></ul><ul class="links"><li data-url="https://acme.slack.com/archives/C2/p100">#launches</li></ul><ul class="reacted">${reacted}</ul><ul class="previews">${previews}</ul></div>`;
  },
  forward: () => (state.forwardGen ? `<i data-team="T1" data-gen="${state.forwardGen}"></i>` : ''),
  emoji: () => (state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : ''),
  profile: () => state.card,
  shortcuts: () => state.shortcuts,
  commands: () => `<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i><i data-col="thread" data-place="T1 C1/${tsOf(state.variant, 0)}" data-where="in #kiosk-app"></i></div>`,
};

export async function walk(sizes) {
  const s = await stub({
    part: (n) => parts[n]?.(),
    parts: Object.keys(parts),
    action(b, res) {
      res.statusCode = 202;
      res.end();
      const settle = (st, why, ...more) => {
        state.outcomes.push([b.id, st, why]);
        s.push(...more, 'outcomes');
      };
      if (b.type === 'message-more') {
        state.more = { id: b.id, ts: b.message };
        return settle('done', '', 'more');
      }
      if (b.type === 'forward-list') {
        state.forwardGen++;
        return settle('done', '', 'forward');
      }
      if (b.type === 'emoji-list') {
        state.emojiGen++;
        return settle('done', '', 'emoji');
      }
      if (b.type === 'shortcut-list') {
        state.shortcuts = fx('apps', 'shortcuts.html');
        return settle('done', '', 'shortcuts');
      }
      if (b.type === 'profile') {
        state.card = `<div class="pcard" data-id="${esc(b.id)}" data-team="T1" data-user="U1" data-name="Ines Okafor" data-email="true" data-huddle="false" data-url="https://tidewater.slack.com/team/U1"><div class="pc-head"><h2 class="pc-name">Ines Okafor</h2></div><p class="pc-sub">@ines</p><p class="pc-title">Kiosk lead</p><dl class="pc-details"><dt>Email</dt><dd>ines@tidewater.example</dd></dl></div>`;
        return settle('done', '', 'profile');
      }
      if (b.type === 'open-mentioned-channel' && !b.join) return settle('refused', 'You are not in that channel. slk joins it only after you confirm.');
      settle('pending');
    },
    other(name, req, res) {
      const u = new URL(name, 'http://x/');
      if (req.method !== 'GET') return false;
      if (u.pathname === '/forward') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ rows: ['launches', 'field-ops', 'kiosk-app', 'payments', 'support', 'harbor-loop', 'docks', 'rentals'].map((n, i) => ({ id: `C${i + 2}`, group: 'rest', unread: false, html: `${HASH}<span class="nm">${esc(n)}</span>`, name: `#${n}` })) }));
        return true;
      }
      if (u.pathname.startsWith('/emoji')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(EMOJI));
        return true;
      }
      return false;
    },
  });
  const page = await browser({ width: sizes[0][0], height: sizes[0][1] });
  const { js } = page;
  await page.open(s.url);
  await sleep(600);
  const until = async (fn, ms = 1500) => {
    for (let t = 0; t < ms; t += 25) {
      if (await fn()) return true;
      await sleep(25);
    }
    return false;
  };
  const frames = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const isOpen = (name) => js(`!!slk.layers.find((l) => l.name === ${JSON.stringify(name)})?.open()`);
  const openLayers = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
  const where = () => js("(() => { const a = document.activeElement; return !a || a === document.body ? 'body' : a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + (a.className ? '.' + String(a.className).trim().split(/\\s+/).join('.') : ''); })()");
  // __shownShare is the share of e that shows inside every box that clips it and
  // the window.
  await js(`window.__shownShare = (e) => {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) return 0;
    let [t, b, l, rt] = [r.top, r.bottom, r.left, r.right];
    for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
      const c = a.getBoundingClientRect();
      [t, b, l, rt] = [Math.max(t, c.top), Math.min(b, c.bottom), Math.max(l, c.left), Math.min(rt, c.right)];
    }
    [t, b, l, rt] = [Math.max(t, 0), Math.min(b, innerHeight), Math.max(l, 0), Math.min(rt, innerWidth)];
    return b > t && rt > l ? ((b - t) * (rt - l)) / (r.width * r.height) : 0;
  }`);
  // clickIn clicks, as the reader, a point that shows of what selector
  // finds in message id.
  const clickIn = async (id, selector) => {
    const p = await js(`(() => {
      const s = document.getElementById('stream').getBoundingClientRect();
      const e = document.getElementById(${JSON.stringify(id)}).querySelector(${JSON.stringify(selector)});
      const r = e.getBoundingClientRect();
      const top = Math.max(r.top, s.top), bottom = Math.min(r.bottom, s.bottom);
      return bottom - top < 4 ? null : [r.left + Math.min(8, r.width / 2), (top + bottom) / 2];
    })()`);
    if (!p) return false;
    await page.mouse(p[0], p[1], true);
    return true;
  };
  // clickMessage clicks, as the reader, a point of what shows of message
  // id that holds no control, which selects it: the time's column in the
  // slk look, and where the t3 look has no such column (its time sits by
  // the name), the first such point from the left across what shows.
  const clickMessage = async (id) => {
    const p = await js(`(() => {
      const m = document.getElementById(${JSON.stringify(id)});
      const s = document.getElementById('stream').getBoundingClientRect();
      const r = m.getBoundingClientRect();
      const top = Math.max(r.top, s.top), bottom = Math.min(r.bottom, s.bottom);
      if (bottom - top < 4) return null;
      for (let y = (top + bottom) / 2, i = 0; i < 2; i++, y = top + 2) {
        for (let x = r.left + 6; x < r.right - 6; x += 12) {
          const e = document.elementFromPoint(x, y);
          if (m.contains(e) && !e.closest('button, a, input, textarea, select, [role="button"]')) return [x, y];
        }
      }
      return null;
    })()`);
    if (!p) return false;
    await page.mouse(p[0], p[1], true);
    return true;
  };
  const menuItem = async (sel, text) => {
    const p = await js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.startsWith(${JSON.stringify(text)})); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    if (p) await page.mouse(p[0], p[1], true);
  };

  // Each layer for a message: the thread it needs, how the reader opens
  // it on the selected message (id), the items in it, the key that steps
  // through them and how the page marks the keyboard's one ('at': the
  // row slk.rows marks; 'focus': the cursor, Tab in the layer's trap;
  // 'scroll': a list the keys scroll, with nothing to choose), and the
  // name of the layer it is (Who reacted is a view of More).
  const LAYERS = [
    { name: 'more', variant: 'own', open: () => page.key('M'), items: '.more-row', step: 'ArrowDown', kb: 'at' },
    { name: 'who reacted', layer: 'more', variant: 'own', open: () => page.key('L'), items: '.more-reacted', step: 'ArrowDown', kb: 'scroll' },
    { name: 'react', variant: 'own', open: () => page.key('r'), items: '.found button', step: 'ArrowRight', kb: 'at' },
    { name: 'marks-wait', variant: 'own', open: () => page.key('m') },
    { name: 'delete', variant: 'own', open: () => page.key('D'), items: 'button', step: 'Tab', kb: 'focus' },
    { name: 'forward', variant: 'own', open: () => page.key('F'), items: '.jump-row', step: 'ArrowDown', kb: 'at' },
    {
      name: 'forward-ask', variant: 'own', items: 'button', step: 'Tab', kb: 'focus',
      open: async () => {
        await page.key('F');
        await until(() => js("document.querySelectorAll('.forward-shade .jump-row').length > 0"));
        await page.key('Enter');
      },
    },
    { name: 'profile', variant: 'own', open: () => page.key('K'), items: 'button, a[href]', step: 'Tab', kb: 'focus' },
    { name: 'shortcuts', variant: 'own', open: () => page.key('.'), items: '.sc-row', step: 'ArrowDown', kb: 'at' },
    {
      name: 'hide', variant: 'other', items: 'button', step: 'Tab', kb: 'focus',
      open: async () => {
        await page.click('#head .cmd-more');
        await until(() => js("[...document.querySelectorAll('.cmd-menu .cmd-item')].some((b) => b.textContent.startsWith('Hide'))"));
        await menuItem('.cmd-menu .cmd-item', 'Hide');
      },
    },
    { name: 'remove-preview', variant: 'preview', open: () => page.key('x'), items: 'button', step: 'Tab', kb: 'focus' },
    // His click put the cursor on the mention it asks about (page.js, a
    // press on a control takes the cursor at its click), and the question
    // gives it back there.
    { name: 'join', variant: 'mention', open: (id) => clickIn(id, 'button.mention'), items: 'button', step: 'Tab', kb: 'focus', back: 'button.mention' },
    // The reader's click put the cursor on the button it asks about, and
    // the question gives it back there.
    { name: 'confirm', variant: 'card', open: (id) => clickIn(id, 'button.press[data-confirm-title]'), items: 'button', step: 'Tab', kb: 'focus', back: 'button.btn.press.main' },
    { name: 'load-images', variant: 'held', open: () => page.key('I'), items: 'button', step: 'Tab', kb: 'focus' },
  ];
  // Questions the page asks about a view's row, not a message: they name
  // no message (views.js, views-apphome.js ask with none).
  const notForAMessage = ['view-question', 'apphome-confirm'];
  const forAMessage = await js("slk.layers.filter((l) => typeof l.target === 'function').map((l) => l.name)");
  const walked = new Set([...LAYERS.map((L) => L.layer || L.name), ...notForAMessage]);
  check('every layer the page registers for a message is walked here', forAMessage.length > 10 && forAMessage.every((n) => walked.has(n)), forAMessage.filter((n) => !walked.has(n)));

  const closeAll = async () => {
    for (let i = 0; i < 4 && (await openLayers()).length; i++) {
      await page.key('Escape');
      await frames();
    }
  };
  const useVariant = async (v) => {
    if (state.variant === v) return;
    state.variant = v;
    s.push('thread', 'box', 'commands');
    await until(() => js(`document.querySelector('#thread .msgs')?.dataset.thread === 'C1/${tsOf(v, 0)}'`));
    await frames();
    // slk showing another thread under the keys holds them: he goes on.
    await page.endHold();
  };
  // pick is the message at pos (newest, oldest on screen, middle) with the
  // thread at its newest, as it opens.
  const pick = (pos) => js(`(() => {
    const st = document.getElementById('stream');
    st.scrollTop = st.scrollHeight;
    const v = st.getBoundingClientRect();
    const ms = [...document.querySelectorAll('#thread article.msg')];
    const y = (v.top + v.bottom) / 2;
    const m = ${JSON.stringify(pos)} === 'newest' ? ms.at(-1)
      : ${JSON.stringify(pos)} === 'oldest' ? ms.find((e) => e.getBoundingClientRect().bottom > v.top + 12)
      : ms.reduce((a, e) => { const r = e.getBoundingClientRect(), q = a.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - y) < Math.abs((q.top + q.bottom) / 2 - y) ? e : a; });
    return m.id;
  })()`);

  for (const [w, h] of sizes) {
    await page.size(w, h);
    for (const L of LAYERS) {
      const name = L.layer || L.name;
      await closeAll();
      await useVariant(L.variant);
      for (const pos of ['newest', 'oldest', 'middle']) {
        const at = `${L.name} on the ${pos} message at ${w}x${h}`;
        await closeAll();
        const id = await pick(pos);
        await frames();
        const clicked = await clickMessage(id);
        await frames();
        const selected = await js(`document.querySelector('#thread .msg.sel')?.id === ${JSON.stringify(id)}`);
        const was = L.back || (await where());
        await L.open(id);
        await until(() => isOpen(name));
        if (L.items) await until(() => js(`(() => { const el = slk.layers.find((l) => l.name === ${JSON.stringify(name)})?.el?.(); return !!el && el.querySelectorAll(${JSON.stringify(L.items)}).length > 0; })()`), 800);
        await sleep(150);
        await frames();
        const got = await js(`(() => {
          const l = slk.layers.find((x) => x.name === ${JSON.stringify(name)});
          const msg = l.open() ? l.target() : null;
          const m = msg && slk.find(msg)?.el;
          const el = l.el?.();
          return { open: l.open(), top: slk.top()?.name || '', msg: msg?.id || '', onScreen: !!m && slk.ask.onScreen(m), shown: el ? +__shownShare(el).toFixed(3) : null, placedFor: slk.placeLayer?.placedFor ? slk.placeLayer.placedFor(l) || '' : 'there is no slk.placeLayer' };
        })()`);
        check(`${at}: it opens and stays open, its message on screen, whole itself, placed by slk.placeLayer`,
          clicked && selected && got.open && got.top === name && got.msg === id && got.onScreen && (got.shown === null || got.shown >= 0.98) && got.placedFor === got.msg, { clicked, selected, ...got });
        // A placed layer as each look draws it: More, Who reacted, the
        // emoji picker, the mark wait and a question, on the newest message.
        if (pos === 'newest' && ['more', 'who reacted', 'react', 'marks-wait', 'delete'].includes(L.name)) await page.shot(`placed-${L.name.replace(' ', '-')}-${w}x${h}.png`);

        if (L.items && got.open) {
          const step = () => js(`(() => {
            const el = slk.layers.find((l) => l.name === ${JSON.stringify(name)}).el();
            const kb = ${JSON.stringify(L.kb)};
            // What the reader can reach: drawn, and with Tab, what Tab stops on.
            const items = [...el.querySelectorAll(${JSON.stringify(L.items)})].filter((e) => e.getClientRects().length && (kb !== 'focus' || (!e.disabled && e.tabIndex >= 0)));
            const at = kb === 'focus' ? items.indexOf(document.activeElement) : kb === 'at' ? items.findIndex((e) => e.classList.contains('at')) : -1;
            return { n: items.length, at, atShown: at >= 0 ? __shownShare(items[at]) : null, whole: items.map((e) => __shownShare(e) >= 0.98) };
          })()`);
          let st = await step();
          const reached = new Set();
          const hidden = [];
          const note = (x) => {
            if (L.kb === 'scroll') x.whole.forEach((ok, i) => ok && reached.add(i));
            else if (x.at >= 0) {
              reached.add(x.at);
              if (x.atShown < 0.98) hidden.push({ item: x.at, shown: +x.atShown.toFixed(2) });
            }
          };
          note(st);
          for (let i = 0; i <= st.n + 1 && reached.size < st.n; i++) {
            await page.key(L.step);
            await frames();
            st = await step();
            note(st);
          }
          check(`${at}: the keys reach each of its ${st.n} items, and the keyboard's item shows`, st.n > 0 && reached.size === st.n && !hidden.length, { n: st.n, reached: [...reached].sort((a, b) => a - b), hidden });
        }

        for (let i = 0; i < 3 && (await openLayers()).length; i++) {
          await page.key('Escape');
          await frames();
        }
        const after = { open: await openLayers(), cursor: await where() };
        check(`${at}: Esc closes it, the cursor back where it was`, got.open && !after.open.length && after.cursor === was, { was, ...after });
      }
    }
  }
  check('no script errors', page.scriptErrors().length === 0, page.consoleLines);
  done();
}
