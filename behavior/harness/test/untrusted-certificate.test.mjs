// slk talks only to a Slack whose certificate the run's own authority
// signed. That is the barrier that would still stand if a route to real
// Slack ever opened: real Slack's certificate is signed by none the
// container holds.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { world } from '../world.mjs';
import { makeCerts } from '../certs.mjs';

test('slk sends nothing to a Slack whose certificate another authority signed', async (t) => {
  const w = await world(t);
  // From here on the fake serves a certificate for the same names, signed
  // by an authority the container has never seen.
  await w.slack.useCertificate(makeCerts(path.join(w.dir, 'other-authority'), `${w.run}-other`, w.names));

  // The doctor's own probes ended handshakes at the fake too; what counts
  // is a certificate refused once slk runs.
  const before = w.slack.tlsErrors.length;
  const tui = await w.terminal();
  await w.slack.until(() => w.slack.tlsErrors.slice(before).some((e) => /alert (bad certificate|unknown ca)/.test(e)), 'slk to refuse the certificate');
  const screen = await tui.screen();
  await w.slack.sync();

  assert.equal(w.slack.requests.length, 0, `no request reached the fake, got: ${w.slack.summary()}`);
  assert.equal(w.slack.openSockets, 0, 'no event socket opened');
  assert.doesNotMatch(screen, /# general|# launch/, 'the terminal shows none of the workspace');
});
