package foldrules

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestLine(t *testing.T) {
	for name, tc := range map[string]struct{ text, show, want string }{
		"from the start, on one line":   {"Round 1 is clean.\n\n  One question   for the author.", ShowStart, "Round 1 is clean. One question for the author."},
		"after the first sentence":      {"From the reviewer of PR 4127. Round 1 is clean. One question.", ShowAfterFirstSentence, "Round 1 is clean. One question."},
		"a sentence that ends a line":   {"From the reviewer of PR 4127.\nRound 1 is clean.", ShowAfterFirstSentence, "Round 1 is clean."},
		"a question":                    {"Ready? Round 2 started.", ShowAfterFirstSentence, "Round 2 started."},
		"one sentence shows whole":      {"Round 1 is clean.", ShowAfterFirstSentence, "Round 1 is clean."},
		"no sentence end shows whole":   {"Round 1 is clean", ShowAfterFirstSentence, "Round 1 is clean"},
		"a dot inside a number is none": {"Version 4.1 is out. Round 2 started.", ShowAfterFirstSentence, "Round 2 started."},
		"no text":                       {"  \n ", ShowAfterFirstSentence, ""},
		// The line an app ends a message with when it posts it from
		// another channel is not the message's own words.
		"ends before Sent by":               {"From the reviewer of PR 4127. Round 1 is clean.\nSent by Claude in #code-review · thread", ShowAfterFirstSentence, "Round 1 is clean."},
		"one sentence over Sent by":         {"Approved after round 3.\n\nSent by Claude in #code-review · thread\n", ShowAfterFirstSentence, "Approved after round 3."},
		"from the start, before Sent by":    {"Approved after round 3.\nSent by Claude in #code-review", ShowStart, "Approved after round 3."},
		"Sent by alone is the line":         {"Sent by Claude in #code-review · thread", ShowStart, "Sent by Claude in #code-review · thread"},
		"Sent by inside a line is its text": {"Round 1 is clean. Sent by Claude in #code-review", ShowStart, "Round 1 is clean. Sent by Claude in #code-review"},
		"Sent by not last is its text":      {"Sent by Claude in #code-review\nRound 1 is clean.", ShowStart, "Sent by Claude in #code-review Round 1 is clean."},
	} {
		if got := Line(tc.text, tc.show); got != tc.want {
			t.Errorf("%s: %q, want %q", name, got, tc.want)
		}
	}
}

func TestLine_IsCutAtACharacter(t *testing.T) {
	got := Line(strings.Repeat("é🚲", MaxLine), ShowStart)
	if n := utf8.RuneCountInString(got); n != MaxLine || !utf8.ValidString(got) {
		t.Errorf("the line is %d characters (valid %v), want %d whole ones", n, utf8.ValidString(got), MaxLine)
	}
}

func TestKey(t *testing.T) {
	r := review()
	for sender, want := range map[string]string{
		"Claude [reviewing PR 4127]":  "PR 4127",
		"Claude [reviewing (PR 4131)": "PR 4131",
		"Claude [reviewing":           "",
		"Noor Haddad":                 "",
	} {
		if got := Key(r, sender); got != want {
			t.Errorf("%q: the key is %q, want %q", sender, got, want)
		}
	}
	r.SenderStarts, r.SenderIs = "", "Claude [reviewing PR 4127]"
	if got := Key(r, "Claude [reviewing PR 4127]"); got != "" {
		t.Errorf("a rule on the whole name has the key %q, want none", got)
	}
}

func TestLike_TakesTheNameUpToItsFirstNumber(t *testing.T) {
	for sender, want := range map[string]Rule{
		"Claude [reviewing PR 4127]": {SenderStarts: "Claude [reviewing"},
		"Deploy bot #12":             {SenderStarts: "Deploy bot"},
		"Build 7 of 9":               {SenderStarts: "Build"},
		"release-train-3":            {SenderStarts: "release-train-"},
		"Ticket ENG-204 watcher":     {SenderStarts: "Ticket"},
		"Deploy notices":             {SenderIs: "Deploy notices"},
		"Noor Haddad ":               {SenderStarts: "Noor Haddad"},
		"4127 watcher":               {SenderIs: "4127 watcher"},
		// A name with a character a rule's words may not hold is cut
		// before it: an emoji's variation selector, its joiner, a space
		// that is not " ".
		"Deploy Bot \u2699\ufe0f":             {SenderStarts: "Deploy Bot \u2699"},
		"Ops \U0001F468\u200d\U0001F4BB":      {SenderStarts: "Ops \U0001F468"},
		"Deploy\u00a0Bot":                     {SenderStarts: "Deploy"},
		"Deploy  Bot":                         {SenderIs: "Deploy  Bot"},
		strings.Repeat("n", MaxWords) + "ame": {SenderStarts: strings.Repeat("n", MaxWords)},
		// Nothing of these names can be kept: no condition on the sender.
		"\ufe0f":       {},
		" Noor Haddad": {},
	} {
		got := Like(sender, true)
		if got.SenderStarts != want.SenderStarts || got.SenderIs != want.SenderIs || !got.FromApp || !got.On || got.Show != ShowStart {
			t.Errorf("%q: like it is %+v, want the name %+v, from an app, on, from the start", sender, got, want)
		}
	}
	if got := Like("Noor Haddad", false); got.FromApp {
		t.Error("a person's message gave a rule that it is from an app")
	}
}

// The rule Like gives matches the message it was made from, and keys it
// by what the name went on with.
func TestLike_MatchesTheMessageItCameFrom(t *testing.T) {
	for _, sender := range []string{"Claude [reviewing PR 4127]", "Deploy notices", "Build 7 of 9", "4127 watcher",
		"Deploy Bot \u2699\ufe0f", "Ops \U0001F468\u200d\U0001F4BB", "Deploy\u00a0Bot", "Deploy  Bot", "Noor Haddad ",
		strings.Repeat("n", MaxWords) + "ame", "\ufe0f", " Noor Haddad", "\u200d 12"} {
		r := Like(sender, true)
		r.Name, r.Where = "Like it", WhereEverywhere
		if _, err := r.Checked(); err != nil {
			t.Errorf("the rule like %q is refused: %v", sender, err)
		}
		if _, ok := match(t, r, kiosk, Message{Sender: sender, FromApp: true}); !ok {
			t.Errorf("the rule like %q does not match it", sender)
		}
	}
	r := Like("Claude [reviewing PR 4127]", true)
	if got := Key(r, "Claude [reviewing PR 4131]"); got != "PR 4131" {
		t.Errorf("the key of the next message is %q, want PR 4131", got)
	}
}

func TestSentence(t *testing.T) {
	r := review()
	for name, tc := range map[string]struct {
		change func(*Rule)
		want   string
	}{
		"two conditions": {func(*Rule) {}, "The sender's name starts with “Claude [reviewing” and it is from an app, in #kiosk-app."},
		"one condition":  {func(r *Rule) { r.SenderStarts = "" }, "It is from an app, in #kiosk-app."},
		"every condition": {func(r *Rule) {
			r.FromAnotherChannel, r.TextStarts, r.TextContains, r.TextMatches = true, "From the reviewer", "round", `round \d+`
		}, "The sender's name starts with “Claude [reviewing”, it is from an app, it was sent from another channel, the text starts with “From the reviewer”, the text contains “round” and the text matches “round \\d+”, in #kiosk-app."},
		"the whole name": {func(r *Rule) { r.SenderStarts, r.SenderIs, r.FromApp = "", "Deploy notices", false }, "The sender's name is exactly “Deploy notices”, in #kiosk-app."},
		"one thread":     {func(r *Rule) { r.Where, r.ThreadTS = WhereThread, "1765400000.000100" }, "The sender's name starts with “Claude [reviewing” and it is from an app, in one thread of #kiosk-app."},
		"every channel":  {func(r *Rule) { r.Where = WhereEverywhere }, "The sender's name starts with “Claude [reviewing” and it is from an app, in every channel."},
		"no condition":   {func(r *Rule) { r.SenderStarts, r.FromApp = "", false }, "No condition is chosen yet."},
	} {
		r := r
		tc.change(&r)
		if got := Sentence(r, "#kiosk-app"); got != tc.want {
			t.Errorf("%s:\n%s, want\n%s", name, got, tc.want)
		}
	}
	if got := Sentence(r, ""); !strings.HasSuffix(got, "in C0KIOSK01.") {
		t.Errorf("with no name for the channel the sentence is %q, want it to end with the channel's id", got)
	}
}

func TestReach(t *testing.T) {
	thread := Rule{Where: WhereThread, ChannelID: "C0DEPLOYS", ThreadTS: "1765400000.000100"}
	for _, c := range []struct {
		rule                Rule
		conversation, title string
		here                bool
		want                string
	}{
		{review(), "#kiosk-app", "", false, "#kiosk-app"},
		{review(), "", "", false, "C0KIOSK01"},
		{Rule{Where: WhereEverywhere}, "", "", false, "every channel"},
		{thread, "#deploys", "Planner database: nightly backups", true, "this thread"},
		{thread, "#deploys", "Planner database: nightly backups", false, "the thread “Planner database: nightly…”"},
		{thread, "#deploys", "Nightly backups", false, "the thread “Nightly backups”"},
		{thread, "#deploys", "Internationalisation-of-the-whole-planner", false, "the thread “Internationalisation-of-th…”"},
		{thread, "#deploys", "", false, "one thread of #deploys"},
	} {
		if got := Reach(c.rule, c.conversation, c.title, c.here); got != c.want {
			t.Errorf("Reach(%+v, %q, %q, %v) is %q, want %q", c.rule, c.conversation, c.title, c.here, got, c.want)
		}
	}
}

func TestShort(t *testing.T) {
	for _, c := range []struct {
		rule Rule
		want string
	}{
		{review(), "sender starts with “Claude [reviewing” · from an app"},
		{Rule{SenderIs: "Customs feed", TextStarts: "Holds today", FromApp: true}, "sender is “Customs feed” · text starts with “Holds today” · from an app"},
		{Rule{TextContains: "gate pass", FromAnotherChannel: true}, "text contains “gate pass” · sent from another channel"},
		{Rule{TextMatches: `^berth \d+`}, "text matches “^berth \\d+”"},
		{Rule{}, ""},
	} {
		if got := Short(c.rule); got != c.want {
			t.Errorf("Short(%+v) is %q, want %q", c.rule, got, c.want)
		}
	}
}

func TestWithLike_AddsTheMessagesConditionsToTheRules(t *testing.T) {
	r := Rule{Name: "Review updates", TextContains: "round"}.WithLike("Claude [reviewing PR 4127]", true)
	if r.SenderStarts != "Claude [reviewing" || !r.FromApp || r.TextContains != "round" || r.Name != "Review updates" {
		t.Errorf("a rule on the text, like the message, is %+v", r)
	}
	r = Rule{SenderIs: "Claude"}.WithLike("Claude [reviewing PR 4127]", false)
	if r.SenderIs != "Claude" || r.SenderStarts != "" || r.FromApp {
		t.Errorf("a rule on the name, like a person's message, is %+v, want its own name kept", r)
	}
	r = Rule{FromApp: true}.WithLike("Noor Haddad", false)
	if r.SenderIs != "Noor Haddad" || !r.FromApp {
		t.Errorf("a rule for an app's messages, like a person's, is %+v", r)
	}
}
