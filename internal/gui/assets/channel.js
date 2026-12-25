// The channel: the conversation slk shows, in the column left of the
// thread's (columns.js says which show). Its header names the
// conversation and its topic; its messages are the newest slk holds, as
// many as slk's window for the page takes, with more coming in above as
// the reader scrolls to the top; its box sends to the conversation.
const chanHead = document.getElementById('chan-head');
const chanStream = document.getElementById('chan-stream');
const channel = document.getElementById('channel');

// As the thread's header (page.js, headSent): drawn again when slk's
// HTML for it is another than slk last gave.
let chanHeadSent = '';
slk.part('channel-head', (html) => {
  const sent = html.firstElementChild?.outerHTML || '';
  if (sent !== chanHeadSent) slk.drawHead(chanHead, html);
  chanHeadSent = sent;
});

// askedOlder: the page asked slk for older messages and has not had the
// channel since, or the reader has not left the top since. askedNewest:
// the page asked slk for the newest only and has not had the channel
// since.
let askedOlder = false;
let askedNewest = false;
slk.part('channel', (html) => {
  slk.swap(channel, chanStream, html, 'c-');
  askedOlder = false;
  askedNewest = false;
});

// chanTarget is the conversation the column shows, as an action names
// it: no thread.
function chanTarget(msg) {
  const root = channel.firstElementChild?.dataset || {};
  const [ch] = (root.thread || '/').split('/');
  return { team: root.team || '', channel: ch, thread: '', message: msg?.ts || '' };
}

// The reader scrolling up near the top of the column asks for older
// messages: slk widens its window, or loads older ones from Slack as its
// own scroll up does. Only the reader asks: a scroll down, as when a new
// message comes in at the bottom, asks nothing, nor does the column
// hiding, nor the page keeping the reader's place as the box grows and
// shrinks (slk.keepScroll), nor the column shrinking under a reader at its
// newest message (a question closing under the last one): the browser
// pulls the scroll up to keep it in range, and a scroll up that ends at
// the bottom is never the reader's. Nor does the column getting taller
// and a little shorter again at once under that reader (the box closing
// as a hold's banner comes in): the scroll the browser pulled up is then
// short of the bottom when its event comes, before the page has kept the
// place (slk.heightDue). A column too short to scroll asks on a wheel up.
function older() {
  if (askedOlder || !channel.firstElementChild?.dataset.more) return;
  askedOlder = true;
  slk.post({ type: 'older', id: newID(), ...chanTarget() });
}
// The reader back at the newest message after older ones came in: slk
// puts the window back to the newest, so a change renders as few as at
// first.
function newest() {
  if (askedNewest || !channel.firstElementChild?.dataset.wide) return;
  askedNewest = true;
  slk.post({ type: 'newest', id: newID(), ...chanTarget() });
}
let lastTop = 0;
chanStream.addEventListener('scroll', () => {
  const top = chanStream.scrollTop;
  const atBottom = top + chanStream.clientHeight >= chanStream.scrollHeight - 1;
  if (top > 400) askedOlder = false;
  else if (top < 200 && top < lastTop && chanStream.clientHeight && !atBottom && !slk.heightDue(chanStream) && !slk.pageScrolled(chanStream)) older();
  if (chanStream.clientHeight && top + chanStream.clientHeight >= chanStream.scrollHeight - 4) newest();
  lastTop = top;
});
chanStream.addEventListener('wheel', (e) => {
  if (e.deltaY < 0 && chanStream.scrollTop === 0) older();
});

// The channel's message box: the thread's box copied, run by the same
// code (box.js), sending to the conversation.
const chanDock = compose.cloneNode(true);
for (const el of [chanDock, ...chanDock.querySelectorAll('[id]')]) el.removeAttribute('id');
chanDock.querySelector('.decor').remove(); // a theme's decoration hangs on the thread's box alone (themes.js)
chanDock.querySelector('.drafttag')?.remove(); // the thread box's own tag; makeBox adds the channel box's
chanDock.querySelector('.box-said')?.remove(); // and its line over the box
chanDock.hidden = true;
document.querySelector('#col-chan .colbody').append(chanDock);
const chanArea = chanDock.querySelector('textarea');
const chanBox = makeBox(chanDock, { part: 'channel-box', type: 'send', also: false, what: 'message', where: 'conversation' });

// Write: i in the channel puts the cursor in its box, as i does in slk.
slk.action({
  name: 'write',
  label: 'Write',
  key: 'i',
  order: 20,
  group: 'Write',
  applies: (msg) => slk.where(msg) === 'channel' && chanBox.ready(),
  run: () => slk.cursor(chanArea),
});

// Open thread: Enter on a channel message, its button, or a click on its
// replies line opens its thread in slk, as Enter does in slk; the page
// shows it when slk does.
const openThread = { name: 'open-thread', label: 'Open the thread of', what: '↵ or the replies line' };
slk.action({
  name: 'open-thread',
  label: 'Open thread',
  key: 'Enter',
  keyLabel: '↵',
  order: 15,
  group: 'On the selected message',
  icon: '<path d="M6.5 4 2.5 8l4 4M3 8h6.5a4 4 0 0 1 4 4v.5"/>',
  applies: (msg) => !!msg && slk.where(msg) === 'channel' && !msg.pending,
  run: (msg) => slk.act(openThread, msg),
});
channel.addEventListener('click', (e) => {
  const line = e.target.closest('.replies');
  const msg = line && slk.message(line.closest('article.msg'));
  if (msg) slk.act(openThread, msg);
});
