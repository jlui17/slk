// What a check's Chrome can reach (lib.mjs, browser()): 127.0.0.1 and no
// other host, so no check, whatever address it opens, reaches by its
// name an app that runs on this machine: a person's own T3Slack, signed
// in to his Slack, answers only at localhost:<port> and
// t3slack.localhost:<port> (internal/gui/server.go, "Wrong host."
// otherwise), 7740 unless his config says another. The names are tried
// against a listener of this check's own, which must see nothing; at the
// port of a person's own app nothing resolves at all, 127.0.0.1
// included, so those rows send nothing whether an app listens there or
// not. A check cannot set what its Chrome resolves either.
//
//   node tools/pagetest/reach.mjs   (tools/page-test.sh runs every check)
import http from 'node:http';
import { APP_PORT, browser, check, done } from './lib.mjs';

const seen = [];
const own = http.createServer((req, res) => {
  seen.push(`${req.headers.host} ${req.url}`);
  res.setHeader('Content-Type', 'text/html');
  res.end('<p>this check\'s own listener</p>');
});
await new Promise((r) => own.listen(0, '127.0.0.1', r));
const port = own.address().port;

for (const flag of ['--host-resolver-rules=MAP * 127.0.0.1', '--host-rules=MAP * 127.0.0.1', '--proxy-server=127.0.0.1:1']) {
  const refused = await browser({ flags: [flag] }).then(() => 'it started Chrome', (e) => e.message);
  check(`browser() refuses a check that sets ${flag.split('=')[0]}`, refused.includes('a check does not set what its Chrome resolves'), refused);
}

// A caller that asks for a loopback name gets that and no more: an entry
// that is not one name ending in .localhost would be more of the resolver's
// rule, and could send a real name to a real address.
for (const entry of ['slack.com', 'slack.com 1.2.3.4 , MAP other.localhost', 'T3slack.localhost', '*.localhost', '']) {
  const refused = await browser({ loopbackNames: [entry] }).then(() => 'it started Chrome', (e) => e.message);
  check(`browser() refuses a check that asks for the loopback name ${JSON.stringify(entry)}`, refused.includes('is not a loopback name'), refused);
}

const page = await browser();
// went opens url and says how it ended: Chrome's error, or 'loaded'.
const went = async (url) => (await page.cdp('Page.navigate', { url })).errorText || 'loaded';
const there = await went(`http://127.0.0.1:${port}/`);
check('(this check\'s listener answers its Chrome at 127.0.0.1, so a refusal below is not a listener that was down)', there === 'loaded' && seen.includes(`127.0.0.1:${port} /`), { there, seen });
for (const host of ['t3slack.localhost', 'localhost', 't3slack-agent.localhost', 'other.localhost', '[::1]', 'slack.com']) {
  const ended = await went(`http://${host}:${port}/`);
  check(`http://${host}:<the listener's port>/ does not resolve, and the listener sees no request for that host`, ended === 'net::ERR_NAME_NOT_RESOLVED' && !seen.some((s) => s.startsWith(`${host}:`)), { ended, seen });
}
for (const host of ['t3slack.localhost', 'localhost', '127.0.0.1']) {
  const ended = await went(`http://${host}:${APP_PORT}/`);
  check(`http://${host}:${APP_PORT}/ does not resolve: nothing is sent to the port of a person's own app`, ended === 'net::ERR_NAME_NOT_RESOLVED', ended);
}
own.close();
done();
// page-test: gate areas=server
