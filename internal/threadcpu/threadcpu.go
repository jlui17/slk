// Package threadcpu measures the CPU time a function takes, for tests
// that bound how long work takes: unlike the wall clock, a thread's CPU
// time does not grow while it waits for a CPU, so the bound holds on a
// machine running five test suites at once.
package threadcpu

import (
	"runtime"
	"time"
)

// Of runs f on one OS thread and gives the CPU time that thread spent
// in it. Garbage collection that f's allocations cause on other threads
// is not counted; the share f helps with on its own thread is.
func Of(f func()) time.Duration {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	start := now()
	f()
	return now() - start
}
