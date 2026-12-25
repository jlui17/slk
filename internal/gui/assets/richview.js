// The rich view of the boxes a message is written in: the thread's reply
// box and the channel's box (box.js), the box a message is edited in
// (edit.js) and the Claude Code panel's box (session.js). Each shows what
// is typed as it will look, while it is typed: a person, a group or a
// channel as a chip, bold, italic, strike, code, a code block in its well,
// a quote with its bar, a list's marks, a link, an emoji.
//
// The textarea's string is the truth, and nothing here writes to it or to
// its selection (typinghelp.js does). The textarea keeps the caret, the
// selection, every key, undo, paste and the input method, and paints no
// glyph of its own (richview.css). A layer over it draws the same
// characters, each where the textarea put it: the layer may change a
// character's colour, its ground, a line through or under it, the weight
// of its stroke and its slant, never its width, and it adds none and
// hides none. Take the layer away and the box is the box it was.
//
// Where a line wraps is never left to the drawing. A hidden meter lays
// each changed line out as plain text, as the textarea does, and the drawn
// line is cut into rows at the meter's own breaks; a row never wraps. So
// no character is drawn on another row than the textarea has it, whatever
// a style does to a width by a fraction of a pixel.
//
// Two tables of marks: 'slack' (the reply, channel and edit boxes:
// *bold* _italic_ ~strike~) and 'markdown' (the Claude Code box:
// **bold** *italic* ~~strike~~, and a heading).
//
// What is a chip is slk's answer, not the page's: @Owen Pike is one when a
// send would turn it into a mention (compose.TranslateMentionsForSend).
// The page asks slk about each word after an @ or a # it has not asked
// about, through the lists a box completes from (complete.js: the lists
// mention-names and channel-names), and until slk answers a name is plain.
// The same way it asks which emoji names are the workspace's own
// (emoji-names); the standard emoji it reads once, as it loads (GET
// emoji-names).
//
//   slk.richView.attach(area, marks)  gives a box its layer
//   slk.richView.of(el)        el's view ({ area, marks, layer }), if el is
//                              a box with a layer
//   slk.richView.where(text, pos)  what the caret at pos is inside
//   slk.richView.item(line)    the list item a line starts, if it starts one
//   slk.richView.chips(area)   where each chip of area's text is
//   slk.richView.emojiBefore(text, pos)  the standard emoji whose name ends
//                              at pos, where its last colon writes the emoji
//   slk.richView.arrives(area, text, at, to)  text as area takes it when
//                              it comes from outside the keys (a message
//                              opened for editing, a paste, a pick from a
//                              list): in a Slack box each standard emoji's
//                              name is its character, never inside code,
//                              after a backtick that is not closed, in an
//                              address, or where a colon of the name touches
//                              another colon. It goes in place of [at, to)
//                              of area's text (to: at); with no at, text is
//                              all of it
//   slk.richView.fed(box)      slk handed the page what box's lists search
//   slk.richView.drawn(fn)     fn runs after each draw of a box: its text
//                              may have changed with no key (a script set it)
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const wordChar = (c) => !!c && /[\p{L}\p{N}_]/u.test(c);
  const span = (cls, s) => `<span class="${cls}">${s}</span>`;
  const mk = (s) => span('rv-mk', esc(s));
  const TICK = span('rv-mk rv-tk', '`'); // a backtick of inline code

  // ---------- What a line of the string is ----------

  // A pair of marks and the style between them, the longer mark first.
  const PAIRS = {
    slack: [['*', 'rv-b'], ['_', 'rv-i'], ['~', 'rv-s']],
    markdown: [['**', 'rv-b'], ['~~', 'rv-s'], ['*', 'rv-i'], ['_', 'rv-i']],
  };

  // endsName says a mention may end before c, as compose's endsMention.
  const endsName = (c) => c === undefined || ' \n\t,.!?:;)>'.includes(c);
  // chipAt is how long the chip that starts at s[i] is, 0 for none: an @
  // or a # and the longest name after it that slk turns into a mention.
  // k.known is what slk said of the box's workspace, { '@': [...],
  // '#': [...], own } with the names longest first; the Claude Code box
  // has none.
  function chipAt(s, i, k) {
    const names = (s[i] === '@' || s[i] === '#') && k.known?.[s[i]];
    if (!names) return 0;
    for (const n of names) if (s.startsWith(n, i + 1) && endsName(s[i + 1 + n.length])) return n.length + 1;
    return 0;
  }

  // EMOJI is an emoji character at the start of a string: one that is a
  // picture by default (or made one by U+FE0F), with its skin tone and
  // the pictures joined to it, or a flag's two letters.
  const EMOJI = /^(?:\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier}|\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F?))*)/u;
  // emojiName is the emoji name that starts at s[i], [":name:", "name"],
  // or null: a colon that starts a word, a name, a colon.
  function emojiName(s, i) {
    if (s[i] !== ':' || wordChar(s[i - 1])) return null;
    return /^:([a-z0-9_+-]+):/.exec(s.slice(i, i + 80));
  }

  // standard is every standard emoji's character by its name, read from
  // slk once as the page loads: until it arrives no name is known.
  let standard = {};
  // written is the standard emoji whose name starts at s[i] of the line s,
  // where a box writes the character for the name: [":name:", character],
  // or null. Not after an odd number of backticks on the line (he may be
  // writing code that is not closed yet), not in a word that holds "://"
  // (an address), and not where one of the name's colons touches another
  // colon (std::thread::spawn, ::warning::disk): what a send makes of
  // such text is left to the send.
  function written(s, i) {
    const name = emojiName(s, i);
    const glyph = name && standard[name[1]];
    if (!glyph || s[i - 1] === ':' || s[i + name[0].length] === ':') return null;
    if ((s.slice(0, i).split('`').length - 1) % 2) return null;
    const word = /\S*$/.exec(s.slice(0, i))[0] + /^\S*/.exec(s.slice(i))[0];
    return word.includes('://') ? null : [name[0], glyph];
  }

  // inline draws one run of text with no line break and no code fence in it.
  function inline(s, k, depth = 0) {
    let out = '';
    let plain = '';
    const flush = () => {
      if (plain) out += esc(plain);
      plain = '';
    };
    for (let i = 0; i < s.length;) {
      const c = s[i];
      const prev = s[i - 1];
      // Inline code: nothing inside it is drawn as anything else.
      if (c === '`') {
        const j = s.indexOf('`', i + 1);
        if (j > i + 1) {
          flush();
          out += TICK + span('rv-c', esc(s.slice(i + 1, j))) + TICK;
          i = j + 1;
          continue;
        }
      }
      const chip = chipAt(s, i, k);
      if (chip) {
        flush();
        out += span('rv-chip', esc(s.slice(i, i + chip)));
        i += chip;
        continue;
      }
      // An emoji's name slk knows: it will not appear as typed.
      const name = k.known && emojiName(s, i);
      if (name && (standard[name[1]] || k.known.own.has(name[1]))) {
        flush();
        out += span('rv-em', esc(name[0]));
        i += name[0].length;
        continue;
      }
      // An emoji character: a piece of its own, so its picture can be
      // drawn at the middle of its width.
      if (c > '\u203b') {
        const m = EMOJI.exec(s.slice(i, i + 32));
        if (m) {
          flush();
          out += span('rv-eg', m[0]);
          i += m[0].length;
          continue;
        }
      }
      if (c === 'h' && !wordChar(prev)) {
        const m = /^https?:\/\/[^\s<>)]*[^\s<>).,;:!?]/.exec(s.slice(i));
        if (m) {
          flush();
          out += span('rv-a', esc(m[0]));
          i += m[0].length;
          continue;
        }
      }
      if (c === '[') {
        const m = /^\[([^\]\n]+)\]\((\S+?)\)/.exec(s.slice(i));
        if (m) {
          flush();
          out += mk('[') + span('rv-a', inline(m[1], k, depth + 1)) + mk('](') + span('rv-u', esc(m[2])) + mk(')');
          i += m[0].length;
          continue;
        }
      }
      // A pair of marks: opens after a space or the start, closes before one.
      let paired = false;
      for (const [m, cls] of PAIRS[k.marks]) {
        if (!s.startsWith(m, i) || wordChar(prev) || prev === m[0]) continue;
        const next = s[i + m.length];
        if (!next || /\s/.test(next) || next === m[0]) continue;
        let j = i + m.length + 1;
        for (; ; j++) {
          j = s.indexOf(m, j);
          if (j < 0) break;
          if (!/\s/.test(s[j - 1]) && !wordChar(s[j + m.length]) && s[j + m.length] !== m[0]) break;
        }
        if (j < 0 || depth > 3) continue;
        flush();
        out += mk(m) + span(cls, inline(s.slice(i + m.length, j), k, depth + 1)) + mk(m);
        i = j + m.length;
        paired = true;
        break;
      }
      if (paired) continue;
      plain += c;
      i++;
    }
    flush();
    return out;
  }

  // LIST is a line that starts a list item: its indent, its mark, the gap.
  // A number of more than three digits starts none: "2026. was a good
  // year" is a sentence.
  const LIST = /^([ \t]*)(\d{1,3}[.)]|[-*+•])([ \t]+)/;
  // line draws one line. fenced says whether a code fence is open at its
  // start; it answers { html, cls, fenced } with whether one is open after.
  function line(s, fenced, k) {
    const parts = s.split('```');
    if (fenced || parts.length > 1) {
      let html = '';
      let open = fenced;
      parts.forEach((p, n) => {
        if (n) {
          html += mk('```');
          open = !open;
        }
        html += open ? span('rv-c', esc(p)) : inline(p, k);
      });
      return { html, cls: fenced || open ? 'rv-cb' : '', fenced: open };
    }
    if (k.marks === 'markdown') {
      const h = /^#{1,6} /.exec(s);
      if (h) return { html: mk(h[0]) + span('rv-b', inline(s.slice(h[0].length), k)), cls: '', fenced: false };
    }
    if (s[0] === '>') {
      const m = /^>+ ?/.exec(s)[0];
      return { html: mk(m) + inline(s.slice(m.length), k), cls: 'rv-q', fenced: false };
    }
    const l = LIST.exec(s);
    if (l) return { html: esc(l[1]) + span('rv-lm', esc(l[2])) + esc(l[3]) + inline(s.slice(l[0].length), k), cls: '', fenced: false };
    return { html: inline(s, k), cls: '', fenced: false };
  }

  // draw is every line of text as "html\u0001classes": the fence's state
  // runs from line to line, and a block's first and last lines are marked
  // so its corners can be round, its last line too when the block is
  // still open there (rv-open). k.cache keeps a line's drawing.
  function draw(text, k) {
    const lines = text.split('\n');
    const out = new Array(lines.length);
    let fenced = false;
    for (let n = 0; n < lines.length; n++) {
      const key = (fenced ? '1' : '0') + lines[n];
      let r = k.cache.get(key);
      if (!r) {
        r = line(lines[n], fenced, k);
        if (k.cache.size > 20000) k.cache.clear();
        k.cache.set(key, r);
      }
      out[n] = r;
      fenced = r.fenced;
    }
    const rows = new Array(lines.length);
    for (let n = 0; n < lines.length; n++) {
      const cls = out[n].cls;
      const first = cls && (n === 0 || out[n - 1].cls !== cls);
      const last = cls && (n === lines.length - 1 || out[n + 1].cls !== cls);
      rows[n] = `${out[n].html}\u0001${cls}${first ? ' rv-first' : ''}${last ? ' rv-last' : ''}${fenced && n === lines.length - 1 ? ' rv-open' : ''}`;
    }
    return rows;
  }

  // outsideCode calls each(s, i, at) for every character of text that is
  // in no code block and no inline code: s its line, i its place in the
  // line, at the line's place in text. each answers how many characters
  // it took (0 or nothing: one).
  function outsideCode(text, each) {
    let fenced = false;
    let at = 0;
    for (const s of text.split('\n')) {
      const fences = s.split('```').length - 1;
      if (!fenced && !fences) {
        for (let i = 0; i < s.length;) {
          if (s[i] === '`') {
            const j = s.indexOf('`', i + 1);
            if (j > i + 1) {
              i = j + 1;
              continue;
            }
          }
          i += each(s, i, at) || 1;
        }
      }
      if (fences % 2) fenced = !fenced;
      at += s.length + 1;
    }
  }

  // chipsOf is where each chip of text is, [start, end): a chip is one
  // unit to the caret (typinghelp.js).
  function chipsOf(text, k) {
    const out = [];
    outsideCode(text, (s, i, at) => {
      const n = chipAt(s, i, k);
      if (n) out.push([at + i, at + i + n]);
      return n;
    });
    return out;
  }

  // where says what the caret at pos is inside: fence (an open code
  // block), code (that, or inline code), and its line with the line's
  // list item or quote mark; a line that starts inside a code block has
  // neither. No typing helper acts where code is true.
  function where(text, pos) {
    const before = text.slice(0, pos);
    const start = before.lastIndexOf('\n') + 1;
    let end = text.indexOf('\n', pos);
    if (end < 0) end = text.length;
    const ln = text.slice(start, end);
    const open = (s) => (s.split('```').length - 1) % 2 === 1;
    const fence = open(before);
    const ticks = before.slice(start).split('`').length - 1;
    const inCode = ticks % 2 === 1 && text.slice(pos, end).includes('`');
    const plain = !fence && !open(before.slice(0, start));
    return { fence, code: fence || inCode, start, end, line: ln, item: plain ? LIST.exec(ln) : null, quote: plain ? /^>+ ?/.exec(ln) : null };
  }

  // ---------- What slk knows by name ----------

  // teams is what slk said of each workspace: the names a send turns into
  // a mention ('@' and '#', longest first), its own emoji's names (own),
  // and the words asked about already (asked), waiting to be (queue), and
  // asked while slk had no lists to answer from (held).
  const teams = new Map();
  const teamOf = (id) => teams.get(id) || teams.set(id, { id, '@': [], '#': [], own: new Set(), asked: new Set(), queue: [], held: [] }).get(id);
  const views = new Map(); // a box's textarea -> its view
  const afterDraw = []; // what runs after each draw of a box (drawn)

  // placeOf is which of slk's boxes area completes for and what it shows,
  // as complete.js names it.
  function placeOf(area) {
    const col = area.closest('.col');
    const [team, shown] = slk.place(col?.querySelector('.msgs')).split(' ');
    const [channel, thread] = (shown || '/').split('/');
    return { box: col?.id === 'col-chan' ? 'channel' : 'thread', team, channel, thread };
  }

  // The lists slk answers a word with (internal/gui/complete.go).
  const LISTS = { '@': 'mention-names', '#': 'channel-names', ':': 'emoji-names' };
  // unknown is every [trigger, word] of text that slk may know by name and
  // has not been asked about: the word after an @ or a #, up to the first
  // space (slk answers with every name that starts with that word), and an
  // emoji's name that is no standard one.
  function unknown(text, t) {
    const out = [];
    outsideCode(text, (s, i) => {
      const c = s[i];
      let word = '';
      if (c === '@' || c === '#') word = /^\S{1,80}/.exec(s.slice(i + 1))?.[0] || '';
      else if (c === ':') {
        const name = emojiName(s, i);
        if (name && !standard[name[1]]) word = name[1];
      }
      if (word && !t.asked.has(c + word)) {
        t.asked.add(c + word);
        out.push([c, word]);
      }
    });
    return out;
  }

  // fedFor is, for each of slk's two boxes, the workspace whose lists slk
  // last handed the page, and askedFor the one the page asked for and has
  // not been handed yet: by any ask, an opening list's too (complete.js),
  // so the page asks once for what both search.
  const fedFor = {};
  const askedFor = {};
  slk.posted((action, res) => {
    if (action.type !== 'complete-list') return;
    const box = action.thread ? 'thread' : 'channel';
    askedFor[box] = action.team;
    res.then((r) => {
      if (r?.status !== 202 && askedFor[box] === action.team) delete askedFor[box];
    });
  });
  // learn asks slk about the words of view's text it has not asked about.
  function learn(view) {
    if (view.marks !== 'slack') return;
    const place = placeOf(view.area);
    if (!place.team) return;
    const t = teamOf(place.team);
    t.queue.push(...unknown(view.area.value, t));
    if (t.queue.length) pump(place);
  }
  // pump asks the words that wait for place's workspace, once slk has
  // handed the page that workspace's lists.
  async function pump(place) {
    const t = teamOf(place.team);
    if (fedFor[place.box] !== place.team) {
      if (askedFor[place.box] !== place.team) slk.post({ type: 'complete-list', id: newID(), team: place.team, channel: place.channel, thread: place.thread });
      return;
    }
    const asking = t.queue.splice(0);
    let learned = false;
    for (const [c, word] of asking) {
      const res = await fetch(`complete?box=${place.box}&list=${LISTS[c]}&q=${encodeURIComponent(word)}`, { cache: 'no-store' }).catch(() => null);
      if (!res?.ok) {
        // slk has no lists to answer from: the word waits for the next it
        // hands over.
        t.held.push([c, word]);
        continue;
      }
      for (const row of await res.json()) {
        if (c === ':') t.own.add(row.name);
        else if (!t[c].includes(row.name)) t[c].push(row.name);
        learned = true;
      }
    }
    if (!learned) return;
    for (const c of '@#') t[c].sort((x, y) => y.length - x.length);
    redrawAll();
  }
  // fed: slk handed the page what box's lists search (complete.js), for
  // the workspace the box shows now; with no box, it let every list go.
  function fed(box) {
    if (!box) {
      for (const b of Object.keys(fedFor)) delete fedFor[b];
      for (const b of Object.keys(askedFor)) delete askedFor[b];
    }
    for (const view of views.values()) {
      if (view.marks !== 'slack' || !view.area.isConnected) continue;
      const place = placeOf(view.area);
      if (box && place.box !== box) continue;
      if (box && place.team) {
        fedFor[box] = place.team;
        delete askedFor[box];
      }
      if (!place.team) continue;
      const t = teamOf(place.team);
      t.queue.push(...t.held.splice(0));
      if (t.queue.length) pump(place);
    }
  }
  // redrawAll draws every box again from its string: what slk knows by
  // name changed.
  function redrawAll() {
    for (const view of views.values()) view.again();
  }

  fetch('emoji-names', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : {})).then((table) => {
    standard = table;
    redrawAll();
  }).catch(() => {});

  // emojify is text with each standard emoji's name made into its
  // character (written), none in code. lead is what stands before text on
  // its first line and tail what stands after it on its last, where text
  // goes into a box: a backtick, an address or a colon there counts for
  // the names of text beside it.
  function emojify(text, lead = '', tail = '') {
    const all = lead + text + tail;
    const end = lead.length + text.length;
    const cuts = [];
    outsideCode(all, (s, i, at) => {
      const name = at + i >= lead.length && written(s, i);
      if (!name || at + i + name[0].length > end) return 0;
      cuts.push([at + i, name[0].length, name[1]]);
      return name[0].length;
    });
    let out = all;
    for (const [from, len, glyph] of cuts.reverse()) out = out.slice(0, from) + glyph + out.slice(from + len);
    return out.slice(lead.length, out.length - tail.length);
  }
  // arrives is text as area takes it in place of the stretch [at, to) of
  // its string (with no place: as its whole text): in a Slack box the
  // names of standard emoji arrive as the emoji, none inside a code block.
  function arrives(area, text, at, to = at) {
    if (views.get(area)?.marks !== 'slack') return text;
    if (at === undefined) return emojify(text);
    const w = where(area.value, at);
    return w.fence ? text : emojify(text, area.value.slice(w.start, at), area.value.slice(to, where(area.value, to).end));
  }
  // emojiBefore is the standard emoji whose name ends at pos of text, as
  // { from, glyph }, where typing the name's last colon writes the emoji
  // (written); null where the name stays.
  function emojiBefore(text, pos) {
    const w = where(text, pos);
    const m = !w.fence && /:[a-z0-9_+-]+:$/.exec(text.slice(w.start, pos));
    const name = m && written(w.line, m.index);
    return name ? { from: w.start + m.index, glyph: name[1] } : null;
  }

  // ---------- The layer ----------

  // What of the textarea's own style the layer and the meter take, so a
  // character is as wide in them as in the textarea.
  const TYPE = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariantNumeric', 'fontFeatureSettings', 'fontKerning', 'lineHeight', 'letterSpacing', 'wordSpacing', 'tabSize', 'textTransform', 'textIndent', 'direction'];
  // REACH is how far past the textarea's sides the layer reaches, into the
  // box's own padding, for a code block's well and a quote's bar.
  const REACH = 10;

  // attach gives area, a box's textarea, its layer and keeps it drawn.
  // marks is the box's table of marks: 'slack' or 'markdown'.
  function attach(area, marks) {
    if (views.has(area)) return views.get(area);
    // The textarea goes into a wrapper the layer lies in, so the layer is
    // where the textarea is whatever the box round them does.
    const wrap = document.createElement('div');
    wrap.className = 'rv-wrap';
    const make = (cls) => {
      const el = document.createElement('div');
      el.className = cls;
      el.setAttribute('aria-hidden', 'true');
      return el;
    };
    const meter = make('rv-meter');
    const layer = make('rv-layer');
    area.replaceWith(wrap);
    wrap.append(meter, layer, area);
    // k is what a line is read with: the box's marks, what slk said of its
    // workspace (known; read again with each draw, since the box may show
    // another workspace's thread by then), and each line's drawing.
    const k = { marks, known: null, cache: new Map() };
    const know = () => {
      const known = marks === 'slack' ? teamOf(placeOf(area).team) : null;
      if (known !== k.known) k.cache.clear();
      k.known = known;
      return k;
    };
    let shown = [];
    let drawnFor = null;
    let drawnAt = -1;
    // The well of a code block still open at the text's end reaches 2px
    // under its last row (richview.css). short is how much of that the
    // textarea's own bottom padding does not hold, and openEnd whether
    // the text ends in such a block: the layer is then that much taller
    // than the textarea, and at no other time.
    const UNDER = 2;
    let short = 0;
    let foot = 0;
    let openEnd = false;
    const room = () => {
      const more = openEnd ? short : 0;
      layer.style.height = `${area.offsetHeight + more}px`;
      layer.style.paddingBottom = `${foot + more}px`;
    };

    // dress gives the layer and the meter the textarea's type, colour and
    // place: its padding and border as their padding, its size as theirs.
    let dressed = '';
    let dressedType = '';
    function dress() {
      const cs = getComputedStyle(area);
      const px = (v) => parseFloat(v) || 0;
      const bar = area.offsetWidth - area.clientWidth - px(cs.borderLeftWidth) - px(cs.borderRightWidth); // a scroll bar that takes room
      const pad = [
        px(cs.borderTopWidth) + px(cs.paddingTop),
        REACH + px(cs.borderRightWidth) + px(cs.paddingRight) + bar,
        px(cs.borderBottomWidth) + px(cs.paddingBottom),
        REACH + px(cs.borderLeftWidth) + px(cs.paddingLeft),
      ].map((v) => `${v}px`).join(' ');
      const type = [devicePixelRatio, ...TYPE.map((p) => cs[p])].join('|');
      const now = [pad, area.offsetWidth, area.offsetHeight, cs.color, type].join('|');
      if (now === dressed) return;
      dressed = now;
      for (const el of [layer, meter]) {
        for (const p of TYPE) el.style[p] = cs[p];
        el.style.padding = pad;
        el.style.width = `${area.offsetWidth + 2 * REACH}px`;
      }
      foot = px(cs.borderBottomWidth) + px(cs.paddingBottom);
      short = Math.max(0, UNDER - px(cs.paddingBottom));
      room();
      layer.style.color = cs.color;
      // Another width or height leaves what centre measured as it was.
      if (type !== dressedType) centred = false;
      dressedType = type;
    }

    // breaks answers the offsets at which a meter line (one text node,
    // taller than one row) starts each next row.
    const range = document.createRange();
    function breaks(el, rowHeight) {
      const t = el.firstChild;
      const top0 = el.getBoundingClientRect().top;
      const rows = Math.round(el.offsetHeight / rowHeight);
      const rowOf = (i) => {
        for (; i >= 0; i--) {
          range.setStart(t, i);
          range.setEnd(t, i + 1);
          const rc = range.getClientRects();
          if (rc.length) return Math.round((rc[rc.length - 1].top - top0) / rowHeight);
        }
        return 0;
      };
      const out = [];
      let lo = 0;
      for (let row = 1; row < rows; row++) {
        let hi = t.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (rowOf(mid) < row) lo = mid + 1;
          else hi = mid;
        }
        if (lo >= t.length) break;
        if (lo > 0 && (t.data.charCodeAt(lo) & 0xfc00) === 0xdc00) lo--; // never between the halves of one character
        out.push(lo);
      }
      return out;
    }
    // cut makes el's content rows, cut at the offsets (counted in
    // characters of its text).
    function cut(el, offsets) {
      const rows = [];
      for (let j = offsets.length - 1; j >= 0; j--) {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let left = offsets[j];
        let n;
        // A break at the edge of two text nodes belongs to the later one.
        while ((n = w.nextNode()) && left >= n.data.length) left -= n.data.length;
        if (!n) continue;
        // The spans the cut goes through, outermost first: each has text
        // on both rows.
        const through = [];
        for (let p = n.parentNode; p !== el; p = p.parentNode) {
          range.setStart(p, 0);
          range.setEnd(n, left);
          through.unshift(range.toString() ? p : null);
        }
        range.setStart(n, left);
        range.setEndAfter(el.lastChild);
        const row = document.createElement('div');
        row.className = 'rv-row';
        row.append(range.extractContents());
        // Both pieces of a span cut in two say so, for a ground that
        // would close at the cut.
        let piece = row.firstChild;
        for (const s of through) {
          if (s) {
            s.classList.add('rv-cut-r');
            piece.classList.add('rv-cut-l');
          }
          piece = piece.firstChild;
        }
        rows.unshift(row);
      }
      const first = document.createElement('div');
      first.className = 'rv-row';
      first.append(...el.childNodes);
      el.append(first, ...rows);
      // The white space a row ends in hangs past the words, as the
      // textarea's does: where it is struck through it goes to the row's
      // end, out of the strike, so the line stops with its last word. It
      // is the row's last text, so it stays where it was.
      for (const row of el.children) {
        const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        let end = null;
        for (let n; (n = w.nextNode());) if (n.data) end = n;
        const space = end && /[ \t]+$/.exec(end.data);
        if (space && end.parentElement.closest('.rv-s')) row.append(end.splitText(space.index));
      }
      // A cut at a span's edge leaves the span behind empty: take those away.
      for (const e of el.querySelectorAll('span')) if (!e.textContent) e.remove();
    }

    // refresh draws the lines of the string that changed since the last
    // draw: every line, when the layer's width did.
    function refresh() {
      dress();
      const text = area.value;
      const width = layer.clientWidth;
      const was = k.known;
      if (know().known !== was) drawnFor = null;
      if (text === drawnFor && width === drawnAt) return;
      const rows = draw(text, k);
      if (rows[rows.length - 1].endsWith(' rv-open') !== openEnd) {
        openEnd = !openEnd;
        room();
      }
      let a = 0;
      let b = 0;
      if (width === drawnAt) {
        const max = Math.min(rows.length, shown.length);
        while (a < max && rows[a] === shown[a]) a++;
        while (b < max - a && rows[rows.length - 1 - b] === shown[shown.length - 1 - b]) b++;
      }
      drawnFor = text;
      drawnAt = width;
      const gone = shown.length - a - b;
      const kids = layer.children;
      for (let n = 0; n < gone; n++) kids[a].remove();
      const made = [];
      const plain = document.createDocumentFragment();
      for (let n = a; n < rows.length - b; n++) {
        const [html, cls] = rows[n].split('\u0001');
        const el = document.createElement('div');
        el.className = `rv-ln ${cls}`;
        // A line with no text keeps its row: an empty line of a code
        // block is drawn as an empty span, which alone has no height.
        el.innerHTML = html;
        if (!el.textContent) el.innerHTML = '<br>';
        made.push(el);
        const m = document.createElement('div');
        m.className = 'rv-ln';
        m.textContent = el.textContent || '\u200b';
        plain.append(m);
      }
      // The meter: every changed line as plain text, laid out once.
      if (width > 0 && made.length) {
        meter.replaceChildren(plain);
        const rowHeight = parseFloat(getComputedStyle(meter).lineHeight);
        const tall = [];
        for (let i = 0; i < made.length; i++) if (meter.children[i].offsetHeight > rowHeight * 1.5) tall.push(i);
        for (const i of tall) cut(made[i], breaks(meter.children[i], rowHeight));
        meter.replaceChildren();
      }
      const frag = document.createDocumentFragment();
      frag.append(...made);
      layer.insertBefore(frag, kids[a] || null);
      shown = rows;
      if (width > 0) slant(made);
    }

    // slant lays a skewed copy over each slanted piece of the lines just
    // drawn. The upright letters stay in the line and paint nothing, so
    // the line is shaped exactly as plain text is: anything that stands
    // between the letters and their marks (an inline-block, the slanted
    // face, a box out of flow) ends the kerning at its edge and moves the
    // rest of the row. A copy holds no text of its own (the stylesheet
    // draws its data-t), and it carries the classes of the spans round
    // its piece, for their colour and weight. Every place is read before
    // any copy is put, so it costs one layout.
    function slant(lines) {
      const put = [];
      for (const el of lines) {
        const its = el.querySelectorAll('.rv-i');
        if (!its.length) continue;
        const base = el.getBoundingClientRect();
        for (const it of its) {
          if (it.parentElement.closest('.rv-i')) continue; // its pieces are the outer one's
          const w = document.createTreeWalker(it, NodeFilter.SHOW_TEXT);
          for (let n; (n = w.nextNode());) {
            if (!n.data) continue;
            range.selectNodeContents(n);
            const at = range.getBoundingClientRect();
            const row = n.parentElement.closest('.rv-row') || el;
            let cls = '';
            for (let p = n.parentElement; p !== row && p !== el; p = p.parentElement) cls += ` ${p.className}`;
            put.push([el, n.data, at.left - base.left, row.getBoundingClientRect().top - base.top, cls.replace(/\brv-(i|eg|cut-[lr])\b/g, '')]);
          }
        }
      }
      for (const [el, text, left, top, cls] of put) {
        const copy = document.createElement('i');
        copy.className = `rv-slant${cls}`;
        copy.dataset.t = text;
        copy.style.left = `${left}px`;
        copy.style.top = `${top}px`;
        el.append(copy);
      }
    }

    // centre measures, for the box's own type, the two things a font
    // draws off-centre, and hands them to the stylesheet: a fence's
    // backticks stand at the top of their row (--rv-fence-drop is how far
    // down the row's middle is), and an emoji's picture stands at the
    // left of its width (--rv-emoji-nudge is how far right its middle
    // is). Neither moves a character's place. The page says where a row's
    // baseline and an emoji's width are; a canvas says where the ink is.
    // A box that is not shown has no sizes: it is measured when it has.
    let centred = false;
    const ink = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    function centre() {
      const cs = getComputedStyle(layer);
      const size = parseFloat(cs.fontSize);
      if (!ink || !size || !layer.clientWidth) return;
      const font = slk.canvasFont(cs);
      const row = document.createElement('div');
      row.className = 'rv-ln';
      row.textContent = '```';
      const base = document.createElement('span'); // an empty inline-block sits on the baseline
      base.style.cssText = 'display: inline-block; width: 0; height: 0';
      row.append(base);
      // The emoji stands in a row of its own: its font can make a row taller.
      const probe = document.createElement('span');
      probe.textContent = '\u2b1b';
      const other = document.createElement('div');
      other.className = 'rv-ln';
      other.append(probe);
      meter.append(row, other);
      const box = row.getBoundingClientRect();
      const baseline = base.getBoundingClientRect().bottom;
      const wide = probe.getBoundingClientRect().width;
      row.remove();
      other.remove();
      if (!box.height || !wide) return;
      centred = true;
      ink.font = font;
      const m = ink.measureText('```');
      // The ink's middle is (descent - ascent) / 2 under the baseline; the
      // row's middle is half its height down.
      layer.style.setProperty('--rv-fence-drop', `${(box.top + box.height / 2 - baseline - (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2).toFixed(2)}px`);
      // A square emoji fills its picture, so the picture's edges can be
      // read from what a canvas paints.
      const scale = 4;
      ink.canvas.width = Math.ceil(size * 3 * scale);
      ink.canvas.height = Math.ceil(size * 2 * scale);
      ink.setTransform(scale, 0, 0, scale, 0, 0);
      ink.font = font;
      ink.fillText('\u2b1b', size / 2, size * 1.5);
      const px = ink.getImageData(0, 0, ink.canvas.width, ink.canvas.height);
      let lo = -1;
      let hi = -1;
      for (let x = 0; x < px.width; x++) {
        let painted = false;
        for (let y = 0; y < px.height && !painted; y++) painted = px.data[(y * px.width + x) * 4 + 3] > 40;
        if (!painted) continue;
        if (lo < 0) lo = x;
        hi = x + 1;
      }
      if (lo < 0) return;
      layer.style.setProperty('--rv-emoji-nudge', `${(wide / 2 - ((lo + hi) / 2 / scale - size / 2)).toFixed(2)}px`);
    }

    // solid draws each chip the selection holds whole solid, so it reads
    // as selected and not as its own ground under the selection's tint.
    function solid() {
      const chips = layer.querySelectorAll('.rv-chip');
      if (!chips.length) return;
      const ranges = chipsOf(area.value, know());
      const here = document.activeElement === area;
      const { selectionStart: from, selectionEnd: to } = area;
      let nth = -1;
      for (const el of chips) {
        if (!el.classList.contains('rv-cut-l')) nth++; // a chip a row's end cuts is two elements
        const r = ranges[nth];
        el.classList.toggle('rv-sel', here && from !== to && !!r && r[0] >= from && r[1] <= to);
      }
    }

    // The layer is where the textarea's own scroll is. The textarea's
    // scroll is the reader's; the layer's only follows it.
    const follow = () => {
      if (layer.scrollTop !== area.scrollTop) slk.ownScroll(layer, (l) => { l.scrollTop = area.scrollTop; });
    };
    // One draw a frame, before the frame is painted: an insert the browser
    // delivers as thousands of input events (a long text with new lines)
    // is drawn once.
    let due = 0;
    let asking = 0;
    // A draw that throws leaves a layer that cannot be trusted over text
    // the textarea does not paint: the textarea paints its own text again
    // (rv-plain) until a draw goes through, and the fault is said once.
    let failed = false;
    const now = () => {
      try {
        refresh();
        if (!centred) centre();
        follow();
        solid();
        if (failed) wrap.classList.remove('rv-plain');
        failed = false;
      } catch (err) {
        if (!failed) console.error('richview.js: a box could not be drawn, so it shows its plain text', err);
        failed = true;
        wrap.classList.add('rv-plain');
        // The next draw starts from nothing.
        layer.replaceChildren();
        shown = [];
        drawnFor = null;
      }
      for (const fn of afterDraw) fn();
    };
    const later = () => {
      due ||= requestAnimationFrame(() => {
        due = 0;
        now();
      });
    };
    // again draws every line again: what slk knows by name changed.
    const again = () => {
      k.cache.clear();
      drawnFor = null;
      later();
    };
    // Typing asks slk about its words once it pauses; text that comes
    // whole (a pick from a list, a paste, slk's own text) asks at once.
    const ask = (wait) => {
      clearTimeout(asking);
      asking = setTimeout(() => learn(view), wait);
    };

    const view = { area, marks, layer, again, chips: () => chipsOf(area.value, know()) };
    views.set(area, view);

    // A script that sets the textarea's text raises no input event: the
    // text it sets is drawn as any other.
    const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    Object.defineProperty(area, 'value', {
      configurable: true,
      get: () => value.get.call(area),
      set: (v) => {
        value.set.call(area, v);
        later();
        ask(0);
      },
    });
    area.addEventListener('input', (e) => {
      later();
      ask(e.inputType === 'insertText' && e.data?.length === 1 ? 250 : 0);
    });
    area.addEventListener('scroll', follow);
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === area) solid();
    });
    area.addEventListener('blur', solid);
    // A new size moves the breaks, and a new look or state of the box its
    // type and colour: draw again, in the same frame.
    new ResizeObserver(now).observe(area);
    const restyled = new MutationObserver(later);
    restyled.observe(document.documentElement, { attributes: true });
    restyled.observe(area, { attributes: true, attributeFilter: ['class', 'readonly', 'disabled'] });
    for (let el = wrap.parentElement; el && !el.matches('.col, .msg, body'); el = el.parentElement) restyled.observe(el, { attributes: true, attributeFilter: ['class'] });
    document.fonts.ready.then(() => {
      centred = false;
      later();
    });
    now();
    ask(0);
    return view;
  }

  slk.richView = {
    attach,
    of: (el) => views.get(el),
    where,
    chips: (area) => views.get(area)?.chips() || [],
    item: (line) => LIST.exec(line),
    emojiBefore,
    arrives,
    fed,
    drawn: (fn) => afterDraw.push(fn),
  };

  // The thread's and the channel's boxes (box.js, channel.js) are made
  // before this script runs; the edit box and the Claude Code panel's get
  // their layer where they are made (edit.js, session.js).
  for (const box of slk.boxes) attach(box.area, 'slack');
})();
