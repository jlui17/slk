// Every layer for a message at the page's tight and roomy sizes: 760 x 420
// (one column, little height), 1440 x 420 (both columns, little height)
// and 1440 x 900 (placement/walk.mjs says what is checked). The heights
// between place a layer the way one of these does.
//
//   node tools/pagetest/placement.mjs
import { walk } from './placement/walk.mjs';

await walk([[760, 420], [1440, 420], [1440, 900]]);
// page-test: areas=hold-press,look
