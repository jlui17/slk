package ui

import (
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// slk's state that fixes a later change of its place is part of the
// place (pagePlace's deferredMoves), so the counter moves in the update
// that sets the move up, under whoever set it up, and not only where it
// lands. These lists are every field of App, and of the ui structs it
// holds, whose name or type says it holds something for later: each is
// either in the place or not a move, with the reason.

// deferredLooking is what a field's name or its type's name has when it
// holds something for later.
var deferredLooking = regexp.MustCompile(`(?i)pending|later|after|deferred|queued|scheduled|inflight`)

// deferredInPlace is every such field that fixes a later change of
// slk's place, and how a test sets it.
var deferredInPlace = map[string]func(a *App){
	"threadCloseAfterUpload": func(a *App) { a.threadCloseAfterUpload = true },
	"pendingLinkNav":         func(a *App) { a.pendingLinkNav = &pendingLinkNav{} },
	"startupLinkNav":         func(a *App) { a.startupLinkNav = &pendingLinkNav{} },
	"pendingFinderPermalink": func(a *App) { a.pendingFinderPermalink = &pendingFinderPermalink{} },
	"newMessageInFlightID":   func(a *App) { a.newMessageInFlightID = 1 },
}

// deferredNotMoves is every other such field, and why it fixes no later
// change of slk's place.
var deferredNotMoves = []struct{ field, why string }{
	{"appShortcuts.after", "how the shortcut dialog's timers are made (tests set it)"},
	{"appHome.after", "how the Home's timers are made (tests set it)"},
	{"pinnedThreads.after", "how the pinned threads' timer is made (tests set it)"},
	{"threadPage.looks.flushScheduled", "a flush of what the page reports it looks at"},
	{"threadPage.linkNav", "the page's copy of pendingLinkNav while the link is the page's (it keeps slk's focus); pendingLinkNav is the move"},
	{"threadPage.closeLater", "the message the put-off close runs as; threadCloseAfterUpload is the move"},
	{"threadPage.navLanding.nav", "the navigation an outcome waits for; pendingLinkNav is the move"},
	{"pendingForward", "the message a forward sends; the forward goes to another conversation and slk stays"},
	{"pendingDownloads", "downloads under way"},
	{"pendingDownloadFailures", "downloads' failures, held for one toast"},
	{"pendingWinCmd", "a ctrl+w chord: the next terminal key finishes it, in that key's own update (it moves focus, not the place)"},
	{"pendingTop", "a gg chord: the next terminal key finishes it, and it scrolls"},
	{"pendingMark", "an m chord: the next terminal key sets a mark"},
	{"pendingJumpMark", "a ' chord: the next terminal key jumps, in that key's own update, which is the terminal's"},
	{"threadsListFetchScheduled", "a fetch of the Threads list"},
	{"pendingChannelMark", "a read mark staged for Slack"},
	{"pendingThreadMark", "a read mark staged for Slack"},
	{"markFlushScheduled", "the flush of read marks to Slack"},
	{"pendingThreadFetchGen", "the debounced fetch of a thread's replies: the thread panel shows the thread at once (openSelectedThreadCmd)"},
	{"pendingChannelSearchGen", "the channel finder's search"},
	{"emojiInvalidatePending", "the emoji cache's refresh"},
	{"stayInInsertAfterSend", "a setting"},
	{"follows.cfg.ContinueAfterRestart", "a setting"},
	{"pendingTheme", "a theme's save"},
	{"selfSend.pendingByChannel", "slk's own sends waiting for their echo"},
	{"drag.pendingX", "a drag's coalesced moves: a selection or a scroll"},
	{"drag.pendingY", "a drag's coalesced moves: a selection or a scroll"},
	{"drag.hasPending", "a drag's coalesced moves: a selection or a scroll"},
	{"drag.flushScheduled", "a drag's coalesced moves: a selection or a scroll"},
	{"sixelInitialClearScheduled", "a sixel screen clear"},
	{"scrollPending", "a held key's coalesced scroll, which moves the selection, not the place"},
	{"scrollFlushScheduled", "a held key's coalesced scroll, which moves the selection, not the place"},
	{"channelFetchInFlight", "the conversation whose load is still expected: slk has switched already, and the load replaces its messages and says whether a jump into it is final"},
	{"drafts.inflight", "drafts on their way to Slack"},
	{"threadPage.pinnedWrites.queued", "a count, while a page action's do runs, of the writes it queued to the pinned threads' store"},
	{"asyncPaste.inFlight", "a clipboard read: its paste goes into the box"},
	{"agentSidebar.workingJudge.inFlightState", "the agent row's verdict being asked for"},
}

// deferredFields is every field of App, and of the ui structs it holds
// (embedded, by value or by pointer), whose name or type's name looks
// deferred, by its path from App.
func deferredFields() []string {
	ui := reflect.TypeFor[App]().PkgPath()
	seen := map[reflect.Type]bool{}
	var out []string
	var walk func(typ reflect.Type, path string)
	walk = func(typ reflect.Type, path string) {
		if seen[typ] {
			return
		}
		seen[typ] = true
		for i := range typ.NumField() {
			f := typ.Field(i)
			ft := f.Type
			for ft.Kind() == reflect.Pointer {
				ft = ft.Elem()
			}
			if ft == reflect.TypeFor[pagePlace]() {
				continue // the place's copy of these, as of the last commit
			}
			at := path
			if !f.Anonymous {
				at = strings.TrimPrefix(path+"."+f.Name, ".")
				if deferredLooking.MatchString(f.Name) || deferredLooking.MatchString(ft.Name()) {
					out = append(out, at)
				}
			}
			if ft.Kind() == reflect.Struct && ft.PkgPath() == ui {
				walk(ft, at)
			}
		}
	}
	walk(reflect.TypeFor[App](), "")
	slices.Sort(out)
	return out
}

// Every field that looks deferred is in slk's place or on the list of
// those that are not moves, and each one in the place moves it.
func TestDeferredMovesArePartOfThePlace(t *testing.T) {
	found := deferredFields()
	notMoves := map[string]bool{}
	for _, d := range deferredNotMoves {
		notMoves[d.field] = true
	}
	for _, f := range found {
		_, inPlace := deferredInPlace[f]
		notMove := notMoves[f]
		switch {
		case inPlace && notMove:
			t.Errorf("%s is on both lists", f)
		case !inPlace && !notMove:
			t.Errorf("%s looks like state for later: put it in pagePlace's deferredMoves if it fixes a later change of slk's place, else in deferredNotMoves with the reason", f)
		}
	}
	for f := range deferredInPlace {
		if !slices.Contains(found, f) {
			t.Errorf("deferredInPlace names %s, which is no field of App's that looks deferred", f)
		}
	}
	for f := range notMoves {
		if !slices.Contains(found, f) {
			t.Errorf("deferredNotMoves names %s, which is no field of App's that looks deferred", f)
		}
	}
	for f, set := range deferredInPlace {
		a := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
		before := a.pagePlace()
		set(a)
		if a.pagePlace() == before {
			t.Errorf("setting %s leaves slk's place as it was: pagePlace does not hold it", f)
		}
	}
}
