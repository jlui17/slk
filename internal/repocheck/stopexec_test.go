package repocheck

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// A run gets one SIGINT, however many stoppers there are: Bubble Tea stops
// listening after the first, so a second kills slk mid-shutdown.
// tools/stop-exec.sh claims a run before it signals. Here a process that
// counts its SIGINTs, and takes a second to shut down after the first, is
// stopped by two stoppers at once and a third while it shuts down.
func TestStopExecSendsOneSIGINT(t *testing.T) {
	if _, err := os.Stat("/proc/self/environ"); err != nil {
		t.Skip("tools/stop-exec.sh finds a run in /proc, which this host does not have: the test runs on Linux, as the backend does")
	}
	script, err := filepath.Abs(filepath.Join("..", "..", "tools", "stop-exec.sh"))
	if err != nil {
		t.Fatal(err)
	}
	// An id no other run in this container has.
	id := "repocheck-" + strconv.Itoa(os.Getpid()) + "-" + strconv.FormatInt(time.Now().UnixNano(), 36)
	counted := filepath.Join(t.TempDir(), "sigints")
	run := exec.Command("sh", "-c", `
		trap 'echo int >>"$0"' INT
		echo ready >"$0.ready"
		while [ ! -s "$0" ]; do sleep 0.05; done
		i=0; while [ $i -lt 20 ]; do sleep 0.05; i=$((i + 1)); done`, counted)
	run.Env = append(os.Environ(), "SLK_EXEC_ID="+id)
	if err := run.Start(); err != nil {
		t.Fatal(err)
	}
	exited := make(chan error, 1)
	go func() { exited <- run.Wait() }()
	t.Cleanup(func() { _ = run.Process.Kill() })
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		if _, err := os.Stat(counted + ".ready"); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the run did not start")
		}
	}

	var stoppers sync.WaitGroup
	stop := func(after time.Duration) {
		stoppers.Add(1)
		go func() {
			defer stoppers.Done()
			time.Sleep(after)
			if out, err := exec.Command("sh", script, id).CombinedOutput(); err != nil {
				t.Errorf("stop-exec.sh: %v: %s", err, out)
			}
		}()
	}
	stop(0)
	stop(0)
	stop(300 * time.Millisecond)
	stoppers.Wait()

	select {
	case <-exited:
	default:
		t.Error("stop-exec.sh returned while the run was still there")
	}
	got, _ := os.ReadFile(counted)
	if n := strings.Count(string(got), "int\n"); n != 1 {
		t.Errorf("the run got %d SIGINTs from three stoppers, want 1: the first stopper claims the run (the marker directory in tools/stop-exec.sh) and the others only wait", n)
	}
}
