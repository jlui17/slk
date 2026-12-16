// Every layer for a message at 420 tall, 760 and 1440 wide
// (placement/walk.mjs says what is checked).
//
//   node tools/pagetest/placement-420.mjs
import { walk } from './placement/walk.mjs';

await walk([[760, 420], [1440, 420]]);
