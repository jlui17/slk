// The terminal a test drives slk in: a pty that tmux keeps inside the slk
// container. Keys go in as tmux sends them to the pty, and the screen
// comes out as the text tmux holds for it. Nothing here knows how slk
// draws.
export class Terminal {
  constructor(w, { cols, rows }) {
    this.w = w;
    this.cols = cols;
    this.rows = rows;
  }

  tmux(args, opts) {
    return this.w.exec(['tmux', '-L', 'slk', ...args], opts);
  }

  // start runs argv in the pty. The pane stays after the program ends,
  // so its last screen can still be read.
  async start(argv, cwd) {
    await this.w.exec(
      ['tmux', '-L', 'slk', '-f', '/dev/null', 'new-session', '-d', '-s', 'slk', '-x', String(this.cols), '-y', String(this.rows), '-c', cwd, ...argv, ';', 'set-option', '-g', 'remain-on-exit', 'on'],
      { flags: ['-e', 'TERM=xterm-256color'] },
    );
  }

  // screen is what the terminal shows now, as lines of text.
  async screen() {
    return (await this.tmux(['capture-pane', '-p', '-t', 'slk'])).stdout;
  }

  // exited says whether the program in the pty has ended.
  async exited() {
    return (await this.tmux(['display-message', '-p', '-t', 'slk', '#{pane_dead}'], { allowFail: true })).stdout.trim() !== '0';
  }

  // keys presses keys by tmux's names: 'Enter', 'Escape', 'C-n', 'M-o',
  // or one character.
  async keys(...keys) {
    await this.tmux(['send-keys', '-t', 'slk', ...keys]);
  }

  // type sends text as typed characters.
  async type(text) {
    await this.tmux(['send-keys', '-t', 'slk', '-l', text]);
  }

  // until waits until the screen satisfies fn(screen) and answers the
  // screen. On a timeout it throws with the screen as it stood, and what
  // the fake Slack was asked.
  async until(fn, what, timeout = 20_000) {
    const end = Date.now() + timeout;
    for (;;) {
      const screen = await this.screen();
      if (fn(screen)) return screen;
      if (Date.now() > end || (await this.exited())) {
        throw new Error(`the terminal never showed ${what} (${(await this.exited()) ? 'slk exited' : `waited ${timeout / 1000} s`}). The screen:\n${screen.replace(/\s+$/gm, '').replace(/\n+$/, '')}\nThe fake Slack was asked: ${this.w.slack.summary()}`);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

// What stands at either end of a run of text on the screen: the screen's
// edge, a border, or a gap of two spaces. Text inside a longer sentence
// has a single space or a letter beside it.
const EDGE = '(?:^|$|[│┃▌█]|\\s{2})';
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// showsText says whether a line of the screen shows text as a whole run,
// not as part of a longer one.
export function showsText(line, text) {
  return new RegExp(`${EDGE}\\s?${escaped(text)}\\s?${EDGE}`).test(line);
}

// saidBy says whether screen shows text as a message of name's: a line
// that shows the text, right under a line that names its author.
export function saidBy(screen, name, text) {
  const lines = screen.split('\n');
  return lines.some((line, i) => i > 0 && showsText(line, text) && new RegExp(`(^|[^\\w])${escaped(name)}([^\\w]|$)`).test(lines[i - 1]));
}
