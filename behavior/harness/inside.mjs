// The harness's own side of a world, which the world a test is given
// does not carry: make (any docker command, written into the run's
// ledger), the ledger, the run's labels, and exec, a seat's command with
// no word of it refused. A test that held make could start a container
// on any network, and one that held exec could start slk gui in the user
// role. world.mjs keeps them here; the harness's own tests, which break
// a barrier to see the doctor fail, take them with inside(w). A file of
// an area cannot load this file (static-check.mjs).
const insides = new WeakMap();
export const keepInside = (w, inside) => insides.set(w, inside);
export const inside = (w) => insides.get(w);
