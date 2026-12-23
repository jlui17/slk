package editor

import (
	"bytes"
	"io"
	"os/exec"
	"runtime"
	"runtime/pprof"
	"time"

	tea "charm.land/bubbletea/v2"
)

// execProcess is tea.ExecProcess for a command that has its three streams
// set, with one difference: the process starts only once the render
// goroutine bubbletea stopped for it is gone, or rendererStopWait later.
//
// bubbletea v2.0.6 keeps one ticker for every run of its renderer, and the
// stopped goroutine stops that ticker after it has taken the stop signal,
// with nothing waiting for it. While the event loop goes from that signal
// through the process to the next start without yielding, the stopped
// goroutine does not run: after an editor that ended within a millisecond
// its Stop came after the next start's Reset, no tick came again, and slk
// drew nothing until the next editor (about one editor in ten of those that
// end at once). Only the tick writes a frame, so no redraw slk asks for
// brings the screen back.
//
// bubbletea v2.1.2 gives each run its own ticker. On that version or later
// this file goes, and Edit calls tea.ExecProcess again.
func execProcess(c *exec.Cmd, fn tea.ExecCallback) tea.Cmd {
	return tea.Exec(afterRendererStopped{c}, fn)
}

type afterRendererStopped struct{ *exec.Cmd }

// rendererStopWait is the longest an editor waits for the stopped render
// goroutine before it starts all the same: the wait must never keep the
// editor from opening. It ends on its own while slk has one program per
// process, but the goroutine is found by its function, and a second
// program's renderer never leaves that function. The wait measured 0.43 ms
// at the median and 18.5 ms at most (in a process of 3000 goroutines), so
// 100 ms is five times the longest seen and still too short to feel before
// an editor opens. An editor that starts at the deadline can lose the
// screen the old way.
const rendererStopWait = 100 * time.Millisecond

func (c afterRendererStopped) Run() error {
	for deadline := time.Now().Add(rendererStopWait); stoppedRendererStillRuns() && time.Now().Before(deadline); {
		runtime.Gosched()
	}
	return c.Cmd.Run()
}

func (afterRendererStopped) SetStdin(io.Reader)  {}
func (afterRendererStopped) SetStdout(io.Writer) {}
func (afterRendererStopped) SetStderr(io.Writer) {}

// stoppedRendererStillRuns reports whether a goroutine is still in the
// function bubbletea's renderer runs in. The module tells nobody when that
// goroutine ends, so its name in the goroutine profile is the one sign.
func stoppedRendererStillRuns() bool {
	var stacks bytes.Buffer
	_ = pprof.Lookup("goroutine").WriteTo(&stacks, 1)
	return bytes.Contains(stacks.Bytes(), []byte("bubbletea/v2.(*Program).startRenderer.func1"))
}
