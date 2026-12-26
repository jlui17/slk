import { assetNames, check, done } from '../lib.mjs';
import { at, cut, find, fresh, holds, inside, lineOf, named, pageRaw, raw, rule, scripts } from './helpers.mjs';
import { noted, views } from './10-only-his-act.mjs';
import { shown } from './40-names-he-reads.mjs';
import { keeps } from './60-scroll-writers.mjs';

// S7: a commit takes out of the page only what it changes (Chrome sends
// no click for a press whose element left it): every stream and row list
// goes through one keyed update, slk.keyed, and only the whole container
// of another thread or team is replaced in a swap.
{
  const at = lineOf(pageRaw, /^slk\.swap = function swap\(container, stream, html, ids\) \{$/);
  const end = pageRaw.findIndex((l, i) => i > at && l === '};');
  const body = at < 0 ? [] : pageRaw.slice(at + 1, end);
  const k = lineOf(pageRaw, /^slk\.keyed = function keyed\(box, next, key = \(el\) => el\.id, deep = \(\) => false, merged = false\) \{$/);
  const kEnd = pageRaw.findIndex((l, i) => i > k && l === '};');
  const keyed = k < 0 ? [] : pageRaw.slice(k + 1, kEnd).map((l) => l.trim());
  const src = (f) => (scripts.get(f) || []).map((l) => l.trim());
  rule('a commit takes out of the page only what it changes: slk.keyed keeps what is unchanged, replaces what changed, removes what went and moves only on a change of order; slk.swap, the views, the Inbox and the channel list apply their commits through it, and a view row keeps its buttons while its keys stay', [
    ...(at < 0 ? ['page.js: no slk.swap'] : []),
    ...(k < 0 ? ['page.js: no slk.keyed'] : []),
    ...(keyed.includes('if (old && drawn.get(old)?.isEqualNode(el)) return old;') ? [] : ['page.js: slk.keyed does not keep an unchanged element']),
    ...(keyed.includes('const stays = new Set([...want, ...[...box.children].filter(pages)]);') && keyed.includes('for (const el of [...box.childNodes]) if (!stays.has(el)) el.remove();') ? [] : ['page.js: slk.keyed does not remove only what goes']),
    ...(keyed.includes('if (el === at) at = at.nextSibling;') && keyed.includes('else box.insertBefore(el, at);') ? [] : ['page.js: slk.keyed moves what is in order']),
    ...body.filter((l) => /replaceChildren|innerHTML|outerHTML|\.replaceWith\(|\.remove\(\)|insertBefore/.test(l) && l.trim() !== 'container.replaceChildren(html);').map((l) => `page.js: slk.swap ${l.trim()}`),
    ...(body.some((l) => l.trim() === 'slk.keyed(shown, [...next.children]);') ? [] : ['page.js: slk.swap does not apply the stream through slk.keyed']),
    ...(src('views.js').includes('slk.keyed(vin, [root], (el) => el.dataset.key, holdsRows);') && src('views.js').includes('slk.keyed(vhead, heads);') ? [] : ['views.js: draw does not apply the view through slk.keyed']),
    ...(src('inbox.js').includes("slk.keyed(list, [copy], (el) => el.dataset.key, (el) => !el.dataset.key && !!el.querySelector('[data-key]'));") ? [] : ['inbox.js: draw does not apply the Inbox through slk.keyed']),
    ...(src('list.js').some((l) => l.startsWith('slk.keyed(listSlot, [ls, ...own],')) ? [] : ['list.js: the list part does not apply the list through slk.keyed']),
    ...(src('views.js').includes("if (had && had.dataset.keys === acts.map((k) => k.key).join(' ')) continue;") ? [] : ["views.js: mark draws every row's buttons again"]),
    ...(src('shortcuts.js').some((l) => l.startsWith("if (d && d.dataset.team === slk.target(at.msg).team) slk.keyed(list, [...d.cloneNode(true).children],")) ? [] : ['shortcuts.js: the shortcuts are not applied through slk.keyed']),
    ...(src('presence.js').some((l) => l.startsWith("slk.keyed(body, [...data.querySelector('.me-rows').cloneNode(true).children], key,")) ? [] : ['presence.js: the presence rows are not applied through slk.keyed']),
  ]);
}
// S7b: no other place takes out what holds messages or rows but the named
// ones, each for its reason. Holders are the stream containers, the
// views', the Inbox's, the list's and the layers' rows; a take-out is a
// replaceChildren, replaceWith, innerHTML or outerHTML on one, or a loop
// that removes from one.
{
  const holder = /\b(container|shown|chanHead|head|channel|thread|vin|vhead|list|listSlot|was|hitsEl|rowsEl|lists|menuRows|cands|rows|chips|strip|body)\.(replaceChildren|replaceWith|innerHTML|outerHTML)\b|for \(const [a-zA-Z]+ of .*\b(vin|list|listSlot|container|shown|channel|thread|rowsEl|hitsEl)\b.*\.remove\(\)/;
  const FIRST = 'a first paint or an empty part: nothing in it to keep';
  const LAYER = "a layer's own body, drawn by the page when it opens or its own list changes, not by a commit of slk's";
  const named = [
    ['agents.js', 'strip.replaceChildren();', "the agents strip emptied: herdr's agents, not slk's"],
    ['agents.js', 'strip.replaceChildren(box);', "the agents strip: herdr's agents, not slk's"],
    ['allkeys.js', /^list\.replaceChildren\(\.\.\.\[\.\.\.rows\(\)\]\.map\(/, LAYER],
    ['threadstate.js', 'if (was) was.replaceWith(controls);', "the pinned thread's controls in the thread's header, drawn again only when slk changed them: they hold no messages or rows"],
    ['settings.js', 'body.replaceChildren(...out);', LAYER],
    ['foldall.js', 'if (!same) list.replaceChildren(...next);', LAYER],
    ['foldlist.js', 'if (!same) list.replaceChildren(...next);', LAYER],
    ['page.js', 'container.replaceChildren(html);', 'a swap to another thread or conversation, or the first paint: none of the old messages stays'],
    ['cmdline.js', 'cands.replaceChildren();', LAYER],
    ['cmdline.js', /^cands\.replaceChildren\(\.\.\.\(c && c\.names\.length > 1 \? c\.names\.map\(/, LAYER],
    ['complete.js', 'rows.replaceChildren();', LAYER],
    ['draftpreview.js', 'b.body.replaceChildren();', LAYER],
    ['draftpreview.js', 'if (b) b.body.replaceChildren(...root.childNodes);', LAYER],
    ['files.js', 'b.chips.replaceChildren(...kids);', "the box's attachment chips: the box's own, not a commit's"],
    ['forward.js', 'rowsEl.replaceChildren();', LAYER],
    ['jump.js', 'rowsEl.replaceChildren();', LAYER],
    ['palette.js', 'rowsEl.replaceChildren();', LAYER],
    ['marks.js', 'rowsEl.replaceChildren(...rows);', LAYER],
    ['people.js', 'rowsEl.replaceChildren();', LAYER],
    ['inbox.js', 'list.replaceChildren();', FIRST],
    ['inbox.js', "head.innerHTML = '<span class=\"chan\">Inbox</span>';", FIRST],
    ['inbox.js', 'head.replaceChildren(...[...(h?.childNodes || [])].map((n) => n.cloneNode(true)));', "the Inbox's header: it holds no rows"],
    ['list.js', 'listSlot.replaceChildren();', FIRST],
    ['pins.js', /^head\.innerHTML = '<span class="chan">Pins and bookmarks<\/span>/, FIRST],
    ['pins.js', /^body\.innerHTML = '<p class="note pins-note"/, FIRST],
    ['pins.js', /^lists\.replaceChildren\(Object\.assign\(document\.createElement\('p'\), \{ className: 'pempty'/, FIRST],
    ['pins.js', 'if (!was || !was.isEqualNode(data)) lists.replaceChildren(data.cloneNode(true));', 'KNOWN: the pins and bookmarks drawn whole when slk reads them again (each open, r): a row carries its index (data-i), so a pin added above changes every row below; named in docs/fork.md'],
    ['search.js', /^head\.innerHTML = '<label class="searchbar">/, FIRST],
    ['search.js', /^body\.innerHTML = '<p class="note search-note"/, FIRST],
    ['search.js', 'hitsEl.replaceChildren();', FIRST],
    ['search.js', 'hitsEl.replaceChildren(t.content);', "search's hits, drawn when the answer to his search comes: one answer per search"],
    ['search.js', "for (const old of hitsEl.querySelectorAll('.hit > .note')) old.remove();", "search's own notes under a hit, the page's"],
    ['shortcuts.js', /^else list\.replaceChildren\(Object\.assign\(document\.createElement\('p'\), \{ className: 'sc-none'/, FIRST],
    ['shortcuts.js', 'list.replaceChildren();', FIRST],
    ['presence.js', "head.replaceChildren(...data.querySelector('.me-now').cloneNode(true).childNodes);", "the presence menu's header: it holds no rows"],
    ['presence.js', /^body\.innerHTML = '<p class="me-title">Set a status<\/p>'/, LAYER],
    ['presence.js', /^body\.innerHTML = '<p class="me-title">Snooze for how many minutes\?<\/p>'/, LAYER],
    ['views.js', 'if (vhead.firstElementChild !== cover.head) vhead.replaceChildren(cover.head);', "a cover of the page's own put in when it opens (search, the Inbox, pins)"],
    ['views.js', 'if (vin.firstElementChild !== cover.body) vin.replaceChildren(cover.body);', "a cover of the page's own put in when it opens (search, the Inbox, pins)"],
    ['views.js', 'vhead.replaceChildren();', 'no view shows: the column goes back to the conversation'],
    ['views.js', 'vin.replaceChildren();', 'no view shows: the column goes back to the conversation'],
    ['views.js', "if (!cover) for (const el of vin.querySelectorAll('.vacts')) el.remove();", "no view shows and no cover: the rows' buttons go with it (a cover's rows keep their own: the Inbox's Mark done)"],
  ];
  const hits = find(holder).filter((h) => {
    const [, f, l] = h.match(/^([^:]+):\d+: (.*)$/);
    return !named.some(([nf, line]) => nf === f && (typeof line === 'string' ? line === l : line.test(l)));
  });
  const unused = named.filter(([nf, line]) => !(scripts.get(nf) || []).some((l) => (typeof line === 'string' ? line === l.trim() : line.test(l.trim()))));
  rule(`nothing else takes out what holds messages or rows: every replaceChildren, replaceWith, innerHTML and removing loop on such a holder is slk.keyed or on the named list (${named.length} named, ${named.filter(([, , why]) => why.startsWith('KNOWN')).length} of them known faults)`, [...hits, ...unused.map(([f, l]) => `named but not found: ${f}: ${l}`)]);
  check('(listed for reading) the named take-outs and why', true, named.map(([f, l, why]) => `${f}: ${typeof l === 'string' ? l : l.source} — ${why}`));
}
// S8: the page putting the cursor back in the top layer (cursorToTop)
// keeps where the layer gives it back on close (focusFrom): the move is
// the page's, not the cursor coming in from what the press focused.
{
  const at = lineOf(pageRaw, /^function cursorToTop\(\) \{$/);
  const end = pageRaw.findIndex((l, i) => i > at && l === '}');
  const body = at < 0 ? [] : pageRaw.slice(at + 1, end).map((l) => l.trim());
  const had = body.indexOf('const had = focusFrom.has(t);');
  const from = body.indexOf('const from = focusFrom.get(t);');
  const move = body.findIndex((l) => l.startsWith('if (slk.cursor(placeIn(t)'));
  const back = body.indexOf('if (had) focusFrom.set(t, from);');
  rule('cursorToTop keeps the layer\'s give-back place (focusFrom) across its own move of the cursor', at < 0 ? ['page.js: no cursorToTop'] : had >= 0 && from >= 0 && move > Math.max(had, from) && back > move ? [] : [`cursorToTop: had ${had}, from ${from}, the move ${move}, put back ${back}`]);
}
// S10: a cut press's release lands nothing, a touch's mousedown with it
// (it comes after the pointerup, with no pointerdown of its own).
rule("a cut press's touch mousedown lands nothing, as its release and click (the gate, cutPress)", lineOf(pageRaw, /^\s+if \(cutPress && \(release \|\| e\.type === 'mousedown'\)\) \{$/) < 0 ? ['page.js: cutPress does not take the mousedown'] : []);
// S11: an open question stays in the page through slk's redraw while its
// host does (ask.js: the marks take it off nowhere, and apply puts it
// back only where its host was drawn anew), and a press element taken out
// anyway is known (its aim's detached).
{
  const askRaw = raw('ask.js');
  const marksAt = lineOf(askRaw, /^\s+slk\.marks\.push\(\{$/);
  const marksEnd = marksAt < 0 ? -1 : askRaw.findIndex((l, i) => i > marksAt && /^\s{2}\}\);$/.test(l));
  const marksBody = marksAt < 0 ? [] : askRaw.slice(marksAt, marksEnd + 1);
  rule('an open question stays in the page through the marks while its host does (ask.js clear and apply), and a press element taken out while the button is down is noted on its aim (page.js, detached)', [
    ...(marksAt < 0 || marksEnd < 0 ? ['ask.js: no marks of the question'] : []),
    ...(marksBody.some((l) => /\.remove\(\)|scrollTop|keepScroll/.test(l)) ? ['ask.js: the marks take the question off or write a scroll'] : []),
    ...(marksBody.some((l) => /^\s+if \(!q \|\| \(q\.el\.isConnected && q\.host\?\.isConnected && q\.host\.contains\(q\.el\)\)\) return;$/.test(l)) ? [] : ['ask.js: apply puts back a question that stayed in its host']),
    ...(lineOf(pageRaw, /^\s+const gone = \(el\) => records\.some\(\(r\) => \[\.\.\.r\.removedNodes\]\.some\(\(n\) => n === el \|\| n\.contains\?\.\(el\)\)\);$/) < 0 || lineOf(pageRaw, /^\s+if \(on && !pressAim\.detached && gone\(on\)\) pressAim\.detached = true;$/) < 0 ? ['page.js: no observer of the pressed element taken out'] : []),
  ]);
}
// S12: around slk's redraw the marks (slk.marks, cleared and applied
// about every commit) take nothing of his off a stream: a question, a
// passing note, a fold row, the words on a message being edited, saved
// or deleted stay where they are and are brought up to date in apply.
// Every removal left in a mark's clear() is named here with its reason;
// a new one fails until it is named, and a named one gone fails as stale.
{
  const clears = [];
  for (const f of assetNames().filter((x) => x.endsWith('.js')).sort()) {
    const ls = fresh(f);
    ls.forEach((l, i) => {
      const m = l.match(/^(\s*)clear\(\) \{$/);
      if (!m) return;
      for (let j = i + 1; j < ls.length && !new RegExp(`^${m[1]}\\},?$`).test(ls[j]); j++) {
        if (/\.remove\(\)|replaceChildren\(|innerHTML\s*=/.test(ls[j])) clears.push([f, ls[j].trim()]);
      }
    });
  }
  const clearNamed = [
    ['agents.js', "for (const el of document.querySelectorAll('.agent-pill')) el.remove();", "herdr's agents on a thread's replies line: inline in a line that stays, no control of their own (a press there is on the replies line), and not slk's"],
    ['press.js', "b.querySelector(':scope > .busy')?.remove();", 'the Sending word inside a Block Kit button waiting for slk: the button, what a press is on, stays'],
    ['pending.js', "for (const a of ownOf(el, '.taken-arc')) a.remove();", 'the arc inside what he pressed while slk has not answered: what he pressed stays, and the arc is under no pointer where it is no icon of a control'],
    ['delete.js', 'gone?.remove();', 'the gone state of a deleted thread: its stream is empty, with no message or layer of his in it'],
    ['threadstate.js', "for (const el of document.querySelectorAll('.ts-title, .ts-new')) el.remove();", "the pinned thread's title in the thread's header, not a stream and no control; and its New line, a divider of slk's with no control, drawn again in apply"],
    ['threadstate.js', 'sentenceRow.replaceChildren();', "the pinned thread's sentence under the thread's header, not a stream"],
    ['threadstate.js', 'lineRow.replaceChildren();', 'the line above the reply box, not a stream'],
    ['threadstate.js', 'noneRow.replaceChildren();', 'the "No thread is open" text, in a thread stream with no message in it'],
  ];
  const cl = named(clears, clearNamed);
  rule(`the marks take nothing of his off a stream around slk's redraw: every removal in a mark's clear() is named (${clearNamed.length}: ${clearNamed.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, [...cl.unnamed.map((x) => `unnamed: ${x}`), ...cl.stale.map((x) => `named but not found: ${x}`)]);
}
// S13: slk.keyed leaves where it is what the page put in a list it merges
// in place (one with no copy as slk drew it). Every element the page puts
// there is named: put beside an element of the channel list, a view, the
// Inbox or the presence menu (after, before, insertBefore), or into one of
// their merged parts (append, prepend). A new one fails until it is named,
// and a named one gone fails as stale.
{
  const LISTISH = /#list|\.ls\b|\.lsec|\.lviews|\.lrow|\.lhead|\.ws\b|\.vin\b|\.vrow|\.vlist|\.me-group|\.me-row|\[data-key/;
  const MERGED = /(\.ls|\.lsec|\.lviews|\.me-group)['"`]?\)?$/;
  const sites = [];
  for (const f of assetNames().filter((x) => x.endsWith('.js')).sort()) {
    const ls = fresh(f);
    const from = new Map(); // a name -> the selector it was found by
    for (const l of ls) {
      const m = l.match(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*.*querySelector(?:All)?\((['"`])(.*?)\2/) || l.match(/for \(const ([A-Za-z_$][\w$]*) of .*querySelectorAll\((['"`])(.*?)\2/);
      if (m) from.set(m[1], m[3]);
    }
    for (const l of ls) {
      for (const m of l.matchAll(/\b([A-Za-z_$][\w$]*)\.(after|before|insertBefore|append|prepend)\(/g)) {
        const sel = from.get(m[1]);
        if (!sel || !LISTISH.test(sel)) continue;
        if ((m[2] === 'append' || m[2] === 'prepend') && !MERGED.test(sel)) continue;
        sites.push([f, l.trim()]);
      }
    }
  }
  const ownNamed = [
    ['jump.js', 'if (ws && ws.nextElementSibling !== jumpTo) ws.after(jumpTo);', "the Jump to button, after the workspace's name at the list's top"],
    ['list.js', 'if (row) row.after(listNote);', "the list's note, under the row it is about while it says something"],
    ['picker.js', 'if (ls && ls.firstElementChild !== head) ls.prepend(head);', "the t3 look's \"Slack\" heading at the list's top (picker.css shows it in the Slack and pick views only), with its filter button after it"],
  ];
  const own = named(sites, ownNamed);
  const keyedRaw = raw('page.js');
  rule(`what the page puts in a list slk.keyed merges in place stays there and is named (${ownNamed.length}: ${ownNamed.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, [
    ...own.unnamed.map((x) => `unnamed: ${x}`),
    ...own.stale.map((x) => `named but not found: ${x}`),
    ...(lineOf(keyedRaw, /^\s+const pages = \(el\) => merged && el\.nodeType === 1 && !drawn\.has\(el\);$/) < 0 ? ["page.js: slk.keyed does not leave the page's own elements in a merged list"] : []),
  ]);
}
// S4: a key during a press that began over a layer is dropped until the
// press's click or its own end, also after its pointerup.
rule('a key during a press that began with a layer open is dropped until its click or its end, also after the pointerup (page.js, the gate: overLayer, released, pressDown)', lineOf(pageRaw, /^\s+if \(e\.type === 'keydown' && act\?\.kind === 'press' && act\.overLayer && \(!act\.released \|\| pressDown\) && !act\.closed\) \{$/) < 0 ? ['page.js: no such drop'] : []);
