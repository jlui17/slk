// The order of the Direct Messages: the control on the section's header
// (listsort.go) says the order slk's sidebar is in, and a click asks slk
// for the other one, as the control on the sidebar's header does. The
// word changes when slk's list does, so both show the one order. A
// refusal says why under the list, where list.js says its own.
(() => {
  const listSlot = document.getElementById('list');

  listSlot.addEventListener('click', async (e) => {
    const btn = e.target.closest('.lsort');
    if (!btn || btn.hasAttribute('aria-busy')) return;
    e.stopPropagation();
    const note = listSlot.querySelector('.ls-note');
    const say = (kind, text) => {
      btn.removeAttribute('aria-busy');
      if (!note) return;
      note.dataset.kind = kind;
      note.textContent = text;
    };
    say('', '');
    btn.setAttribute('aria-busy', 'true');
    const id = newID();
    const team = listSlot.querySelector('.ls')?.dataset.team || '';
    const res = await slk.post({
      type: 'dm-order', id, team, channel: '', thread: '', message: '', recent: btn.dataset.sort !== 'recent',
    });
    if (res?.status !== 202) {
      say('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'refused' || state === 'failed') say(state, reason);
      else if (state === 'done') btn.removeAttribute('aria-busy');
    });
  });
})();
