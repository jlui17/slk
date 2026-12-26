// The outcomes part: where each action the page sent stands. Each goes
// to the code that sent it.
let outcomes = [];
// Whether slk served the part: an emptied one (slk empties every part
// when the last page stops reading, until it feeds a page again) names
// nothing and says nothing about what slk keeps (settleLost).
let outcomesServed = false;
slk.part('outcomes', (html) => {
  outcomesServed = !!html.firstElementChild;
  const was = new Map(outcomes.map((o) => [o.id, o.state]));
  outcomes = [...(html.firstElementChild?.children || [])].map((el) => ({ id: el.dataset.id, state: el.dataset.state, reason: el.textContent, copied: el.dataset.copied || '', blocks: el.dataset.blocks === '1', made: el.dataset.made || '' }));
  slk.settleAll();
  const c = choice.chosen();
  const r = c?.waiting && outcomes.find((o) => o.id === c.waiting);
  if (r) settles(r);
  // slk let go of the request the keys wait for (it keeps only its last
  // outcomes) before the page heard how it ended: W5 takes it as failed,
  // and no sender says so (watchTyping).
  // An emptied part says nothing about what slk keeps (outcomesServed).
  else if (c?.waiting && was.has(c.waiting) && outcomesServed) refusing = { id: c.waiting, state: 'failed', reason: 'slk did not say how your request ended.', unsaid: true };
});
// postedAlone is the types slk lets the page post with no act of the
// reader's behind it (slk.post).
const postedAlone = new Set((document.querySelector('meta[name="posted-alone"]')?.content || '').split(/\s+/).filter(Boolean));
// movers is the types slk marks as moving the keys (another conversation,
// a thread, a view, a layer it opens on its answer): sent by the reader,
// the keys wait for slk's answer (chosen).
const movers = new Set((document.querySelector('meta[name="moves"]')?.content || '').split(/\s+/).filter(Boolean));
// slashText is slk's test for a slash command, which a send or a reply
// runs instead of posting (parseSlashCommand, internal/ui/slash_command.go):
// "/", one or more of A-Z a-z 0-9 _ -, then the end or a space as Go's
// unicode.IsSpace has it. wire.mjs checks it against slk's cases.
const slashText = /^\/[A-Za-z0-9_-]+(?:$|[\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000])/;
// movesPlace says whether slk marks the request a as one that may move its
// place: by its type (movers), or a send or a reply whose text is a slash
// command (/open, /join, /msg, /dm and an app's command switch or open a
// form in the send's own commit).
const movesPlace = (a) => movers.has(a.type) || ((a.type === 'send' || a.type === 'reply') && slashText.test(a.text || ''));
slk.movesPlace = movesPlace;

slk.settleAll = function settleAll() {
  for (const o of outcomes) {
    const settle = this.tracked.get(o.id);
    if (!settle) continue;
    if (o.state !== 'pending') this.tracked.delete(o.id);
    settle(o.state, o.reason, o.copied, false, o.blocks, o.made);
  }
};

// trackedUnder is, for each tracked request, the slk it was tracked under
// (its process, '' before the first commit) and whether the outcomes part
// has named it.
const trackedUnder = new Map();
// settleLost settles as failed each tracked request slk will never name
// again, once a commit's parts are applied (process is that commit's
// slk): one the outcomes part named and no longer does (slk keeps only
// its last outcomes), and one tracked under another slk than this
// commit's (slk started again, and its outcomes went with it). Its sender
// hears it as a failure marked lost, so nothing waits for it for good (a
// box that stays read-only, an edit that never opens). The words say it
// may have gone through, as a send slk did not answer does (box.js): the
// page does not know, and a sender that says "Not sent" of a failure
// does not say it of this one. One slk has not named yet waits on: slk may not have
// taken it from its queue. So does every request while the outcomes part
// is emptied (outcomesServed): slk still has them, and names them again
// when it feeds the page; giving a reply back to the box then would
// invite sending it twice. The request the keys wait for ends with it
// (watchTyping, W5).
// neverNamed is the types slk names no outcome for (quiet in pageActions,
// internal/ui/threadpage_actions_fork.go; tools/pagetest/static.mjs holds
// the list to Go's): a tracked one is never judged lost.
// onceTypes is the types slk refuses a second identical one of while the
// first waits for Slack (internal/ui/threadpage_samechange_fork.go): its
// rows that can wait for Slack (settle) and are not marked again. Those
// alone the page holds back (pending.js). Every other type slk takes
// again: a second reply or send of the same words, a reaction taken back
// off and a file attached twice are what the reader meant, and what slk
// does in its own step (a conversation opened, a thread closed) it does
// again, as a double click on a list's row asks.
const onceTypes = new Set(['jump', 'edit', 'delete', 'press', 'copy', 'open-link-in', 'forward', 'remove-preview', 'activity-read', 'drafts-delete', 'mark-unread', 'star', 'show-pane', 'presence', 'form-submit', 'shortcut-list', 'apphome-press']);
const neverNamed = new Set(['draft', 'complete-list', 'inbox-fetch', 'preview-thread', 'hidden-list', 'presence-open', 'draft-preview', 'fold-rule-preview']);
const lostWords = 'slk did not say how this ended. It may have gone through: check before you do it again.';
const restartWords = 'slk started again before it said how this ended. It may have gone through: check before you do it again.';
function settleLost(process) {
  for (const [id, u] of trackedUnder) {
    const settle = slk.tracked.get(id);
    if (!settle) {
      trackedUnder.delete(id);
      continue;
    }
    const restarted = !!u.process && !!process && u.process !== process;
    const named = !restarted && outcomes.some((o) => o.id === id);
    if (named || (!restarted && (!u.named || !outcomesServed))) {
      u.named ||= named;
      continue;
    }
    trackedUnder.delete(id);
    slk.tracked.delete(id);
    const reason = restarted ? restartWords : lostWords;
    if (choice.chosen()?.waiting === id) refusing = { id, state: 'failed', reason };
    settle('failed', reason, '', true);
  }
}

