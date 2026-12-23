// behavior(id, sentence, fn) declares one behavior test: one entry of the
// behavior catalogue, one thing a reader or a caller would notice broke.
//
//   behavior('slack-wire/reload-reconnects-now', 'Reload ends the wait and redials at once', async (t) => {
//     const w = await world(t);
//     …
//   });
//
// id is the entry's, <area>/<entry-id>, and the area is the folder the
// test file sits in (behavior/tests/<area>/). sentence says the behavior
// in the catalogue's words. Both are plain string literals, so that the
// tests can be listed without running them (declared.mjs).
//
// behavior.todo(id, sentence, why) declares an entry the harness cannot
// test yet, and why: it runs nothing, and the entry counts as declared,
// not as held.
//
// A test waits on what it can observe, never on a timer: until(check,
// what) for what must come, stays(check, what, ms) for what must not
// change.
import path from 'node:path';
import test from 'node:test';

// An entry's id may hold a capital letter: keys are case-sensitive, and
// an entry about O is not the one about o.
const ID = /^([a-z-]+)\/([A-Za-z0-9-]+)$/;
const area = path.basename(path.dirname(process.argv[1] || ''));
const seen = new Set();

function name(id, sentence) {
  const m = ID.exec(id);
  if (!m) throw new Error(`a behavior's id is <area>/<entry-id>, in letters, digits and hyphens with the area in lower case, not "${id}"`);
  if (m[1] !== area) throw new Error(`${id} is declared in behavior/tests/${area}: an entry's test lives in its own area's folder`);
  if (seen.has(id)) throw new Error(`${id} is declared twice in this file`);
  seen.add(id);
  if (typeof sentence !== 'string' || !sentence.trim()) throw new Error(`${id} has no sentence`);
  return `${id}: ${sentence}`;
}

export function behavior(id, sentence, fn) {
  test(name(id, sentence), fn);
}

behavior.todo = (id, sentence, why) => {
  if (typeof why !== 'string' || !why.trim()) throw new Error(`${id} is declared todo without saying why`);
  test(name(id, sentence), { todo: why }, () => {});
};

// until waits until check() answers something truthy, and answers it.
// what names it for the failure: "the thread closed".
export async function until(check, what, timeout = 15_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > end) throw new Error(`waited ${timeout / 1000} s for ${what}, and it did not come`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

// stays answers once check() has answered something truthy for ms on
// end, and fails the moment it does not: what a test says when something
// must not happen ("Slack is asked nothing more", for 2 s).
export async function stays(check, what, ms) {
  const end = Date.now() + ms;
  for (;;) {
    if (!(await check())) throw new Error(`${what} did not stay so for ${ms / 1000} s`);
    if (Date.now() >= end) return;
    await new Promise((r) => setTimeout(r, 25));
  }
}
