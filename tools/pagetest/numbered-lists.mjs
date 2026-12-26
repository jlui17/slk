// The markers Chrome draws beside the items of a message's lists are the
// ones Slack's app draws: the numbers run on across the bullets under
// each item, each level has its marker (1. a. i.), a list that starts at
// an offset starts there, and numbers typed into a message with no blocks
// stay as typed. The thread is internal/gui's own rendering of invented
// messages (fixture/numberedlists, TestNumberedListsFixture). Run on
// lib.mjs's stub and headless Chrome.
//
//   node tools/pagetest/numbered-lists.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => fs.readFileSync(fixture('numberedlists', 'thread.html'), 'utf8'),
  box: () => '<div data-team="T1" data-thread="C1/1796290860.000100" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => '<div></div>',
};
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts), action(b, res) { res.statusCode = 202; res.end(); } });
const page = await browser({ width: 760, height: 900 });
await page.open(s.url);
await sleep(600);

// markers is the marker Chrome draws beside each list item of the nth
// message of the thread, as its accessibility tree names it ("2. ").
const markers = async (nth) => {
  const out = [];
  const items = await page.js(`document.querySelectorAll('#thread .msg')[${nth}].querySelectorAll('.body li').length`);
  for (let i = 0; i < items; i++) {
    const li = await page.cdp('Runtime.evaluate', { expression: `document.querySelectorAll('#thread .msg')[${nth}].querySelectorAll('.body li')[${i}]` });
    const found = await page.cdp('Accessibility.queryAXTree', { objectId: li.result.objectId, role: 'ListMarker' });
    out.push(found.nodes.map((n) => n.name.value.trim()).join('|'));
  }
  return out;
};
const same = (got, want) => JSON.stringify(got) === JSON.stringify(want);

let got = await markers(0);
check('the second numbered item is 2. when bullets sit under the first', same(got, ['1.', '•', '•', '•', '2.', '•', '•']), got);
got = await markers(1);
check('nested numbers are a. b. then i. ii., and each level goes on after a deeper one', same(got, ['1.', 'a.', 'b.', 'i.', 'ii.', 'c.', '2.']), got);
got = await markers(2);
check('a list that starts at an offset starts there', same(got, ['4.', '5.']), got);
got = await markers(3);
const typed = await page.js("document.querySelectorAll('#thread .msg')[3].querySelector('.body').innerText");
check('numbers typed into a message with no blocks stay as typed', same(got, []) && typed === '1. Pier 9\n1. Dockside\n7. Harbor Loop', { got, typed });
await page.shot('numbered-lists.png');
check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
// page-test: areas=thread
