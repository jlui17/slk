// The gate's question for a move by his key in slk's terminal beside a
// move by no one: both in one commit of his key, the one by no one first
// with its hold ended before his key, and each first with no hold ended
// between (holdwalk/gate.mjs).
import { cells, walk } from './holdwalk/gate.mjs';
import { done, deadlineIn } from './lib.mjs';

deadlineIn(1_200_000);
await walk(cells.terminalPairs, 40);
done();
