// node behavior/harness/doctor-only.mjs: makes a world, prints what the
// doctor found (doctor.mjs), starts no slk, and removes the world. Exit 1
// when a barrier is not proved. tools/behavior-test.sh --doctor runs it.
import { world } from './world.mjs';

const after = [];
let ok = true;
try {
  await world({ diagnostic: (line) => console.log(line), after: (fn) => after.push(fn) });
} catch (e) {
  ok = false;
  console.log(e.message);
}
for (const fn of after) await fn();
process.exit(ok ? 0 : 1);
