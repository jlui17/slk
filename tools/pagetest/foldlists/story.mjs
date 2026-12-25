// The stub's slk for the checks of the two lists of rules (foldlist.mjs,
// foldall.mjs): the lists' story as slk draws it (internal/gui,
// TestFoldListFixtures), and each request answered as slk answers it
// (threadpage_foldpage_fork.go): a rule it does not keep is refused, a
// rule turned the way it stands is said again with no Undo, a rule moved
// stands right before the rule the request names. Every person, channel
// and word is invented.
import fs from 'node:fs';
import { stub, fixture, esc } from '../lib.mjs';

const read = (dir, n) => fs.readFileSync(fixture(dir, `${n}.html`), 'utf8');
const unesc = (s) => s.replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The story's four rules, and the letter a thread's fixture names each by.
export const REVIEW = '3f9a1c2e';
export const DEPLOY = '7b20d4a1';
export const CHECKS = 'c41e88d0';
export const STANDUP = '9d02b7f3';
const LETTERS = [[REVIEW, 'R'], [DEPLOY, 'D'], [CHECKS, 'C'], [STANDUP, 'S']];
export const HARBOR = 'T0HARBOR';

// rulesOf is the rows of a rules part: each rule's id, name, whether it
// is on, how far it reaches, the rule itself, and its row as drawn.
const rulesOf = (part) => [...read('foldlist', part).matchAll(/<div class="fr" data-id="([^"]*)" data-name="([^"]*)"( data-on="1")? .*?data-reach="([^"]*)".*?data-rule="([^"]*)">.*?<\/div>/g)]
  .map((m) => ({ id: m[1], name: unesc(m[2]), on: !!m[3], reach: unesc(m[4]), rule: JSON.parse(unesc(m[5])), html: m[0] }));
const drawn = (r) => r.html.replace(' data-on="1"', '').replace(' data-conversation', `${r.on ? ' data-on="1"' : ''} data-conversation`).replace(/&#34;on&#34;:(true|false)/, `&#34;on&#34;:${r.on}`);

// SPARE is a rule slk drew that no scene of the story's thread has: a
// new rule saved under its name is kept as it ("Tide table", a rule for
// #dock-scheduler that folds nothing in the story's thread).
const SPARE = rulesOf('rules-nine').find((r) => r.name === 'Tide table');

// The scenes: the thread slk shows, its header, and the rules of the
// workspace. The story's thread is drawn by the rules as they stand
// (thread-RDC_S.html: R, D and C on, S off). The others are drawn once,
// and a change to a rule there leaves the thread as it was drawn; the
// long names' thread has one more drawing, with its first rule off
// (off: that rule's id and the drawing).
const SCENES = {
  story: { head: 'head', state: 'thread-state', rules: 'rules-4' },
  all: { head: 'head', state: 'thread-state', rules: 'rules-31' },
  one: { head: 'head', state: 'thread-state', rules: 'rules-4', only: [REVIEW] },
  none: { head: 'head', state: 'thread-state', rules: 'rules-4', only: [] },
  nine: { head: 'head-nine', state: 'thread-state-nine', rules: 'rules-nine', thread: 'thread-nine' },
  long: { head: 'head-long', state: 'thread-state-long', rules: 'rules-long', thread: 'thread-long', off: ['7c000000', 'thread-long-off'] },
};

// story starts a stub that shows scene. What it gives back: s (the
// stub), model (what the stub's slk keeps), show(scene) to have slk show
// another scene (the page is then loaded again by the caller),
// sent(type), the requests of one type so far, and hold() and release():
// from hold() on slk takes no request until release(), which takes the
// held ones in their order (a slow slk); and rename(id, name).
export async function story(scene = 'story') {
  const model = {
    team: HARBOR,
    scene: null, // the scene's row of SCENES
    rules: [], // the workspace's rules, in the reader's order
    arrived: false, // one more review update has come in
    undo: [], // the changes an Undo takes back, the newest last: { n, was, said }
    changes: 0,
    more: null,
    preview: '',
    outcomes: [],
  };
  const show = (name) => {
    const sc = SCENES[name];
    Object.assign(model, { scene: sc, rules: rulesOf(sc.rules).filter((r) => !sc.only || sc.only.includes(r.id)), arrived: false, undo: [] });
  };
  show(scene);
  const open = () => read('foldlist', model.scene.state).match(/data-thread="([^"]*)"/)[1];
  // thread is the thread as slk draws it under the rules as they stand.
  const thread = () => {
    if (model.scene.thread) {
      const [id, off] = model.scene.off || [];
      return read('foldlist', id && model.rules.some((r) => r.id === id && !r.on) ? off : model.scene.thread);
    }
    const letters = (on) => LETTERS.filter(([id]) => model.rules.some((r) => r.id === id && r.on === on)).map(([, l]) => l).join('');
    const key = `${letters(true)}_${letters(false)}`;
    return read('foldlist', `thread-${key === '_' ? 'none' : key}${model.arrived ? '-arrived' : ''}`);
  };
  const parts = {
    head: () => read('foldlist', model.scene.head),
    thread,
    'thread-state': () => read('foldlist', model.scene.state),
    box: () => `<div data-team="${HARBOR}" data-thread="${open()}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #dock-scheduler"></div>`,
    'fold-rules': () => `<div class="frs" data-team="${model.team}">${model.rules.map(drawn).join('')}</div>`,
    'fold-rule-preview': () => model.preview,
    more: () => (model.more ? `<div data-id="${esc(model.more.id)}" data-message="${esc(model.more.ts)}" data-pieces="" data-tab="true" data-pane="true" data-own="false"><ul class="pieces"></ul><ul class="links"></ul><ul class="reacted"></ul><ul class="previews"></ul></div>` : ''),
    outcomes: () => '<div>' + model.outcomes.map(([id, st, why, made]) => `<i data-id="${esc(id)}" data-state="${st}"${made ? ` data-made="${esc(JSON.stringify(made))}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>',
  };
  // folded is how many messages the rule id folds in the thread shown.
  const folded = (id) => [...thread().matchAll(/<article [^>]*>/g)].filter((m) => m[0].includes(`data-fold-rule="${id}"`) && !m[0].includes('data-fold-kept')).length;
  function slkTakes(b) {
    const settle = (st, why = '', made = null) => model.outcomes.push([b.id, st, why, made]);
    const was = model.rules.map((r) => ({ ...r }));
    // changed keeps the change as the one an Undo takes back next, and
    // answers it with what slk says and the number its Undo names.
    const changed = (said, rule) => {
      thread(); // a state of the story's rules with no drawing throws here
      model.undo.push({ n: ++model.changes, was, said });
      if (model.undo.length > 16) model.undo.shift();
      settle('done', '', { said, undo: model.changes, ...(rule ? { rule } : {}) });
      s.push('thread', 'fold-rules', 'outcomes', { by: b.id });
    };
    const at = model.rules.findIndex((r) => r.id === b.rule_id);
    const gone = () => {
      settle('refused', `slk keeps no rule with the id "${b.rule_id}" here.`, { field: 'id' });
      s.push('outcomes', { by: b.id });
    };
    if (/^(save|set|remove|move|undo)-fold-rule/.test(b.type) && b.team !== model.team) {
      settle('refused', 'slk has switched to another workspace, so nothing was done.');
      return s.push('outcomes', { by: b.id });
    }
    switch (b.type) {
      case 'message-more':
        model.more = { id: b.id, ts: b.message };
        settle('done');
        return s.push('more', 'outcomes', { by: b.id });
      case 'fold-rule-preview': {
        const r = b.rule || {};
        const empty = !(r.sender_starts || r.sender_is || r.from_app || r.from_another_channel || r.text_starts || r.text_contains || r.text_matches);
        const answer = empty ? ['foldrules', 'preview-empty'] : r.where !== 'everywhere' && r.channel !== 'C0DOCK' ? ['foldlist', 'preview-elsewhere']
          : r.sender_is === 'Deploy notices' ? ['foldlist', r.text_starts ? 'preview-deploys-changed' : 'preview-deploys'] : ['foldlist', 'preview-other'];
        model.preview = read(...answer).replace('data-seq="0"', `data-seq="${b.seq}"`);
        return s.push('fold-rule-preview', { by: '' });
      }
      case 'save-fold-rule': {
        if (!b.rule.name) {
          settle('refused', 'The rule needs a name.', { field: 'name' });
          return s.push('outcomes', { by: b.id });
        }
        // A new rule is kept as the one slk drew under that name
        // (SPARE); the stub draws no rule of its own.
        let kept = model.rules.find((r) => r.id === b.rule.id);
        if (!kept && !b.rule.id && b.rule.name === SPARE.name) model.rules.push((kept = { ...SPARE }));
        if (!kept) throw new Error(`the stub has no drawing of the rule ${JSON.stringify(b.rule)}`);
        return changed(`${kept.name} saved${kept.on ? ` · ${folded(kept.id)} folded` : ''}`, kept.id);
      }
      case 'set-fold-rule-on': {
        if (at < 0) return gone();
        const turned = `${model.rules[at].name} is ${b.on ? 'on' : 'off'} in ${model.rules[at].reach}`;
        if (model.rules[at].on === b.on) {
          settle('done', '', { said: turned });
          return s.push('outcomes', { by: b.id });
        }
        model.rules[at].on = b.on;
        return changed(turned);
      }
      case 'remove-fold-rule': {
        if (at < 0) return gone();
        const [removed] = model.rules.splice(at, 1);
        return changed(`${removed.name} removed`);
      }
      case 'move-fold-rule': {
        if (at < 0) return gone();
        if (b.before !== '' && !model.rules.some((r) => r.id === b.before)) {
          settle('refused', 'The rule to put it before is gone, so nothing was moved.');
          return s.push('outcomes', { by: b.id });
        }
        // A move to where the rule stands says nothing and numbers no
        // change.
        if (b.before === b.rule_id || b.before === (model.rules[at + 1]?.id || '')) {
          settle('done', '', {});
          return s.push('outcomes', { by: b.id });
        }
        const [moved] = model.rules.splice(at, 1);
        model.rules.splice(b.before === '' ? model.rules.length : model.rules.findIndex((r) => r.id === b.before), 0, moved);
        return changed(`${moved.name} moved`);
      }
      case 'undo-fold-rule': {
        const last = model.undo.at(-1);
        if (!last || b.change !== last.n) {
          settle('refused', 'There is nothing to undo: the rules have changed since.');
          return s.push('outcomes', { by: b.id });
        }
        model.rules = last.was;
        model.undo.pop();
        const before = model.undo.at(-1);
        settle('done', '', before ? { said: before.said, undo: before.n } : {});
        return s.push('thread', 'fold-rules', 'outcomes', { by: b.id });
      }
    }
  }
  const s = await stub({
    part: (n) => parts[n]?.(),
    parts: ['head', 'thread', 'thread-state', 'box', 'fold-rules', 'outcomes'],
    action: (b, res) => {
      res.statusCode = 202;
      res.end();
      if (held) held.push(b);
      else setTimeout(() => slkTakes(b), 20);
    },
  });
  // rename gives the rule id another name, as slk would draw it.
  const rename = (id, name) => {
    const r = model.rules.find((x) => x.id === id);
    r.name = name;
    r.html = r.html.replace(/data-name="[^"]*"/, `data-name="${esc(name)}"`);
  };
  let held = null;
  const hold = () => { held ||= []; };
  const release = () => {
    const bs = held || [];
    held = null;
    for (const b of bs) slkTakes(b);
  };
  return { s, model, show, hold, release, rename, sent: (type) => s.posts.filter((p) => p.type === type) };
}
