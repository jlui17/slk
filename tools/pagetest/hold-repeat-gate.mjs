// The repeat rule over hold-gate.mjs (lib.mjs, holdRepeat): after he ends each
// hold the walk raises, he does again the act that raised it, and the
// same hold, its cause and its parts at slk's counter, must not come back.
// The walk's own checks are judged in hold-gate.mjs. It walks the gate's
// quick slice (HOLD_GATE=quick, every kind of move the gate tells apart)
// unless HOLD_GATE names other cells: the rule is one rule of the page's,
// and this twin and hold-repeat-walk-box.mjs are where it is checked.
process.env.HOLD_GATE ??= 'quick';
process.env.PAGE_TEST_HOLD_REPEAT = '1';
await import('./hold-gate.mjs');
