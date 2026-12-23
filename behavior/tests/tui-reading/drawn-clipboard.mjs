// A clipboard for the "drawn" tests of tui-reading. slk in a container
// has no clipboard of its own: it reads one over HTTP from the address
// in SLK_CLIPBOARD_ADDR, GET /image for a picture (PNG bytes) and GET
// /text for text, 204 for neither. This is that reader, run in slk's
// container, holding what the test says and answering as slowly as the
// test says.
import { until } from '../../harness/behavior.mjs';

const ADDR = '127.0.0.1:7777';

// The reader: it holds what clipboard.json says at the moment of each
// request, and writes each request to clipboard.log when it is asked
// and again when it has answered.
const READER = `
import base64, http.server, json, os, time
HERE = os.path.dirname(os.path.abspath(__file__))
def note(line):
    with open(os.path.join(HERE, 'clipboard.log'), 'a') as f:
        f.write(line + '\\n')
class Reader(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        note('asked ' + self.path)
        with open(os.path.join(HERE, 'clipboard.json')) as f:
            held = json.load(f)
        time.sleep(held['wait'])
        body = base64.b64decode(held['picture']) if self.path == '/image' and held['picture'] else held['text'].encode() if self.path == '/text' and held['text'] else None
        self.send_response(200 if body else 204)
        if body:
            self.send_header('Content-Type', 'image/png' if self.path == '/image' else 'text/plain; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)
        note('answered ' + self.path)
    def log_message(self, *args):
        pass
server = http.server.ThreadingHTTPServer(('127.0.0.1', 7777), Reader)
note('listening')
server.serve_forever()
`;

// clipboard starts the reader in a world's slk container, holding a
// picture (PNG bytes in base64), text, or nothing, each answered after
// `wait` seconds. It answers { env, holds, log }: env is the variable
// that points slk at it, for w.terminal({ env }); holds(what) changes
// what it holds; log() is the lines of its log so far, "asked /image"
// and "answered /image" for each read.
export async function clipboard(w, { picture = null, text = null, wait = 0 } = {}) {
  const dir = `${w.paths.work}/clipboard`;
  const holds = (what) => w.write(`${dir}/clipboard.json`, JSON.stringify({ picture: null, text: null, wait: 0, ...what }));
  const log = async () => ((await w.read(`${dir}/clipboard.log`)) || '').split('\n').filter(Boolean);
  await holds({ picture, text, wait });
  await w.write(`${dir}/reader.py`, READER);
  await w.exec(['python3', '-I', `${dir}/reader.py`], { detach: true });
  await until(async () => (await log()).includes('listening'), 'the clipboard\'s reader listening');
  return { env: { SLK_CLIPBOARD_ADDR: ADDR }, holds, log };
}
