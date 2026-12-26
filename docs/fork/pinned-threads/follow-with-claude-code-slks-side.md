### Follow with Claude Code, slk's side (P2)

Stage 2 opened a herdr pane beside the page's pane running `cd
'<folder>' && <command> '<first_message>'`, read the session's state
from what herdr saw in that pane (a 5 s poll of `agent.get`), and found
its panes again after a restart by a herdr pane token. The session
panel ("The Claude Code session panel (P3)" below) replaced all of it:
the pane, the poll, the pane tokens and `show-session`'s focus move.
What stage 2 settled and P3 keeps: `[claude_code]`
(`internal/config/config_claudecode_fork.go`) gives the command, the
folder and the first message; a start asks Slack for the thread's link
as `Y` does and goes on only if the link names the same channel and
thread; nothing the page sends reaches what runs, but the first
message of a start that carries one ("A session starts with a first
message" below); the session is the
pinned thread's `Session`, so `internal/pinned`'s rules give its row
cause 2 only for Waits for you, and herdr's row reports it while it
does; while it works a turn the row reads Working ("A thread and its
session show one status"). The page reads the session through:

```go
func (a *App) sessionConfigured() bool                  // a claude host, [claude_code]'s folder and command
func (a *App) followConfigured() bool                   // that, and a first_message with {link}
func (a *App) followSession(k pinned.Key) pinned.Session // State "" with no session; also in pinnedThread(k).Session
func (a *App) followSessions() []followRow               // every session, the one that needs the reader most first
func (a *App) followGen() uint64                         // moves with every change to them
type followRow struct{ Key pinned.Key; Session pinned.Session } // State, Since, Folder, StartedAt
```

Rejected in stage 2 and still: matching the thread's link in every
herdr pane's command line, which reads other panes' command lines; and
storing pane ids in slk's cache, a store change.
