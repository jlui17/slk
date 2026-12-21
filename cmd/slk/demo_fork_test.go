package main

import (
	"reflect"
	"runtime"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
)

// demoSkipsTimers makes runDemoCmd drop a timer (tea.Tick, tea.Every)
// where it waits up to half a second for every command. Set it with
// skipDemoTimers.
var demoSkipsTimers bool

// skipDemoTimers is for a test that needs no timer's message: the app's
// sixel clear (0.7 s) and a toast's clear (3 s) come after runDemoCmd
// stops waiting anyway, so each one only held the test half a second.
func skipDemoTimers(t *testing.T) {
	demoSkipsTimers = true
	t.Cleanup(func() { demoSkipsTimers = false })
}

func skipDemoTimer(cmd tea.Cmd) bool {
	if !demoSkipsTimers {
		return false
	}
	name := runtime.FuncForPC(reflect.ValueOf(cmd).Pointer()).Name()
	return strings.HasPrefix(name, "charm.land/bubbletea/v2.Tick") || strings.HasPrefix(name, "charm.land/bubbletea/v2.Every")
}
