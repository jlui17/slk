package pinned

import "testing"

func TestTheTabsTitleFollowsTheMostUrgentThread(t *testing.T) {
	label := th("label", title("Fix the label wrap"), halted("the Mac went to sleep", at(16, 2, 1)))
	refund := th("refund", title("Refund flow for cancelled rides"), halted("it could not reach the API", at(9, 20, 0)), newest(at(9, 20, 0)))
	signoff := th("signoff", title("Sign-off for 4.8.2"), mention("Ines Okafor", "can you sign off?", at(9, 12, 0)))
	asking := th("asking", title("Keep queued rentals offline"), asks("May I clear it?", at(9, 50, 0)))
	quiet := th("quiet", title("Friday ride on the new route"))
	cases := []struct {
		name string
		ts   []Thread
		want string
	}{
		{"a halted session names its thread and how many more need him",
			[]Thread{label, signoff, asking, quiet}, "▲ Session halted: Fix the label wrap (+2)"},
		{"the newest halt leads when two are halted",
			[]Thread{label, refund, quiet}, "▲ Session halted: Refund flow for cancelled rides (+1)"},
		{"a halted session alone", []Thread{label, quiet}, "▲ Session halted: Fix the label wrap"},
		{"threads need him, none halted", []Thread{signoff, asking, quiet}, "(2) Keep queued rentals offline"},
		{"nothing needs him", []Thread{quiet}, "Keep queued rentals offline"},
		{"a snoozed thread with a halt does not count", []Thread{th("s", halted("the Mac went to sleep", now), untilWoken())}, "Keep queued rentals offline"},
	}
	for _, c := range cases {
		if got := TabTitle(c.ts, "Keep queued rentals offline", now); got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

func TestHerdrReportsTheMostUrgentPinnedThread(t *testing.T) {
	label := th("label", title("Fix the label wrap"), halted("the Mac went to sleep", at(16, 2, 1)))
	labelAndAsk := th("label", title("Fix the label wrap"), halted("the Mac went to sleep", at(16, 2, 1)), asks("Two lines or one?", at(9, 58, 0)))
	signoff := th("signoff", title("Sign-off for 4.8.2"), mention("Ines Okafor", "can you sign off?", at(9, 12, 0)))
	asking := th("asking", title("Keep queued rentals offline"), asks("May I clear it?", at(9, 50, 0)))
	sessionAsks := th("session", title("Keep the kiosk screen on"), session(StateAsks, at(9, 0, 0)))
	working := th("working", title("Write the kiosk reset guide"), agent(AgentWorking))
	no := Options{HaltRingsHerdr: false}
	yes := DefaultOptions()
	cases := []struct {
		name  string
		ts    []Thread
		o     Options
		state AgentState
		text  string
		ok    bool
	}{
		{"a halted session rings herdr", []Thread{signoff, label, asking}, yes, AgentBlocked, "Session halted 18 h: Fix the label wrap", true},
		{"its session asks", []Thread{signoff, sessionAsks}, yes, AgentBlocked, "Waits for you: Keep the kiosk screen on", true},
		{"Slack's agent asks", []Thread{signoff, asking, working}, yes, AgentBlocked, "Waits for you: Keep queued rentals offline", true},
		{"a mention", []Thread{signoff, working}, yes, AgentBlocked, "Mentioned you: Sign-off for 4.8.2", true},
		{"nothing needs him, an agent works: slk reports its tracked thread", []Thread{working}, yes, AgentNone, "", false},
		{"nothing pinned", nil, yes, AgentNone, "", false},
		{"without the pick a halt leaves herdr to the other threads", []Thread{label, signoff}, no, AgentBlocked, "Mentioned you: Sign-off for 4.8.2", true},
		{"without the pick a halt alone reports nothing", []Thread{label, working}, no, AgentNone, "", false},
		{"without the pick the halted thread still counts for Slack's ask", []Thread{labelAndAsk, signoff}, no, AgentBlocked, "Waits for you: Fix the label wrap", true},
	}
	for _, c := range cases {
		state, text, ok := HerdrEntry(c.ts, now, c.o)
		if state != c.state || text != c.text || ok != c.ok {
			t.Errorf("%s: %q %q %v, want %q %q %v", c.name, state, text, ok, c.state, c.text, c.ok)
		}
	}
}

// The plan's decision 4: when the last pinned thread that needs him is
// read, the entry gives way to the tracked agent thread's own report.
// If that report is idle, herdr sees blocked then idle, which it reads
// as a finished turn, and may light its "done" dot once.
func TestHerdrEntryGivesWayToTheTrackedThreadWhenNothingNeedsHim(t *testing.T) {
	signoff := th("signoff", title("Sign-off for 4.8.2"))
	steps := []struct {
		what string
		ts   []Thread
		want string
		ok   bool
	}{
		{"nothing needs him: slk reports its tracked thread", []Thread{signoff}, "", false},
		{"a mention arrives: blocked", []Thread{with([]Thread{signoff}, "signoff", mention("Ines Okafor", "can you sign off?", now))[0]}, "Mentioned you: Sign-off for 4.8.2", true},
		{"he reads it: slk reports its tracked thread again", []Thread{signoff}, "", false},
	}
	for _, s := range steps {
		_, text, ok := HerdrEntry(s.ts, now, DefaultOptions())
		if text != s.want || ok != s.ok {
			t.Errorf("%s: %q %v", s.what, text, ok)
		}
	}
}
