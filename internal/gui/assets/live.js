// What is happening now, as slk's terminal says it above its boxes: in
// the conversation, who is typing and which apps are working ("Ada is
// typing..."); in the thread, each app's status on it ("Atlas is
// thinking..."). Each line sits just above its column's box, over the
// fade the messages already have there, so it comes and goes without
// moving anything. A line names the conversation or thread it is for,
// and shows only over that one.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // lines is each line from the live part, by the place it is for.
  let lines = new Map();
  slk.part('live', (html) => {
    lines = new Map([...(html.firstElementChild?.children || [])].map((p) => [p.dataset.place, p.textContent]));
  });

  // Each column's line: the stream it shows and the box it sits above.
  const cols = [
    { stream: document.getElementById('thread'), dock: document.getElementById('compose') },
    { stream: document.getElementById('channel'), dock: document.querySelector('#col-chan .dock') },
  ].filter((c) => c.stream && c.dock);
  for (const c of cols) {
    c.line = document.createElement('p');
    c.line.className = 'live-line';
    c.line.setAttribute('role', 'status');
    c.text = document.createElement('span');
    c.line.append(c.text);
    c.dock.append(c.line);
  }

  // The lines follow every batch of parts: the live part, and the
  // conversation or thread a column shows.
  slk.marks.push({
    clear() {},
    apply() {
      for (const c of cols) {
        const root = c.stream.firstElementChild;
        const text = (root?.dataset.thread && lines.get(slk.place(root))) || '';
        if (c.text.textContent !== text) c.text.textContent = text;
        c.line.hidden = text === '';
        c.stream.parentElement.classList.toggle('has-live-line', text !== ''); // where the stream's fade ends (toend.css)
      }
    },
  });
})();
