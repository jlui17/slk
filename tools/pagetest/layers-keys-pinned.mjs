// Over every layer of the pinned sidebar and of a Claude Code session's
// panel (the t3 look's only), no page key posts or opens another layer:
// layers-keys' walk, for those layers (layers/keys.mjs says why they are
// apart). The slk look draws no sidebar, so it has none to walk.
//
//   node tools/pagetest/layers-keys-pinned.mjs   (tools/page-test.sh runs every check)
import { check, done, deadlineIn } from './lib.mjs';
import { page, t3, pinnedOnly } from './layers/setup.mjs';
import { keysOver, layersOf } from './layers/keys.mjs';

// About 300 s with every slot of the machine held.
deadlineIn(900_000);

const mine = layersOf('pinned');
check(t3 ? "every layer the t3 look's sidebar and session panel open is walked here" : 'the slk look has no layer of the pinned sidebar to walk',
  mine.length === (t3 ? pinnedOnly.length : 0), mine.map((L) => L.name));
for (const L of mine) await keysOver(L);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
