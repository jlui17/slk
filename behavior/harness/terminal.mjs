// The terminal a test drives slk in: a pty that tmux keeps inside an slk
// container. Keys go in as tmux sends them to the pty, and the screen
// comes out as the text tmux holds for it. Nothing here knows how slk
// draws. Each terminal of a container has a tmux of its own, so two slks
// run side by side in one.
//
// A test presses and reads through keys, type, screen, until, coloured
// and copied, which hold tmux's flags so that no test does; tmux() is
// this file's own way to them.
export class Terminal {
  // seat is the slk container's (world.mjs), slack the fake Slack, name
  // this terminal's among its container's.
  constructor(seat, slack, { cols, rows, name }) {
    this.seat = seat;
    this.slack = slack;
    this.cols = cols;
    this.rows = rows;
    this.name = name;
  }

  tmux(args, opts) {
    return this.seat.exec(['tmux', '-L', this.name, ...args], opts);
  }

  // start runs argv in the pty, with env beside the container's own
  // variables. The pane stays after the program ends, so its last screen
  // can still be read, and the terminal keeps what the program copies
  // (copied). exec is the world's own way to run a command in
  // the seat: env may hold the page's address, which a test's exec
  // refuses (world.mjs).
  async start(argv, cwd, env = {}, exec = this.seat.exec) {
    await exec(
      ['tmux', '-L', this.name, '-f', '/dev/null', 'new-session', '-d', '-s', 'slk', '-x', String(this.cols), '-y', String(this.rows), '-c', cwd, ...argv, ';', 'set-option', '-g', 'remain-on-exit', 'on', ';', 'set-option', '-s', 'set-clipboard', 'on'],
      { env: { TERM: 'xterm-256color', ...env } },
    );
  }

  // stop ends the program in the pty by a signal (TERM, as closing its
  // pane; KILL, as a crash) and answers once it is gone. The volume keeps
  // what it wrote: the container's next terminal() is slk started again.
  async stop(signal = 'TERM') {
    const pid = (await this.tmux(['display-message', '-p', '-t', 'slk', '#{pane_pid}'])).stdout.trim();
    await this.seat.exec(['kill', `-${signal}`, pid], { allowFail: true });
    const end = Date.now() + 10_000;
    while (!(await this.exited())) {
      if (Date.now() > end) throw new Error(`slk did not end within 10 s of SIG${signal}. The screen:\n${await this.screen()}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  // screen is what the terminal shows now, as lines of text.
  async screen() {
    return (await this.tmux(['capture-pane', '-p', '-t', 'slk'])).stdout;
  }

  // coloured is the screen with what each cell holds beyond its text, as
  // the escape sequences that set it: its colours and attributes, and a
  // hyperlink's address.
  async coloured() {
    return (await this.tmux(['capture-pane', '-e', '-p', '-t', 'slk'])).stdout;
  }

  // copied is what the program last copied: a program copies by asking
  // its terminal to (OSC 52). '' when it has copied nothing.
  async copied() {
    return (await this.tmux(['show-buffer'], { allowFail: true })).stdout;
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
        throw new Error(`the terminal never showed ${what} (${(await this.exited()) ? 'slk exited' : `waited ${timeout / 1000} s`}). The screen:\n${screen.replace(/\s+$/gm, '').replace(/\n+$/, '')}\nThe fake Slack was asked: ${this.slack.summary()}`);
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
