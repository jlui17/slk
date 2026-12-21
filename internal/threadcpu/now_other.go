//go:build !unix

package threadcpu

import "time"

var start = time.Now()

// now falls back to the wall clock where there is no per-thread CPU
// clock.
func now() time.Duration { return time.Since(start) }
