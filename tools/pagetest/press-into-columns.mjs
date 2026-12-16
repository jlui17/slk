// His press into the thread's column and the channel's column after slk changed them
// (pressinto/walk.mjs says what is checked).
//
//   node tools/pagetest/press-into-columns.mjs
import { deadlineIn } from './lib.mjs';
import { walk } from './pressinto/walk.mjs';

deadlineIn(1_500_000);
await walk(["the thread's column", "the channel's column"]);
