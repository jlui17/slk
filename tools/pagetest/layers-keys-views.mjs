// Over a view's questions (d on a draft, an App Home button that asks
// first), no page key posts or opens another layer: layers-keys' walk,
// for the layers that hang on a view (layers/keys.mjs says why they are
// apart).
//
//   node tools/pagetest/layers-keys-views.mjs   (tools/page-test.sh runs every check)
import { check, done, deadlineIn } from './lib.mjs';
import { page } from './layers/setup.mjs';
import { keysOver, layersOf } from './layers/keys.mjs';

// About 220 s with every slot of the machine held: each reopen shows the
// view again.
deadlineIn(900_000);

const mine = layersOf('views');
check("the views' questions are two layers: the draft's and the App Home's", mine.length === 2, mine.map((L) => L.name));
for (const L of mine) await keysOver(L);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
