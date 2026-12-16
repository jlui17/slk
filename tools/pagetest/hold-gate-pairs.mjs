// The gate's question for two and three moves of slk's, in one commit and
// one after another, each order (holdwalk/gate.mjs).
import { cells, walk } from './holdwalk/gate.mjs';
import { done, deadlineIn } from './lib.mjs';

// About 1,000 s: every pair, each order, in one commit and one after
// another.
deadlineIn(1_500_000);
await walk(cells.pairs, 50);
done();
