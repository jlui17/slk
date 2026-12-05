// The page follows slk: every event says the thread changed, and the page
// fetches it and swaps in the parts that differ, so images already loaded
// stay put. It keeps the reader's place, and stays at the newest message
// only when the reader was already there. Another thread opens at its
// newest message, as Slack's thread pane does: slk often shows a thread's
// parent before its replies arrive, so opening at the top would hold only
// until the replies came.
const thread = document.getElementById('thread');
let fetching = false;
let again = false;

async function refresh() {
  if (fetching) {
    again = true;
    return;
  }
  fetching = true;
  try {
    do {
      again = false;
      const res = await fetch('thread', { cache: 'no-store' });
      if (res.ok) swap(await res.text());
    } while (again);
  } finally {
    fetching = false;
  }
}

function swap(html) {
  const root = document.scrollingElement;
  const atBottom = root.scrollTop + root.clientHeight >= root.scrollHeight - 4;
  const before = document.getElementById('head')?.dataset.thread;
  const next = document.createElement('main');
  next.innerHTML = html;
  const shown = new Map([...thread.children].map((el) => [el.id, el]));
  thread.replaceChildren(...[...next.children].map((el) => {
    const old = shown.get(el.id);
    return old && old.isEqualNode(el) ? old : el;
  }));
  const head = document.getElementById('head');
  document.title = head?.dataset.title || 'slk';
  if (atBottom || head?.dataset.thread !== before) root.scrollTop = root.scrollHeight;
}

new EventSource('events').onmessage = refresh;
