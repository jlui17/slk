// The repeat rule over hold-walk-middle-1440.mjs (lib.mjs, holdRepeat): after he ends each
// hold the walk raises, he does again the act that raised it, and the
// same hold, its cause and its parts at slk's counter, must not come back.
// The walk's own checks are judged in hold-walk-middle-1440.mjs.
process.env.PAGE_TEST_HOLD_REPEAT = '1';
await import('./hold-walk-middle-1440.mjs');
