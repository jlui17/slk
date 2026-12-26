## The editor starts once the stopped renderer is gone

`Edit` (`internal/editor`) starts $EDITOR through `execProcess`
(`editor_fork.go`), which is `tea.ExecProcess` with one wait added: the
process starts only when no goroutine is left in the function bubbletea's
renderer runs in. `TestEdit_ScreenIsDrawnAgainAfterAnEditorThatEndsAtOnce`
holds it with a real program and a real process, 400 editors in a row.

The wait gives up after 100 ms (`rendererStopWait`) and the editor starts
all the same, because the wait must never keep an editor from opening.
slk has one program per process, so the goroutine left in that function
is the one just stopped and the wait ends on its own: 0.43 ms at the
median, 18.5 ms at most in a process of 3000 goroutines. But the
goroutine is found by its function, and with a second program alive in
the process its renderer stays there: without the bound the editor had
not started 5 s after it was asked for, with the terminal released
(`TestEdit_EditorStartsWhileAnotherRendererRunsInTheProcess`). An editor
that starts at the deadline can lose the screen the old way.

Why: bubbletea v2.0.6 keeps one ticker for every run of its renderer. To
run a process it stops the renderer, and the stopped goroutine stops the
ticker after it has taken the stop signal, with nothing waiting for it.
The event loop goes from that signal through the process to the next
start without yielding, so the stopped goroutine did not run meanwhile:
after an editor that ended within a millisecond its `Stop` came after the
next start's `Reset`. No tick came again, only the tick writes a frame,
and slk drew nothing until the next editor. With a copy of the module
that counts them, 115 of 1000 editors that ended at once were followed by
a late `Stop`, and those 115 were the 115 with nothing drawn; the `Stop`
ran 0.5 to 1.8 ms after its signal. With the wait, 0 of 1000 of either.

bubbletea v2.1.2 gives each run of the renderer its own ticker. When
`go.mod` names that version or a later one, `editor_fork.go` goes and
`Edit` calls `tea.ExecProcess` again; the test stays.

Rejected:

- **A redraw asked for when the editor's message arrives.** Nothing but
  the tick writes a frame, so with the ticker stopped a redraw is never
  written.
- **Yielding once before the process** (`runtime.Gosched`). It lets the
  stopped goroutine run in every case measured, but the event loop can
  go on on another thread at once, and then nothing says the `Stop` came
  first.
- **Reaching the program's ticker** (an unexported field) to start it
  again after the editor. The late `Stop` can still come after that.
