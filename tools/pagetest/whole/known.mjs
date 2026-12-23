// What lib.mjs's whole-or-gone pass finds on the page that is not fixed
// yet, each a fault to fix: the check and the screenshot that show it,
// the breach as the pass words it, what the reader sees (fault) and the
// branch that fixes it ('' when none does yet), as
//
//   { check: 'copy', shot: '760-copy-refused.png', breach: 'control: … is cut by …', fault: '…', branch: '' }
//
// The breach passes at that screenshot only; anywhere else it fails. Once
// the screenshot no longer has it the check fails and says to take the
// row out; a row whose breach does not show every run says why
// (sometimes: '…'), and its absence fails nothing.
export const wholeKnown = [];
