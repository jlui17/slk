// The gate's question for the part under a layer of his (every kind in
// the page's table, layerKinds; an app's form also over his message box): slk
// changes or closes it while the layer is open, and the layer closes, by
// his Esc or by slk (holdwalk/gate.mjs).
import { cells, walk, noOpener } from './holdwalk/gate.mjs';
import { check, done, deadlineIn } from './lib.mjs';

deadlineIn(1_800_000);
// Its layers come from the page's table of layer kinds (layerKinds).
check('every kind of layer in the page\'s table has a way to open it (layers/setup.mjs)', !noOpener.length, noOpener);
await walk(cells.under, 60);
done();
