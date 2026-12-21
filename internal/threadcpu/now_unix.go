//go:build unix

package threadcpu

import (
	"time"

	"golang.org/x/sys/unix"
)

// now is the calling thread's CPU clock.
func now() time.Duration {
	var ts unix.Timespec
	if err := unix.ClockGettime(unix.CLOCK_THREAD_CPUTIME_ID, &ts); err != nil {
		panic(err)
	}
	return time.Duration(ts.Nano())
}
