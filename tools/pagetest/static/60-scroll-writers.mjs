import { check } from '../lib.mjs';
import { at, find, holds, inside, named, rule, sitesOf } from './helpers.mjs';
import { pj, views } from './10-only-his-act.mjs';

const scrollWriters = [
  // A stream's.
  ['page.js', 'slk.ownScroll(stream, (s) => { s.scrollTop = s.scrollHeight; });', 'swap: another thread or conversation opens at its newest message'],
  ['page.js', 'slk.ownScroll(stream, (s) => { s.scrollTop = top; });', 'keepScroll itself'],
  ['columns.js', 'slk.ownScroll(s, (el) => { el.scrollTop = keep ? p.top : el.scrollHeight; });', "a column's place given back as it shows again (keepPlaces), or another conversation at its newest message"],
  ['select.js', 'slk.toEnd = (s) => slk.ownScroll(s, (x) => { x.scrollTop = x.scrollHeight; });', 'G, j onto the newest message, a press on the new-messages button, or his own message sent: the column at its end, where it follows what comes in'],
  ['search.js', "slk.ownScroll(body.closest('.stream'), (s) => { s.scrollTop = 0; });", 'new search results show from their first'],
  ['views.js', 'slk.ownScroll(vstream, (s) => { s.scrollTop = top; });', 'a view opens at its top, or where he left it'],
  // Not a stream's.
  ['allkeys.js', 'slk.ownScroll(panel, (p) => { p.scrollTop = 0; });', 'the list of all keys: its own panel'],
  ['allkeys.js', "else if (e.key === 'Home') slk.ownScroll(panel, (p) => { p.scrollTop = 0; });", 'the list of all keys: its own panel'],
  ['allkeys.js', "else if (e.key === 'End') slk.ownScroll(panel, (p) => { p.scrollTop = p.scrollHeight; });", 'the list of all keys: its own panel'],
  ['forms.js', "if (opening) slk.ownScroll(slot.querySelector('.form-body'), (b) => { b.scrollTop = 0; });", "an app's form: its own body"],
  ['forms.js', "slk.ownScroll(slot.querySelector('.form-body'), (b) => { b.scrollTop = 0; });", "an app's form: its own body"],
  ['folddialog.js', "slk.ownScroll($('.fd-body'), (b) => { b.scrollTop = 0; });", 'the rule dialog: its own body, at its top as it opens'],
  ['foldall.js', 'const toTop = () => slk.ownScroll(list, (l) => { l.scrollTop = 0; });', 'All rules: its own list, at its top as it opens and when the words in its field change what it lists'],
  ['pinned.js', 'if (list) slk.ownScroll(list, (l) => { l.scrollTop = listTop; });', "the pinned sidebar's list: the place it had, given back after slk draws it again"],
  ['pinned.js', 'if (shelf) slk.ownScroll(shelf, (l) => { l.scrollTop = shelfTop; });', "the pinned sidebar's open shelf: the same"],
  ['pinned.js', 'if (r.top < b.top + pad) slk.ownScroll(box, (x) => { x.scrollTop -= b.top + pad - r.top; });', "the pinned sidebar: the smallest scroll that shows the row the keyboard or an open went to, clear of the fade at the list's edge"],
  ['pinned.js', 'else if (r.bottom > b.bottom - pad) slk.ownScroll(box, (x) => { x.scrollTop += r.bottom - b.bottom + pad; });', 'the pinned sidebar: the same'],
  ['pinned.js', 'if (it === items[0]) slk.ownScroll(box, (x) => { x.scrollTop = 0; });', "a sidebar menu taller than the window, or its list of groups: its top, with its label, while the keyboard is on its first item"],
  ['pinned.js', 'else if (it === items.at(-1)) slk.ownScroll(box, (x) => { x.scrollTop = x.scrollHeight; });', 'a sidebar menu taller than the window, or its list of groups: its end, while the keyboard is on its last item'],
  ['dragrows.js', 'if (by) slk.ownScroll(list, (l) => { l.scrollTop += by; });', "a list he drags rows of (the pinned sidebar's, the rules of Folded messages): a row held near its top or bottom edge scrolls it, a few pixels a frame"],
  ['picker.js', 'if (s) slk.ownScroll(s, (x) => { x.scrollTop = top; });', "the picker's preview: the place it had, given back when slk draws the same thread again"],
  ['richview.js', 'if (layer.scrollTop !== area.scrollTop) slk.ownScroll(layer, (l) => { l.scrollTop = area.scrollTop; });', "a box's drawn text (the layer over its textarea): where the textarea's own scroll is, which is his or the browser's"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop = endAt(t); });', "the Claude Code panel's transcript: at its newest line while he has it there, and at his G or his press on its button to the end (toEnd; endAt: at its top while his first message on its way is all it holds and fits)"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop = from; });', "the Claude Code panel's transcript: where it stood, after follow put it at its end to read where it will rest there, before anything is drawn: a glide to a new line starts from it"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop = g.from + (g.to - g.from) * (1 - (1 - p) ** 3); });', "the Claude Code panel's transcript: one frame of its glide to a new line at its end (glideStep)"],
  ['session.js', 'slk.ownScroll(talk, (t) => { const top = t.scrollTop; slk.fitToText(field, fieldRoom); t.scrollTop = atEnd && !glide ? endAt(t) : top; });', "the Claude Code panel's transcript: at its newest line, or at the line he has it at, or where its glide has it, while the box under it changes height"],
  ['session.js', 'slk.ownScroll(field, (f) => { f.scrollTop = showEnd ? f.scrollHeight : inside; });', "the Claude Code panel's box: its own text where he has it, or its end after he wrote at the end, while the box changes height"],
  ['session.js', 'if (noMotion.matches || folding.size || (glide && by > 0) || slk.hisScrollOn(talk)) return slk.ownScroll(talk, (t) => { t.scrollTop += by; });', "the Claude Code panel's transcript: his k or j in one step (stepBy: with reduced motion set, while a turn's work folds, a j during a line's glide, and while a scroll of his may be on its way)"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop = strideAt(s, now); });', "the Claude Code panel's transcript: one frame of a step of his k or j (strideStep)"],
  ['session.js', 'if (above() > 0) slk.ownScroll(talk, (t) => { t.scrollTop -= above(); });', "the Claude Code panel's transcript: his r, click or o on a line of background work, its first line at the view's top when what it opened is taller than the view"],
  ['session.js', 'if (talk.scrollTop !== at) slk.ownScroll(talk, (t) => { t.scrollTop = at; });', "the Claude Code panel's transcript: where it was, after the page shut a turn's fold and opened it again to measure it, before anything is drawn"],
  ['session.js', 'if (by) slk.ownScroll(talk, (t) => { t.scrollTop += by; });', "the Claude Code panel's transcript, scrolled above its end: by what a turn's fold above his view lost or gained, so the line at the view's top stays where it is"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop -= above; });', "the Claude Code panel's transcript at its end: short of the end by the few pixels, within what still counts as its end, that make the line at its top edge whole (trimTop)"],
  ['settings.js', 'if (el === all[0]) slk.ownScroll(body, (b) => { b.scrollTop = 0; });', "Settings: its own sheet, at its top with the cursor on its first row"],
  ['settings.js', 'else if (el === all.at(-1)) slk.ownScroll(body, (b) => { b.scrollTop = b.scrollHeight; });', "Settings: its own sheet, at its true end with the cursor on its last row"],
];
const keepCallers = [
  ['page.js', 'slk.keepScroll(s, s.scrollHeight);', 'keepPlace: a stream at its newest message stays at the bottom of all it shows, after the layers hung in it are placed'],
  ['page.js', 'if (Math.abs(by) >= 1) slk.keepScroll(s, s.scrollTop + by);', 'keepPlace: the content above the anchor grew or shrank by by'],
  ['page.js', 'slk.keepScroll(s, atBottom ? s.scrollHeight : from + height - s.clientHeight);', "a stream's box grew or shrank: its bottom edge stays"],
  ['target.js', 'if (by) slk.keepScroll(stream, stream.scrollTop + by);', 'placeLayer: the smallest scroll that shows the layer his act opened'],
  ['more.js', 'if (s) slk.keepScroll(s, s.scrollTop);', 'More closed: the top the browser pulled back into range is the page\'s'],
  ['react.js', 'if (stream && !host) slk.keepScroll(stream, stream.scrollTop);', 'the emoji picker closed: the same'],
  ['plans.js', 'if (s) slk.keepScroll(s, s.scrollTop + at.getBoundingClientRect().top - y);', "a fold turned (a click on a container's header, z): the header pressed, or the message z is on, stays where it stood, in a stream at its end too"],
  ['foldrules.js', 'if (to?.getClientRects().length) slk.keepScroll(s, s.scrollTop + to.getBoundingClientRect().top - y);', "a folded message or a run of them turned (z, its chevron, V, the header's button): the row turned, or the row that stands for the cursor's now, stays where it stood, in a stream at its end too"],
  ['foldrules.js', 'slk.keepScroll(s, s.scrollTop + el.getBoundingClientRect().top - y);', "the rules changed what folds (one turned off in More, its Undo): the row the cursor is on stays where it stood, in a stream at its end too"],
  ['threadstate.js', 'if (top < 12) slk.keepScroll(stream, stream.scrollTop + top - 12);', "a pinned thread opened at its newest message: the smallest scroll that shows its New line, only while the stream is at its end"],
  ['page.js', "slk.keepScroll(s, want === 'end' ? s.scrollHeight : want);", 'givePlacesBack: a batch of parts and marks ends with each stream where it was, or at its end, where the browser pulled it back into range in the middle of the batch'],
];
// scrollWrite is a write of a scroll place: =, any op=, ++ or --, after it
// or before. scrollCall is that, or a call that scrolls, optional
// (el.focus?.()) or not.
const scrollWrite = (place) => `\\.${place}\\s*(\\+\\+|--|(\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?|[-+*/%&|^])?=(?!=))|(\\+\\+|--)\\s*[\\w$.?\\[\\]]*\\.${place}\\b`;
const topWrite = new RegExp(scrollWrite('scrollTop'));
export const writes = named(sitesOf(topWrite), scrollWriters);
check(`every write of a scrollTop is a named writer (${scrollWriters.length}: ${scrollWriters.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, !writes.unnamed.length && !writes.stale.length, writes);
// Every scroll the page makes itself goes through slk.ownScroll (page.js),
// which notes by how much it moved each scroller, so the scroll event
// (scrolledBy) takes the page's part out before it asks whether the rest
// is his: a scroll call around it would count as his while his wheel, key
// or held press is there. A focus that does not scroll says so.
// A call with no object before it is the window's (the scripts are
// classic), so scroll, scrollTo and scrollBy count bare too; the one bare
// call is ownScroll's own of the scroll it is given.
const scrollCall = new RegExp(`\\.(scrollIntoView(IfNeeded)?|scrollBy|scrollTo|scroll|focus)(\\?\\.)?\\(|${scrollWrite('scroll(Top|Left)')}|(^|[^\\w$.])scroll(To|By)?(\\?\\.)?\\(`);
check('the rule below finds a scroll each way it is written, and no read of a scroll place',
  ['a.scrollIntoView(b)', 'a.scrollIntoView?.(b)', 'a?.scrollTo?.(0, 1)', 'a.scrollBy(b)', 'a.scroll(0, 1)', 'scrollTo(0, 1)', 'a.focus()', 'back.focus?.();', 'a.scrollTop = 1', 'a.scrollTop += 1', 'a.scrollLeft -= 1', 'a.scrollTop ||= 1', 'a.scrollTop++', 'a.scrollTop--', '++a.b.scrollTop', '--a[0].scrollLeft'].every((l) => scrollCall.test(l))
  && !['if (a.scrollTop === b)', 'a.scrollTop == b', 'a.scrollTop >= b', 'a.scrollTop <= b', 'a.scrollTop !== b', 'a.scrollTop + 1', 'const b = a.scrollTop;', 'i++, a.scrollTop', 'slk.keepScroll(s, b)', 'onscroll(b)'].some((l) => scrollCall.test(l)), '');
const ownScrollCall = ['page.js', 'scroll(el);'];
const isOwnScrollCall = ([f, l]) => f === ownScrollCall[0] && l === ownScrollCall[1];
const ownScrollCalls = sitesOf(scrollCall).filter(isOwnScrollCall).length;
rule('every scroll the page makes goes through slk.ownScroll (page.js), and a focus outside it says preventScroll: true',
  [...sitesOf(scrollCall).filter(([f, l]) => !isOwnScrollCall([f, l]) && !/slk\.ownScroll\(/.test(l) && !/\.focus\(\{ preventScroll: true \}\)/.test(l)).map(([f, l]) => `${f}: ${l}`),
    ...(ownScrollCalls === 1 ? [] : [`${ownScrollCalls} lines "${ownScrollCall[1]}" in ${ownScrollCall[0]}, where ownScroll's own call is the one`])]);
rule('no script goes to a fragment (a write of location.hash, or a location with a #)', find(/location\.hash\s*=(?!=)|location(\.href)?\s*=(?!=)[^;]*#|location\.(assign|replace)\([^)]*#/));
export const keeps = named(sitesOf(/slk\.keepScroll\(/), keepCallers);
// The keep's anchor (anchorOf) is known by the message's name: a swap
// takes the marks' classes off (slk.marksOff) while it keeps the place,
// so anchorOf tests no class.
const anchorAt = pj.findIndex((l) => l.startsWith('const anchorOf = (s, at) => {'));
const anchorEnd = pj.findIndex((l, i) => i > anchorAt && l === '};');
rule("the keep's anchor (anchorOf) is known by the message's name: it tests no class, which a swap's marksOff takes off",
  anchorAt < 0 || anchorEnd < 0 ? ['page.js: no anchorOf'] : pj.slice(anchorAt, anchorEnd).map((l, k) => [anchorAt + k, l]).filter(([, l]) => /classList|className|\.matches\(|\.closest\(|querySelector(All)?\([^)]*\.(?!stream-in')[a-z]/.test(l)).map(([k, l]) => `page.js:${k + 1}: ${l.trim()}`));
check(`every call of slk.keepScroll is a named caller (${keepCallers.length}: ${keepCallers.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, !keeps.unnamed.length && !keeps.stale.length, keeps);
