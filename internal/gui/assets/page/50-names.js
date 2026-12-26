// ---------- What the page calls things ----------

// The page names each part and what the keys act on by what the reader
// reads on the page: a conversation by its name, a thread by its
// conversation, its first message's author and time, and its first
// words; a layer by its kind and what it is about. namesOf takes them
// for a place when it is taken (a place he chose keeps the names it had);
// none is part of the place's identity.
//
// layerKinds names each kind of layer with a noun: the table is total
// (tools/pagetest/static.mjs), and a layer with no entry is named as
// such.
const layerKinds = {
  'all-keys': 'list of all keys', 'command-line': 'command line', commands: 'commands menu', form: 'form', forward: 'forward picker',
  jump: 'jump box', 'list-filter': 'list filter', 'marks-list': 'list of marks', 'marks-wait': 'prompt for a mark letter', more: 'More menu',
  'pinned-snooze': 'snooze menu', 'pinned-row': 'thread menu', 'pinned-sessions': 'sessions list', 'pinned-groups': 'thread group menu', 'pinned-group': 'group menu',
  'new-message': 'New message picker', presence: 'presence menu', profile: 'profile card', react: 'emoji picker', shortcuts: 'shortcuts menu',
  viewer: 'image viewer', workspaces: 'workspaces menu', 'pinned-field': 'group name field', 'session-option': 'Claude Code option menu',
  'pinned-rename': 'title field', palette: 'list of actions', settings: 'Settings panel', 'fold-rule': 'rule dialog',
  'fold-list': 'list of the rules here', 'fold-all': 'dialog of all rules',
};
slk.layerKinds = layerKinds;
const kindOfLayer = (name) => (slk.ask?.kinds?.has(name) ? 'question' : layerKinds[name] || `layer with no name (${name})`);
// plain is untrusted text as a line: no newlines, no direction controls.
const plain = (s) => (s || '').replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
// wordsIn is el's text with a space where its lines break: at a <br> and
// around a block (a paragraph, a list item, a quote, a line of a code
// block), which textContent runs together ("the noteline two"). Inline
// markup parts no word.
const lineEnds = 'br, p, div, li, blockquote, pre, h3, span.l';
function wordsIn(el) {
  let out = '';
  for (const n of el?.childNodes || []) {
    if (n.nodeType === Node.TEXT_NODE) out += n.data;
    else if (n.nodeType === Node.ELEMENT_NODE) out += n.matches(lineEnds) ? ` ${wordsIn(n)} ` : wordsIn(n);
  }
  return out;
}
// cutWords cuts s to n characters at most, at a word's end (inside a
// word only when its first word is longer than that), with an ellipsis.
const cutWords = (s, n = 40) => {
  if (s.length <= n) return s;
  const end = s.slice(0, n).search(/\s\S*$/);
  return `${s.slice(0, end > 0 ? end : n - 1).trimEnd()}…`;
};
// hmOf is the time as the message el shows it, without its AM or PM
// (a run's later messages leave that out).
function hmOf(el) {
  const t = el.querySelector('time.time');
  return t ? [...t.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim() : '';
}
// messageNames names the message el: its author, its time and day, and
// its first words (or what stands in for none), with what the ladder
// needs: its Slack time stamp, all its words and its date.
function messageNames(el) {
  let first = el;
  while (first && !(first.matches('article.msg') && !first.classList.contains('cont'))) first = first.previousElementSibling;
  const who = plain(first?.querySelector('.who .name')?.textContent) || 'someone';
  // The day from the time's title ("Tuesday, November 14th at 10:12 AM",
  // "Today").
  const t = el.querySelector('time.time');
  const hm = hmOf(el);
  const ampm = t?.querySelector('.ampm')?.textContent || first?.querySelector('time.time .ampm')?.textContent || '';
  const when = t?.title || '';
  const at = when.lastIndexOf(' at ');
  const day = at >= 0 ? when.slice(0, at) : when;
  const body = el.querySelector(':scope > .main > .body');
  const words = plain([...(body?.children || [])].filter((c) => !c.matches('.reacts, .file, .files, .att, .edited, .unfurl')).map(wordsIn).join(' '));
  const stand = plain(body?.querySelector('.fname')?.textContent) || plain(body?.querySelector('.att')?.textContent);
  const ts = el.id.replace(/^[a-z]+-/, '');
  const date = /^\d+(\.\d+)?$/.test(ts) ? new Date(Number(ts) * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
  return { key: msgKey(el), pre: '', who, hm, ampm, day, date, ts, words: words || stand, quote: words ? cutWords(words) : stand ? cutWords(stand) : '', none: !words && !stand };
}
// msgKey tells the message el from every other: its column's
// conversation or thread and its id.
const msgKey = (el) => `${shownIn(el.closest('.stream-in')?.id)} ${el.id}`;

// ---------- One name for each target ----------
//
// A message, and a thread by its first message, is named by its author,
// its time and its first words. When another the page knows reads the
// same, the ladder tells them apart. It adds a step only when that step
// tells this one from one that still reads alike: the day as the page
// names it, the date, the time with its seconds, more of its words (to
// the first that differs, about 120 characters), then the seconds with
// the fraction of Slack's time stamp, which no two messages of one
// conversation share. No position ("the 2nd of 3"): a position changes
// as messages load. A name walks it against the rivals namesOf found:
// the other messages loaded in that conversation, and what he approved.
const ladderSteps = ['day', 'date', 'secs', 'words', 'frac'];
const secsOf = (ts) => String(Math.floor(Number(ts) || 0) % 60).padStart(2, '0');
function whenOf(n, on = {}) {
  const t = !n.hm ? '' : on.frac ? `${n.hm}:${secsOf(n.ts)}.${n.ts.split('.')[1] || '0'}` : on.secs ? `${n.hm}:${secsOf(n.ts)}` : n.hm;
  const clock = t ? `${t}${n.ampm ? ` ${n.ampm}` : ''}` : 'sending';
  return [on.day && n.day, on.date && n.date, clock].filter(Boolean).join(', ');
}
function quoteOf(n, on = {}) {
  if (!on.words) return n.quote;
  const w = n.words.split(' ');
  const s = cutWords(w.slice(0, on.words).join(' '), 120);
  return on.words < w.length && !s.endsWith('…') ? `${s}…` : s;
}
const labelOf = (n, on) => `${n.pre || ''}${n.who}, ${whenOf(n, on)}\n${quoteOf(n, on)}`;
// wordsApart is how many of n's words tell it from each of rivals: up
// to the first that differs from the one that differs last.
function wordsApart(n, rivals) {
  const mine = n.words.split(' ');
  let most = 0;
  for (const o of rivals) {
    const theirs = o.words.split(' ');
    let i = 0;
    while (i < mine.length && mine[i] === theirs[i]) i++;
    most = Math.max(most, i + 1);
  }
  return Math.min(most, mine.length);
}
// ladder is the steps n's name takes so that it reads unlike every
// message in others that is not n.
function ladder(n, others) {
  const on = {};
  let rivals = others.filter((o) => o?.who !== undefined && o.key !== n.key && labelOf(o, on) === labelOf(n, on));
  for (const step of ladderSteps) {
    if (!rivals.length) break;
    on[step] = step === 'words' ? wordsApart(n, rivals) : true;
    const left = rivals.filter((o) => labelOf(o, on) === labelOf(n, on));
    if (left.length === rivals.length) delete on[step];
    rivals = left;
  }
  return on;
}
const messageName = (n, on) => `${n.who}'s message, ${whenOf(n, on)}`;
// alikeIn is the messages loaded in the column root (a .stream-in) that
// read like n by author and minute, for the ladder; pre is what their
// names start with.
function alikeIn(root, n, pre = '', keyOf = msgKey) {
  const out = [];
  for (const el of root?.querySelectorAll('article.msg') || []) {
    if (hmOf(el) !== n.hm) continue;
    const m = messageNames(el);
    if (m.who === n.who && m.ts !== n.ts) out.push({ ...m, pre, key: keyOf(el, m) });
  }
  return out;
}
// ---------- The record of names ----------
//
// nameRecord is every conversation, thread, view and form the page has
// named in a refusal to send (boxNow), approved (approve), or met as a rival that reads the
// same (rivalsOf), each with the parts its name is built from, so that a
// look-alike named after the first one's messages left the page is still
// told from it. It also keeps every part's name line the page showed, with
// the one target it named (lines), and every pair of that line and the
// focus line under it, with the one target and focus they named (pairs).
// A name is a function of its target's parts and the record (nameOfPart):
// the record only grows, so a name gains a rung only when a rival enters.
// It lives in sessionStorage, so a reload keeps it, and in memory, so the
// rule holds where sessionStorage throws. One record per page at one
// address (docs/fork.md).
const namesKey = 'slk.names';
const nameRecord = (() => {
  let entries = new Map(); // key -> { kind, key, parts }, oldest use first
  let lines = new Map(); // a part's name line -> its target's key
  let pairs = new Map(); // name line + focus line -> target key + focus
  let cap = 500;
  try {
    const k = JSON.parse(sessionStorage.getItem(namesKey));
    if (k) {
      entries = new Map(k.entries);
      lines = new Map(k.lines);
      pairs = new Map(k.pairs);
    }
  } catch {
    // No storage: the record starts empty and lives in memory.
  }
  const save = () => {
    try {
      sessionStorage.setItem(namesKey, JSON.stringify({ entries: [...entries], lines: [...lines], pairs: [...pairs] }));
    } catch {
      // In memory only.
    }
  };
  // Threads and forms past the cap leave, the least recently used first,
  // but never the baseline or a target he approved; a conversation and a
  // view stay until the page closes (the channel list bounds them). A
  // line leaves only with its target.
  const capped = (e) => e.kind === 'thread' || e.kind === 'form';
  const evict = () => {
    let n = [...entries.values()].filter(capped).length;
    if (n <= cap) return;
    const keep = keptNameKeys();
    for (const e of [...entries.values()]) {
      if (n <= cap) break;
      if (!capped(e) || keep.has(e.key)) continue;
      entries.delete(e.key);
      for (const [t, k] of lines) if (k === e.key) lines.delete(t);
      for (const [t, k] of pairs) if (k.split('\n')[0] === e.key) pairs.delete(t);
      n--;
    }
  };
  return {
    // put enters or refreshes (delete, then set) a target with its parts.
    put(kind, key, parts) {
      const was = entries.get(key);
      entries.delete(key);
      entries.set(key, { kind, key, parts });
      evict();
      if (!was || JSON.stringify(was.parts) !== JSON.stringify(parts)) save();
    },
    of: (kind) => [...entries.values()].filter((e) => e.kind === kind),
    has: (key) => entries.has(key),
    lineOwner: (line) => lines.get(line),
    pairOwner: (pair) => pairs.get(pair),
    // shown records a line and its pair as the page shows them.
    shown(line, key, pair, focusKey) {
      if (lines.get(line) === key && pairs.get(pair) === focusKey) return;
      lines.set(line, key);
      pairs.set(pair, focusKey);
      save();
    },
    // For the tests: a new sitting, and a low cap.
    forget() {
      entries = new Map();
      lines = new Map();
      pairs = new Map();
      save();
    },
    setCap(n) {
      cap = n;
      evict();
      save();
    },
    size: () => ({ entries: entries.size, lines: lines.size, pairs: pairs.size }),
  };
})();
// For the tests: forget starts a new sitting, with what he approved that
// the page shows now.
slk.names = {
  forget() {
    nameRecord.forget();
    const shows = partsNow();
    for (const [p, t] of Object.entries(choice.approved())) if (p !== 'keysIn' && shows[p] === t) remember(t, named.get(t));
  },
  setCap: nameRecord.setCap,
  size: nameRecord.size,
  has: nameRecord.has,
};
// keptNameKeys is what the record never lets go of: the targets he
// approved and his choice's.
function keptNameKeys() {
  const keys = new Set();
  const add = (p, t) => t && keys.add(p === 'layer form' ? formKeyOf(t) : stemOf(t));
  const ok = choice.approved();
  for (const [p, t] of Object.entries(ok)) add(p === 'keysIn' ? t?.part : p, p === 'keysIn' ? t?.target : t);
  for (const [p, t] of Object.entries(choice.chosen()?.place.parts || {})) add(p, t);
  return keys;
}
// nameKeyOf is the record's key for a part's target, e its names: a form
// by its view, whatever step the app draws; a search by its scope and
// query in its workspace; anything else by its target.
const nameKeyOf = (target, e) => (e?.kind === 'form' ? formKeyOf(target) : `${stemOf(target || '')}${target?.startsWith('cover ') && e?.team ? ` ${e.team}` : ''}`);
// formKeyOf is a form layer's target by its view alone ('|T1 V1'), not
// the message it is about.
const formKeyOf = (target) => stemOf(target || '').replace(/^[^|]*/, '');
// recordable is the kind of record entry a part's names make: a
// conversation, a thread, a view or a form; nothing for any other layer.
const recordable = (e) => (e?.kind === 'conversation' || e?.kind === 'view' || e?.kind === 'form' ? e.kind : e?.kind === 'thread' && e.msg ? 'thread' : '');
// partsOf is what the record keeps of e, a part's names (namesOf): what
// its name is built from, never a DOM node.
function partsOf(e) {
  switch (recordable(e)) {
    case 'conversation': return { bold: e.bold, id: e.id, team: e.team, ws: e.ws };
    case 'view': return { bold: e.bold, quote: e.quote || '', team: e.team, ws: e.ws };
    case 'form': return { bold: e.bold, from: e.from || '', opened: e.opened || '', view: e.view || '', team: e.team || '' };
    case 'thread': return { ...e.msg, team: e.team, ws: e.ws, conv: e.conv };
    default: return null;
  }
}
// remember enters the target of a part's names in the record.
function remember(target, e) {
  const kind = recordable(e);
  if (kind && target) nameRecord.put(kind, nameKeyOf(target, e), partsOf(e));
}

// The rungs of each kind, readable ones first and an id last: the last
// rung of every kind is unique (a conversation's id, a thread's
// conversation and time stamp, a view's workspace id, a form's view id).
const rungsOf = {
  thread: ['ws', 'day', 'date', 'secs', 'words', 'frac', 'id'],
  conversation: ['ws', 'id'],
  view: ['ws', 'id'],
  form: ['since', 'id'],
};
const wsIn = (p, on) => (on.ws && p.ws ? `${p.ws} › ` : '');
// lineOf is the name line of a record entry's parts p at rungs on: the
// bold name with what stands beside it, as drawn.
function lineOf(kind, p, on) {
  switch (kind) {
    case 'thread': {
      const bold = `${wsIn(p, on)}${p.pre || ''}${p.who}, ${whenOf(p, on)}${on.id ? ` (${p.conv || ''} ${p.ts})` : ''}`;
      return { bold, quote: p.none ? '' : quoteOf(p, on), none: !!p.none };
    }
    case 'conversation': return { bold: `${wsIn(p, on)}${p.bold}${on.id ? ` (${p.id})` : ''}`, quote: '' };
    case 'view': return { bold: `${wsIn(p, on)}${p.bold}${on.id ? ` (${p.team})` : ''}`, quote: p.quote || '' };
    case 'form': return { bold: p.bold, quote: '', from: p.from, since: on.since || on.id ? `opened ${p.opened}${on.id ? `, form ${p.view}` : ''}` : '' };
    default: return { bold: p.bold, quote: p.quote || '' };
  }
}
const textOfLine = (l) => [l.bold, l.of ? `for ${l.of}` : '', l.from ? `from ${l.from}` : '', l.since ? `(${l.since})` : '', l.none ? '(a message with no text)' : '', l.quote ? `“${l.quote}”` : ''].filter(Boolean).join(' ');
// ties says whether a and b, the parts of two entries of kind, read the
// same at rungs on. A thread's root from a row (Threads, Inbox) has no
// clock as the page shows it, only its time stamp: it ties at a time rung
// unless the time stamp tells them apart in every time zone.
function ties(kind, a, b, on) {
  if (kind !== 'thread' || (a.hm && b.hm)) return textOfLine(lineOf(kind, a, on)) === textOfLine(lineOf(kind, b, on));
  if ((on.ws && a.ws !== b.ws) || (a.pre || '') !== (b.pre || '') || a.who !== b.who || quoteOf(a, on) !== quoteOf(b, on)) return false;
  const ta = Number(a.ts);
  const tb = Number(b.ts);
  if (Math.floor(ta / 60) % 60 !== Math.floor(tb / 60) % 60) return false;
  if (on.date && Math.abs(ta - tb) >= 86400) return false;
  if ((on.secs || on.frac) && Math.floor(ta) % 60 !== Math.floor(tb) % 60) return false;
  if ((on.frac || on.id) && a.ts !== b.ts) return false;
  return true;
}
// climb is the rungs that tell me, the parts of an entry of kind, from
// every rival: a rung is taken only when it tells me from one that still
// reads the same.
function climb(kind, me, rivals) {
  const on = {};
  let left = rivals.filter((o) => ties(kind, me, o, on));
  for (const rung of rungsOf[kind]) {
    if (!left.length) break;
    on[rung] = rung === 'words' ? wordsApart(me, left) : true;
    const still = left.filter((o) => ties(kind, me, o, on));
    if (still.length === left.length) delete on[rung];
    left = still;
  }
  return on;
}
// nextRung is on with the next rung of kind it does not take yet (words:
// every word), or null after the last.
function nextRung(kind, me, on) {
  const rung = rungsOf[kind].find((r) => !on[r] || (r === 'words' && on.words < me.words.split(' ').length));
  return rung ? { ...on, [rung]: rung === 'words' ? me.words.split(' ').length : true } : null;
}
// rivalsOf is every entry that may read like me (kind, key): the record's
// of that kind, and what the page shows that reads the same when its rungs
// are plain: for a conversation, a row of the channel list; for a thread,
// a root loaded anywhere (the channel column, Threads, Inbox). One that
// ties goes into the record, so it stays a rival after it unloads.
function rivalsOf(kind, key, me) {
  if (kind === 'conversation') {
    for (const row of document.querySelectorAll('#list .ls[data-team] .lrow[data-id]')) {
      const team = row.closest('.ls').dataset.team;
      const k = `conv ${team} ${row.dataset.id}/`;
      // A channel's row shows its # as a shape; its header, in its title.
      const nm = plain(row.querySelector('.nm')?.textContent);
      const bold = row.querySelector('.g')?.textContent === '#' ? `#${nm}` : nm;
      if (k !== key && bold === me.bold) nameRecord.put('conversation', k, { bold, id: row.dataset.id, team, ws: workspaceName(team) });
    }
  }
  if (kind === 'thread') {
    for (const o of loadedRoots(me)) if (o.key !== key && ties(kind, me, o, {})) nameRecord.put('thread', o.key, o);
  }
  return nameRecord.of(kind).filter((e) => e.key !== key).map((e) => e.parts);
}
// loadedRoots is every thread's root the page shows (the channel column's
// messages, the Threads view's and the Inbox's rows) by author, as a
// record entry's parts with the thread's key.
function loadedRoots(me) {
  const out = [];
  const chan = shownIn('channel');
  const conv = chan.split(' ')[1] || '';
  const team = chan.split(' ')[0];
  const convName = plain(document.querySelector('#chan-head .head-in')?.dataset.title);
  for (const el of document.querySelectorAll('#channel article.msg')) {
    const m = messageNames(el);
    if (m.who === me.who && /^\d+\.\d+$/.test(m.ts)) out.push({ ...m, key: `${chan}${m.ts}`, pre: convName ? `${convName} › ` : '', team, ws: workspaceName(team), conv: conv.replace(/\/$/, '') });
  }
  for (const row of document.querySelectorAll('.vrow.trow[data-thread], .vrow.irow[data-thread]')) {
    const ts = row.dataset.thread;
    const who = plain(row.querySelector('.who .name, .by')?.textContent);
    if (!ts || who !== me.who) continue;
    const t = row.closest('.vw')?.dataset.team || '';
    const words = plain(wordsIn(row.querySelector('.body')).replace(row.querySelector('.by')?.textContent || '', ''));
    // The row's conversation as a thread's header names it (render.go,
    // threadWhere): a channel with its "#", whether the row's shape is
    // the "#" or a private channel's lock (threadsview.go,
    // conversationLabel; list.go, rowShape), any other by its name
    // alone, without the count a group's shape shows.
    const cn = plain(row.querySelector('.where .cn')?.textContent);
    const g = row.querySelector('.where .g');
    const name = cn && g && (g.textContent === '#' || g.getAttribute('aria-label') === 'private channel') ? `#${cn}` : cn;
    out.push({ key: `${t} ${row.dataset.channel}/${ts}`, pre: name ? `${name} › ` : '', who, ts, hm: '', words, quote: cutWords(words), none: !words, team: t, ws: workspaceName(t), conv: row.dataset.channel });
  }
  return out;
}
// nameOfPart is the one function that finishes a part's name line (and
// the only way one reaches his eyes, tools/pagetest/static.mjs): the
// name a conversation, a thread, a view or a form takes against its
// rivals; when that line, or the pair of it and the focus line (focus,
// with focusKey, what the focus names), is the record's for another
// target, it climbs again, to the id. Any other part's line is as namesOf
// has it. It returns the line and the focus as drawn.
function nameOfPart(target, e, focus, focusKey, okTeam = '') {
  const kind = recordable(e);
  if (!kind) return { line: { ...e }, focus };
  const key = nameKeyOf(target, e);
  const me = { ...partsOf(e), key };
  remember(target, e);
  let on = climb(kind, me, rivalsOf(kind, key, me));
  if (okTeam && me.ws && me.team && me.team !== okTeam) on = { ...on, ws: true };
  let f = focus;
  for (;;) {
    const line = { ...e, ...lineOf(kind, me, on) };
    const text = textOfLine(line);
    const owner = nameRecord.lineOwner(text);
    const pairOwner = nameRecord.pairOwner(`${text}\n${focusText(f)}`);
    // Another focus of this target that reads the same (two fields of one
    // form, each "in its field") is no other target's: no rung of the
    // target's tells them apart, so it takes none. A message climbs below.
    const ownPair = pairOwner?.split('\n')[0] === key && !f?.msg;
    if ((!owner || owner === key) && (!pairOwner || pairOwner === `${key}\n${focusKey}` || ownPair)) {
      nameRecord.shown(text, key, `${text}\n${focusText(f)}`, `${key}\n${focusKey}`);
      return { line, focus: f };
    }
    // The pair is another focus's in this target: a message the focus
    // names takes every rung of its time.
    if (owner === key && f?.msg && !f.climbed) {
      const all = { day: true, date: true, secs: true, frac: true };
      f = { ...f, bold: messageName(f.msg, all), quote: f.noQuote ? '' : quoteOf(f.msg, all), climbed: true };
      continue;
    }
    const up = nextRung(kind, me, on);
    if (!up) {
      nameRecord.shown(text, key, `${text}\n${focusText(f)}`, `${key}\n${focusKey}`);
      return { line, focus: f };
    }
    on = up;
  }
}
// focusKeyOf is what a focus names, for the record's pairs: a field by
// its id in its layer, not the words the layer shows (a form drawn again
// is the same form, the same field). A focus in a layer names nothing of
// the column under it (col, where his keys go when it closes, which no
// line draws): the same form over the thread and over the channel is one
// focus.
const focusKeyOf = (f) => {
  const { col, ...rest } = f;
  const g = f.part?.startsWith('layer ') ? rest : f;
  return JSON.stringify(g.target ? { ...g, target: stemOf(g.target) } : g);
};
const focusText = (f) => (f ? [f.pre, f.bold || '', f.quote ? `“${f.quote}”` : '', f.post || ''].filter(Boolean).join(' ') : '');

// named keeps the names namesOf last gave each target, for the record
// of what he approved (slk.names.forget).
const named = new Map();
// convName names the conversation the channel column shows: #name, or
// every person of a direct message.
function convName(id) {
  const title = plain(document.querySelector('#chan-head .head-in')?.dataset.title);
  if (!title || title === 'slk' || title.replace(/^#/, '') === id) return `a conversation slk has not named yet (id ${id})`;
  return title;
}
const workspaceName = (team) => plain(slk.workspaceName?.(team)) || `a workspace slk has not named yet (id ${team})`;
// teamOf is the workspace of a channel part's target ('conv T C/' or
// 'view name T …').
const teamOf = (t) => (t || '').split(' ')[t?.startsWith('view ') ? 2 : 1] || '';
// namesOf names each part of place p and what its focus acts on, as the
// page shows them now: { [part]: { kind, bold, quote }, focus: { pre,
// bold, quote } }. a is what had the cursor when p was taken.
function namesOf(p, a = document.activeElement) {
  const names = {};
  const chanTeam = teamOf(p.parts.channel);
  for (const [part, target] of Object.entries(p.parts)) {
    if (!target) continue;
    if (part === 'list') names.list = { kind: 'channel list', bold: 'the channel list' };
    else if (part === 'channel') {
      if (target.startsWith('view ')) names.channel = { kind: 'view', bold: plain(slk.viewName?.()) || 'a view', team: teamOf(target), ws: workspaceName(teamOf(target)) };
      else {
        const id = target.split(' ')[2].replace(/\/$/, '');
        names.channel = { kind: 'conversation', bold: convName(id), id, team: teamOf(target), ws: workspaceName(teamOf(target)) };
      }
    } else if (part === 'cover') {
      const q = plain(slk.coverQuery?.() ?? document.querySelector('#col-chan .vhead input')?.value);
      names.cover = { kind: 'view', bold: plain(slk.overColumn?.()) || 'a view', quote: q ? cutWords(q) : '', team: chanTeam, ws: chanTeam ? workspaceName(chanTeam) : '' };
    } else if (part === 'thread') {
      const [team, where] = target.split(' ');
      const root = document.querySelector('#thread article.msg');
      // The header's where reads "Drafts" as a way back to a view; it keeps
      // the conversation's name (header.js).
      const w = document.querySelector('#head .where');
      const conv = plain(w?.dataset.channel || w?.textContent) || `#${where.split('/')[0]}`;
      const pre = `${conv} › `;
      const n = root ? { ...messageNames(root), key: target, pre } : null;
      names.thread = { kind: 'thread', bold: `${pre}a message`, quote: '', team, ws: workspaceName(team), conv: where.split('/')[0], msg: n };
    } else {
      const l = slk.layers.find((x) => layerPart(x) === part);
      if (!l) continue;
      const kind = kindOfLayer(l.name);
      const about = l.target?.();
      const msg = about && slk.find(about);
      const title = l.title?.() || '';
      const of = msg ? messageNames(msg.el) : null;
      names[part] = { kind, bold: title || kind.charAt(0).toUpperCase() + kind.slice(1), quote: '', of, ofAlike: of ? alikeIn(msg.el.closest('.stream-in'), of) : [], from: l.from?.() || '', opened: l.opened?.() || '', view: l.view?.() || '' };
    }
  }
  names.focus = focusName(p, a);
  for (const [part, target] of Object.entries(p.parts)) {
    if (!names[part] || !target) continue;
    named.delete(target);
    named.set(target, names[part]);
  }
  while (named.size > 200) named.delete(named.keys().next().value);
  return names;
}
// focusName names what the keys act on in their part: a box and what it
// writes to, a field, a message, a row.
function focusName(p, a = document.activeElement) {
  const f = p.focus;
  if (f.field !== undefined) {
    const id = f.field.split('|')[0];
    if (f.target.startsWith('edit ')) {
      const el = document.getElementById(f.target.split(' ')[1]);
      const n = el ? messageNames(el) : null;
      return { pre: 'in the message box, editing', bold: 'a message', msg: n, alike: n ? alikeIn(el.closest('.stream-in'), n) : [], noQuote: true };
    }
    if (id === 'box') return { pre: 'in the reply box' };
    if (f.part === 'channel') return { pre: 'in the message box' };
    if (f.row && f.row !== 'no row') return { pre: 'on the row', quote: cutWords(plain(rowText(f))) };
    const label = plain(f.field.split('|').slice(1).join('|'));
    return { pre: label ? 'in the field' : 'in its field', quote: label ? cutWords(label) : '' };
  }
  if (!f.at) return { pre: '' };
  if (f.at.startsWith('msg ')) {
    const el = document.getElementById(f.at.split(' ')[1]);
    if (!el) return { pre: 'on a message that is gone' };
    const n = messageNames(el);
    return { pre: 'on', msg: n, alike: alikeIn(el.closest('.stream-in'), n) };
  }
  if (f.at.startsWith('list ')) return { pre: 'on the row', quote: cutWords(plain(spaced(document.querySelector('#list .kb')))) };
  const top = slk.top();
  let s = selectedEl(top, f.col, a);
  // A control of a layer that a is not in is the one in the layer its
  // key names.
  if (!s?.el && top && f.at) {
    const el = [...(top.el?.()?.querySelectorAll(controlSel) || [])].find((x) => slk.identity(x) === f.at);
    if (el) s = { el };
  }
  // A layer's button, by its label: the image viewer's "Close", not
  // "Close Esc".
  if (s?.el?.matches?.('button') && !s.el.closest('article.msg') && !top?.row?.()) {
    const label = plain(s.el.getAttribute('aria-label') || [...s.el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(' ') || spaced(s.el));
    if (label) return { pre: 'on the button', quote: cutWords(label) };
  }
  const text = s?.el ? plain(spaced(s.el)) : '';
  // A row in a message (a file's link: "image.png") is told from one
  // that reads the same in another message by its message.
  const host = text && s.el.closest?.('article.msg');
  if (host) {
    const twins = [...document.querySelectorAll('article.msg')].filter((m) => m !== host && [...m.querySelectorAll(s.el.tagName)].some((x) => plain(spaced(x)) === text));
    return { pre: 'on the row', quote: cutWords(text), host: messageNames(host), hostAlike: twins.map(messageNames) };
  }
  // A control found nowhere gets no line: never its key.
  return text ? { pre: 'on the row', quote: cutWords(text) } : { pre: '' };
}
// spaced is el's text with a space between its pieces, as a row reads
// ("#kiosk-app 5m I checked…", not "#kiosk-app5mI checked…").
function spaced(el) {
  if (!el) return '';
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out = [];
  while (w.nextNode()) out.push(w.currentNode.textContent);
  return out.join(' ');
}
// rowText is the text of the picker row f names.
function rowText(f) {
  const p = pickerAt(document.activeElement);
  const r = p?.row?.();
  return r && typeof r !== 'string' ? spaced(r) : f.row;
}

// stemOf is a layer's target without its content (slk.reading's words).
const stemOf = (t) => t.replace(/ \[.*$/s, '');

