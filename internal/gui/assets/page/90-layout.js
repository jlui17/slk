// ---------- Layout ----------

// The channel list's slot and the second column's take no space until a
// part fills them (page.css). Ctrl+B hides the list, as in slk.
const frameEl = document.getElementById('frame');
const list = document.getElementById('list');
// Ctrl+B is named for the part it acts on now, in All keys and in the
// list of actions: the sidebar of threads or the channel list.
const ctrlBActsOn = () => (slk.sidebarOnCtrlB?.() ? 'sidebar' : 'channel list');
slk.key('Ctrl+B', () => {
  if (slk.toggleSidebar?.()) return; // the pinned sidebar, in the t3 look's thread view (resize.js)
  if (list.childElementCount) frameEl.classList.toggle('list-hidden');
  // The keyboard leaves a list that hides, by the key and by its row in
  // the list of actions alike.
  if (frameEl.classList.contains('list-hidden')) slk.list?.leave();
}, {
  get label() {
    return `Show or hide the ${ctrlBActsOn()}`;
  },
  inActions: () => `${(slk.sidebarOnCtrlB?.() ? slk.sidebarClosed() : frameEl.classList.contains('list-hidden')) ? 'Show' : 'Hide'} the ${ctrlBActsOn()}`,
  group: 'Move',
});
addEventListener('resize', () => slk.keyline());
// The sidebar's edge is the line's start: a drag of it, its keys and its
// closing change the line's room as a resize of the window does
// (resize.js, slk.onWidths).
(slk.onWidths ||= []).push(() => slk.keyline());
for (const [cls, query] of [['wide', `(min-width: ${slk.layout.besideFrom}px)`], ['narrow', `(max-width: ${slk.layout.listNarrowUnder - 1}px)`]]) {
  const mq = matchMedia(query);
  const fit = () => frameEl.classList.toggle(cls, mq.matches);
  mq.addEventListener('change', fit);
  fit();
}

// The event stream starts once every script has registered its parts.
document.addEventListener('DOMContentLoaded', () => {
  slk.keyline();
  const events = new EventSource('events');
  slk.watchStream(events); // stream.js: the notice that slk stopped
  // A reconnect to a slk that started again names another slk, at
  // whatever number: the page asks from its own, and slk answers with a
  // snapshot.
  events.addEventListener('commit', (e) => {
    const last = JSON.parse(e.data);
    told = last.version;
    toldProcess = last.process;
    pull();
  });
});
