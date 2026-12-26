// The rows of box-contract.mjs that are how a message box looks and how
// high it stands (rests, grows, refits, corner, drawn, stream, whole and
// the others it does not run itself), over every box of boxes/table.mjs.
//
//   node tools/pagetest/box-contract-looks.mjs   (tools/page-test.sh runs every check)
globalThis.boxContract = { looks: true };
await import('./box-contract.mjs');
// page-test: skips areas=session,composer
