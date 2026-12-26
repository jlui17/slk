// The agent's state on a thread: slk knows the agent in some threads
// (the thread it tracks, and those where an assistant says it is
// composing), and the agents part names each with its state. The page
// marks each such thread with a pill on the replies line under its
// first message in the channel, and the open thread with a strip over
// its messages: working, waits for you, or done (the pinned row's words,
// internal/pinned/words.go). The strip offers
// Reply, which puts the keyboard in the thread's box; it has no Approve
// or Deny, which slk cannot do.
(() => {
  const words = { working: 'Working', waits: 'Waits for you', finished: 'Done' };
  const shapes = {
    working: '<circle cx="8" cy="8" r="3.5" class="fill"/>',
    waits: '<path d="M6 4v8M10 4v8"/>',
    finished: '<path d="m3.5 8.5 3 3 6-7"/>',
  };
  let team = '';
  let agents = new Map(); // "<channel>/<thread>" -> the part's data for it

  slk.part('agents', (html) => {
    const root = html.firstElementChild;
    team = root?.dataset.team || '';
    agents = new Map([...(root?.children || [])].map((el) => [el.dataset.thread, { ...el.dataset }]));
  });

  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  // pinned says the thread "<channel>/<thread>" is pinned here: the
  // pinned sidebar (pinned.js) has its row. In the t3 look its pill and
  // strip are not drawn (agents.css): the row's word and the sentence
  // under the thread's header say its state (threadstate.js).
  const pinned = (key) => document.querySelector('#pinned > .pn')?.dataset.team === team
    && [...document.querySelectorAll('#pinned .pn-row:not([data-unpinned])')].some((r) => r.dataset.key === key);
  function state(a) {
    const s = make('span', 'agent-state');
    s.dataset.state = a.state;
    s.innerHTML = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${shapes[a.state] || ''}</svg>`;
    s.append(words[a.state] || a.state);
    return s;
  }

  // The strip sits between the thread's header and its messages.
  const strip = make('div', 'agent-strip');
  strip.hidden = true;
  document.getElementById('head').after(strip);

  function drawStrip() {
    const d = thread.firstElementChild?.dataset;
    const a = d && d.team === team ? agents.get(d.thread) : null;
    if (!a) {
      strip.hidden = true;
      strip.replaceChildren();
      return;
    }
    if (strip.dataset.drawn === JSON.stringify(a)) {
      strip.toggleAttribute('data-pinned', pinned(d.thread));
      strip.hidden = false;
      return;
    }
    strip.toggleAttribute('data-pinned', pinned(d.thread));
    strip.dataset.drawn = JSON.stringify(a);
    const box = make('div', 'agent-box');
    box.dataset.state = a.state;
    box.append(state(a));
    for (const [cls, text] of [['agent-name', a.agent], ['agent-title', a.title], ['agent-status', a.status]]) {
      if (text) box.append(Object.assign(make('span', cls), { textContent: text }));
    }
    const reply = make('button', 'btn agent-reply');
    reply.type = 'button';
    reply.innerHTML = 'Reply <kbd>i</kbd>';
    reply.addEventListener('click', () => {
      if (!document.getElementById('compose').hidden) slk.cursor(document.getElementById('box'));
    });
    box.append(reply);
    strip.replaceChildren(box);
    strip.hidden = false;
  }

  slk.marks.push({
    clear() {
      for (const el of document.querySelectorAll('.agent-pill')) el.remove();
    },
    apply() {
      const d = channel.firstElementChild?.dataset;
      if (d && d.team === team) {
        const conv = (d.thread || '').split('/')[0];
        for (const [key, a] of agents) {
          const [ch, ts] = key.split('/');
          const line = ch === conv && document.getElementById(`c-${ts}`)?.querySelector('.body > .replies');
          if (!line) continue;
          const pill = make('span', 'agent-pill');
          pill.toggleAttribute('data-pinned', pinned(key));
          pill.append(state(a));
          if (a.title) pill.append(Object.assign(make('span', 'agent-title'), { textContent: a.title }));
          line.append(pill);
        }
      }
      drawStrip();
    },
  });
})();
