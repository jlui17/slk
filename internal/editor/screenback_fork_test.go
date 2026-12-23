package editor

import (
	"fmt"
	"os"
	"os/exec"
	"sync/atomic"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
)

type openEditorMsg struct{}
type editorClosedMsg struct{}

// countingWriter is the program's output: how many bytes slk has drawn.
type countingWriter struct{ n atomic.Int64 }

func (w *countingWriter) Write(p []byte) (int, error) {
	w.n.Add(int64(len(p)))
	return len(p), nil
}

// editorLoop opens the editor on openEditorMsg and shows how many editors
// have closed, so every close changes what is to be drawn.
type editorLoop struct {
	argv   []string
	path   string
	out    *countingWriter
	closed int
	// drawnAtClose gets the bytes drawn when the editor's close reached
	// Update: anything drawn for it comes after.
	drawnAtClose chan int64
}

func (m *editorLoop) Init() tea.Cmd { return nil }

func (m *editorLoop) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg.(type) {
	case openEditorMsg:
		c := Edit(m.argv, m.path, func(error) core.Msg { return editorClosedMsg{} })
		return m, func() tea.Msg { return c() }
	case editorClosedMsg:
		m.closed++
		m.drawnAtClose <- m.out.n.Load()
	}
	return m, nil
}

func (m *editorLoop) View() tea.View {
	v := tea.NewView(fmt.Sprintf("%d editors closed", m.closed))
	v.AltScreen = true
	return v
}

// The screen is drawn again after every editor, however soon the editor
// ends (editor_fork.go says what went wrong). The program is a real one, on
// a pipe, and the editor a real process.
func TestEdit_ScreenIsDrawnAgainAfterAnEditorThatEndsAtOnce(t *testing.T) {
	endsAtOnce, err := exec.LookPath("true")
	if err != nil {
		t.Skip("no `true` to stand for an editor that ends at once")
	}
	// Before the fix a run of 400 had from 5 to 26 editors with nothing
	// drawn after them.
	const rounds = 400

	keys, keysW, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer keys.Close()
	defer keysW.Close()

	out := &countingWriter{}
	m := &editorLoop{
		argv:         []string{endsAtOnce},
		path:         t.TempDir() + "/draft.md",
		out:          out,
		drawnAtClose: make(chan int64, 1),
	}
	p := tea.NewProgram(m, tea.WithInput(keys), tea.WithOutput(out),
		tea.WithWindowSize(80, 24), tea.WithoutSignals())
	ran := make(chan error, 1)
	go func() {
		_, err := p.Run()
		ran <- err
	}()
	defer func() {
		p.Quit()
		select {
		case <-ran:
		case <-time.After(5 * time.Second):
			t.Error("the program did not quit")
		}
	}()

	// The wait before an editor finds the renderer's goroutine by its name
	// in the module: a name that is gone would end the wait at once.
	for start := time.Now(); out.n.Load() == 0; time.Sleep(time.Millisecond) {
		if time.Since(start) > 5*time.Second {
			t.Fatal("the program drew nothing at its start")
		}
	}
	if !stoppedRendererStillRuns() {
		t.Fatal("no goroutine has the renderer's name while the renderer runs")
	}

	blank := 0
	for round := 1; round <= rounds; round++ {
		p.Send(openEditorMsg{})
		var drawn int64
		select {
		case drawn = <-m.drawnAtClose:
		case <-time.After(10 * time.Second):
			t.Fatalf("editor %d did not close", round)
		}
		// A frame is due every 1/60 s.
		deadline := time.Now().Add(time.Second)
		for out.n.Load() == drawn && time.Now().Before(deadline) {
			time.Sleep(time.Millisecond)
		}
		if out.n.Load() == drawn {
			blank++
		}
	}
	if blank > 0 {
		t.Errorf("after %d of %d editors that ended at once, nothing was drawn for a second", blank, rounds)
	}
}

type idleModel struct{}

func (idleModel) Init() tea.Cmd                       { return nil }
func (idleModel) Update(tea.Msg) (tea.Model, tea.Cmd) { return idleModel{}, nil }
func (idleModel) View() tea.View                      { return tea.NewView("idle") }

// The wait for the stopped renderer never keeps an editor from opening.
// slk has one program per process today, so the goroutine waited for is
// always the one bubbletea just stopped. Here a second program's renderer
// runs in the process and stays in the function the wait looks for: the
// editor starts all the same, once the wait gives up.
func TestEdit_EditorStartsWhileAnotherRendererRunsInTheProcess(t *testing.T) {
	endsAtOnce, err := exec.LookPath("true")
	if err != nil {
		t.Skip("no `true` to stand for an editor that ends at once")
	}
	keys, keysW, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer keys.Close()
	defer keysW.Close()
	out := &countingWriter{}
	other := tea.NewProgram(idleModel{}, tea.WithInput(keys), tea.WithOutput(out),
		tea.WithWindowSize(80, 24), tea.WithoutSignals())
	go other.Run()
	defer other.Kill() // also ends a wait that has no bound
	for start := time.Now(); out.n.Load() == 0; time.Sleep(time.Millisecond) {
		if time.Since(start) > 5*time.Second {
			t.Fatal("the other program drew nothing at its start")
		}
	}
	if !stoppedRendererStillRuns() {
		t.Fatal("no goroutine has the renderer's name while the other program's renderer runs")
	}

	// The margin is for a process to start and end on a loaded machine.
	const margin = time.Second
	ended := make(chan error, 1)
	asked := time.Now()
	go func() { ended <- afterRendererStopped{exec.Command(endsAtOnce)}.Run() }()
	select {
	case err := <-ended:
		if err != nil {
			t.Errorf("the editor: %v", err)
		}
		if took := time.Since(asked); took < rendererStopWait {
			t.Errorf("the editor ended %v after it was asked for, sooner than the %v the wait lasts with a renderer running", took, rendererStopWait)
		}
	case <-time.After(rendererStopWait + margin):
		t.Errorf("the editor had not ended %v after it was asked for, with another program's renderer running", rendererStopWait+margin)
	}
}
