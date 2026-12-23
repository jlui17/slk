package pinned

import (
	"testing"
	"time"
)

func TestTheSessionsLineCountsAndNamesTheMostUrgent(t *testing.T) {
	s := func(st SessionState) Session { return Session{State: st} }
	cases := []struct {
		name string
		ss   []Session
		text string
		top  Kind
	}{
		{"none", nil, "", ""},
		{"no session in the list", []Session{s(NoSession)}, "", ""},
		{"one following", []Session{s(StateFollowing)}, "1 session", KindFollowing},
		{"asks before working and following", []Session{s(StateFollowing), s(StateWorking), s(StateAsks)}, "3 sessions", KindSessionWaits},
		{"working before following", []Session{s(StateFollowing), s(StateWorking)}, "2 sessions", KindSessionWorking},
		{"stopped ones are not counted while one runs", []Session{s(StateStopped), s(StateFollowing), s(StateStopped)}, "1 session", KindFollowing},
		// The count says stopped: no word repeats it.
		{"one stopped", []Session{s(StateStopped)}, "1 stopped session", ""},
		{"two stopped", []Session{s(StateStopped), s(StateStopped)}, "2 stopped sessions", ""},
		{"halted before asks", []Session{s(StateAsks), {State: StateHalted, Since: at(16, 2, 1)}}, "2 sessions", KindHalted},
	}
	for _, c := range cases {
		text, top := SessionsLine(c.ss, now)
		if text != c.text || top.Kind != c.top {
			t.Errorf("%s: %q %q, want %q %q", c.name, text, top.Kind, c.text, c.top)
		}
	}
}

func TestASessionsStartIsSaidOnlyWhenKnown(t *testing.T) {
	cases := []struct {
		at   time.Time
		want string
	}{
		{time.Time{}, ""},
		{now.Add(-20 * time.Second), "started a moment ago"},
		{now.Add(-12 * time.Minute), "started 12 min ago"},
		{now.Add(-3 * time.Hour), "started 3 h ago"},
	}
	for _, c := range cases {
		if got := SessionStarted(Session{State: StateFollowing, StartedAt: c.at}, now); got != c.want {
			t.Errorf("started at %v: %q, want %q", c.at, got, c.want)
		}
	}
}

// Stage 2 cannot read what the session asks: the row and the line above
// the box say it asks in its pane, and the line's button shows it.
func TestASessionThatAsksSomethingSlkCannotReadSaysWhereItIs(t *testing.T) {
	ask := th("a", session(StateAsks, at(9, 58, 0)))
	if got, want := ThirdLineOf(ask, now), (ThirdLine{By: "Session:", Text: "asks you something in its pane.", Lines: 2}); got != want {
		t.Errorf("third line: %+v", got)
	}
	if got, want := SessionLineOf(ask, now), (SessionLine{Lead: "Your Claude Code session asks you something in its pane.", Button: "Show"}); got != want {
		t.Errorf("line above the box: %+v", got)
	}
	if got := WordOf(ask, now); got.Kind != KindSessionWaits || got.Text != "Waits for you" {
		t.Errorf("row word: %+v", got)
	}
}
