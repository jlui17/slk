### A session needs a pin

A thread under "Not pinned" runs no Claude Code session. Its panel is
a pinned thread's: before a session the box that takes his first
message, with "Follow this thread" (`sessionPrestart`), and beside a
stopped session Continue and the box whose message continues it. A
start on a listed thread (his first message, or the follow) and a
continue (Continue, or his message to the stopped session) pin it in
the same act and then start: the row moves under "Pinned" at once (the
page draws it there dim in the press's own frame, as for `f`, and puts
it back with slk's words when slk refuses: `session.js`, `pinsEarly`),
the notice says "Pinned for its Claude Code session" with Undo, and the
start is sent only once the pin's write was answered
(`threadpage_sessionpin_fork.go`); a pin the store refuses starts
nothing. Undo unpins, stops the session it started, and lists the
thread again. That pin is a pin: where `f` is refused (a channel he has
not joined) the start is refused in `f`'s words and nothing is pinned.
And it is for the session: when the session is then not started or
not continued (Slack gives no link, the options changed as he pressed,
the claude host does not take the start or the continue), slk takes the
pin back in the step that refuses, as the notice's Undo would, and
takes the notice down, so the thread is listed as it was
(`unpinForSession`). A continue the host refuses because it runs the
session already keeps the pin: that session runs. Rejected: pin only once the start can no
longer refuse. The host is asked only after the store took the pin, so
the host's own refusal always comes after the pin, and one path that
takes the pin back was needed in any case. The reason is the older slk: several slks share one
cache and one claude host, and one from before this table stops a
session whose thread has no pin, at its pins poll and at the host's
welcome. A session on a listed thread would be stopped by any older
slk still running, so nobody relaxes this without a guard on the host.
Rejected, and built first: a listed thread kept its session, a close
ended an idle one and was refused for a busy one, and the five-row
rule left out a thread whose session was alive. It needed the welcome
and the poll to treat a listed thread as pinned, which an older slk
does not.

So the part has no exception: a sixth thread pushes out the one he
opened longest ago, and `q` and Close always take the row out and stop
nothing. An unpinned row says nothing about the thread's state, and no
model reads a thread he did not pin.

An unpin stops the thread's session, as it always did, and so does the
unpin that lists the thread again (`f` in the thread view). Undo of an
unpin pins the thread again and continues the session that unpin
stopped (`threadpage_sessionlost_fork.go`, `continueUndone`): only
once the store answered the write that pins the thread, as a start
and a Continue wait, and then once the stop is answered or at the
host's welcome, whichever comes first; a continue he presses meanwhile
is the continue. The ask stands two minutes (`undoContinuesFor`): a
stop on its way, or a host slk has to find again, is over by then, and
a session that ends later ends by itself and is not continued with
nobody pressing. Nothing is sent to a host slk has given up on: that
continue would fail and spend the ask. Undo continues no session that
ran in Bypass permissions, which runs only in a start or a continue he
presses: the session stays stopped with a line that says so, and his
Continue runs it.

A stop he asked for before the host had the session's process (an
unpin, or the Undo of the pin a start made, right after the start) is
kept and sent when the host says the session started, whether or not
its thread is pinned by then.

While a continue waits for the store's answer to its pin the thread is
pinned here and not yet in the store, so a second continue and a start
on it are refused (`follows.continuing`): either would reach the host
before the pin is stored, and the first would then refuse and take the
pin back from under the session.

Two limits that stand. A message to a session goes to a listed thread
too now (the stopped session's box), so between an Undo of the pin and
the stop reaching the host a prompt can still reach a session that is
being stopped. And slk takes a pin back only in the workspace it
shows: when he switches workspace between the pin and a start the host
then refuses, the pin stays in the workspace he left, with no session.
