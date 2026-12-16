// Every layer for a message at 900 tall, 760 and 1440 wide
// (placement/walk.mjs says what is checked).
//
//   node tools/pagetest/placement-900.mjs
import { walk } from './placement/walk.mjs';

await walk([[760, 900], [1440, 900]]);
