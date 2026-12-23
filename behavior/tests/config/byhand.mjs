// The page's requests, made by hand: what a page of slk gui sends and
// reads, with no browser.
import { until } from '../../harness/behavior.mjs';

// reader is a reader of the page of a running slk gui. slk feeds the
// page's parts only while a page holds its event stream open, and a
// request by app.http ends with its answer, so the stream is held by
// curl in slk's own container until slk gui ends.
//   reader.part(name)   a part's HTML now
//   reader.act(action)  posts an action from where slk is now and
//                       answers its outcome, { state, reason }
export async function reader(w, app) {
  const headers = await app.pageHeaders();
  const asPage = [`Host: ${new URL(headers.Origin).host}`, `Cookie: ${headers.Cookie}`, 'Sec-Fetch-Site: same-origin', `Origin: ${headers.Origin}`];
  await w.exec(['curl', '-sN', ...asPage.flatMap((h) => ['-H', h]), '-o', '/dev/null', `http://127.0.0.1:${app.port}/events`], { detach: true });
  const now = async () => JSON.parse((await app.http({ path: '/commits', headers })).body).commits.at(-1);
  await until(async () => (await now()).parts.list, 'the page\'s parts, fed once a reader holds the event stream');
  const part = async (name) => (await app.http({ path: `/part/${name}`, headers })).body;
  let acts = 0;
  const act = async (action) => {
    const id = `by-hand-${++acts}`;
    const sent = await app.http({ method: 'POST', path: '/action', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...action, id, place: (await now()).place }) });
    if (sent.status !== 202) throw new Error(`slk gui did not take the action ${action.type}: ${sent.status} ${sent.body}`);
    const outcome = (html) => html.match(new RegExp(`<i data-id="${id}" data-state="(done|refused|failed)">([^<]*)</i>`));
    const [, state, reason] = outcome(await until(async () => {
      const html = await part('outcomes');
      return outcome(html) && html;
    }, `the outcome of the page's ${action.type}`));
    return { state, reason };
  };
  return { part, act };
}
