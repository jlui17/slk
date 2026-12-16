// The gate's question for one move of slk's at a time, with slk's counter
// moving and pinned, away and back, with the page loaded again under the
// same slk and a new one, and with a name that changes with no commit;
// an Esc at a stale banner; and his next steps, generated from slk's
// table of page actions (holdwalk/gate.mjs). HOLD_GATE=quick walks the slice the design's
// mutations run on; HOLD_GATE=<words> walks the cells whose names hold
// them, of every slice.
import { cells, QUICK, cellName, random, walk, staleEsc, stepTable, stepsDone } from './holdwalk/gate.mjs';
import { done, deadlineIn } from './lib.mjs';

// The walk of cells.one with its next steps (each write by key and by
// click after every cell) takes about 920 s beside other checks: twice
// that is its limit.
deadlineIn(1_800_000);

const want = process.env.HOLD_GATE || '';
const every = [...cells.one, ...cells.pairs, ...cells.terminal, ...cells.terminalPairs, ...cells.under, ...cells.width, ...random(200, 7)];
if (want === 'quick') await walk(every.filter((c) => QUICK.includes(cellName(c))), QUICK.length);
else if (want) await walk(every.filter((c) => cellName(c).includes(want)), 1);
else await walk(cells.one, 70);
if (!want || want === 'quick') await staleEsc();
stepTable();
if (!want) stepsDone();
done();
