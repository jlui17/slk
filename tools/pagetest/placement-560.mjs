// Every layer for a message at 560 tall, 760 and 1440 wide
// (placement/walk.mjs says what is checked).
//
//   node tools/pagetest/placement-560.mjs
import { walk } from './placement/walk.mjs';

await walk([[760, 560], [1440, 560]]);
