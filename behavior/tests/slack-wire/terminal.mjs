// What the slack-wire tests read off slk's terminal.

// The status bar is the terminal's last line.
export const statusBar = (screen) => screen.split('\n').filter((line) => line.trim()).at(-1) || '';

// connected waits until the status bar says Connected, and answers the
// screen.
export const connected = (tui) => tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" in the status bar');

// The requests of a record that are one of the methods named.
export const of = (requests, ...methods) => requests.filter((r) => methods.includes(r.method));
