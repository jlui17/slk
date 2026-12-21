package threadcpu

import (
	"testing"
	"time"
)

// A sleep takes no CPU, and a busy loop takes about its wall time.
func TestOfCountsCPUNotWaiting(t *testing.T) {
	if slept := Of(func() { time.Sleep(100 * time.Millisecond) }); slept > 25*time.Millisecond {
		t.Errorf("a 100ms sleep took %v of CPU, want almost none", slept)
	}
	busy := Of(func() {
		for start := time.Now(); time.Since(start) < 20*time.Millisecond; {
		}
	})
	if busy <= 0 || busy > 30*time.Millisecond {
		t.Errorf("a 20ms busy loop took %v of CPU, want above 0 and at most its wall time", busy)
	}
}
