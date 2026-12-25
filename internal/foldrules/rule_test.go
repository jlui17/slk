package foldrules

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

// review is the rule the tests start from: an app's review updates in
// one channel.
func review() Rule {
	return Rule{Name: "Review updates", On: true, Where: WhereChannel, ChannelID: "C0KIOSK01",
		SenderStarts: "Claude [reviewing", FromApp: true, Show: ShowAfterFirstSentence}
}

func TestChecked_TakesARuleAndTrimsIt(t *testing.T) {
	r := review()
	r.Name = "  Review updates \n"
	r.SenderStarts = " Claude [reviewing  "
	r.ThreadTS = "1765400000.000100" // a channel's rule has no thread
	r.Show = ""
	got, err := r.Checked()
	if err != nil {
		t.Fatal(err)
	}
	want := review()
	want.Show = ShowStart
	if got != want {
		t.Errorf("checked is\n%+v, want\n%+v", got, want)
	}
	again, err := got.Checked()
	if err != nil || again != got {
		t.Errorf("checking a checked rule gave %+v (err %v), want it unchanged", again, err)
	}
}

func TestChecked_ARuleForEveryChannelKeepsNoPlace(t *testing.T) {
	r := review()
	r.Where, r.ThreadTS = WhereEverywhere, "1765400000.000100"
	got, err := r.Checked()
	if err != nil {
		t.Fatal(err)
	}
	if got.ChannelID != "" || got.ThreadTS != "" {
		t.Errorf("a rule for every channel kept the place %q %q", got.ChannelID, got.ThreadTS)
	}
}

func TestChecked_RefusesWhatARuleMayNotBe(t *testing.T) {
	long := strings.Repeat("a", MaxWords+1)
	for name, tc := range map[string]struct {
		change func(*Rule)
		field  string
	}{
		"no name":                          {func(r *Rule) { r.Name = "   " }, "name"},
		"a name too long":                  {func(r *Rule) { r.Name = strings.Repeat("n", MaxName+1) }, "name"},
		"a name of two lines":              {func(r *Rule) { r.Name = "Review\nupdates" }, "name"},
		"a name with an escape":            {func(r *Rule) { r.Name = "Review\x1b[31m" }, "name"},
		"a name that turns text around":    {func(r *Rule) { r.Name = "Review\u202eupdates" }, "name"},
		"a name that is not text":          {func(r *Rule) { r.Name = "Review\xff" }, "name"},
		"no condition":                     {func(r *Rule) { r.SenderStarts, r.FromApp = "", false }, ""},
		"only spaces for a condition":      {func(r *Rule) { r.SenderStarts, r.FromApp = "  ", false }, ""},
		"both conditions on the name":      {func(r *Rule) { r.SenderIs = "Deploy notices" }, "sender_is"},
		"words too long":                   {func(r *Rule) { r.TextStarts = long }, "text_starts"},
		"contains too long":                {func(r *Rule) { r.TextContains = long }, "text_contains"},
		"a name with a tab":                {func(r *Rule) { r.SenderIs, r.SenderStarts = "Deploy\tnotices", "" }, "sender_is"},
		"a pattern that does not compile":  {func(r *Rule) { r.TextMatches = "round (" }, "text_matches"},
		"a pattern too long":               {func(r *Rule) { r.TextMatches = strings.Repeat("a", MaxPattern+1) }, "text_matches"},
		"a pattern Go's regexp has not":    {func(r *Rule) { r.TextMatches = `(?=round)` }, "text_matches"},
		"a pattern with a tab in it":       {func(r *Rule) { r.TextMatches = "round\t[0-9]" }, "text_matches"},
		"a pattern of two lines":           {func(r *Rule) { r.TextMatches = "round\n[0-9]" }, "text_matches"},
		"a pattern with a NUL":             {func(r *Rule) { r.TextMatches = "round\x00" }, "text_matches"},
		"a pattern that turns text around": {func(r *Rule) { r.TextMatches = "round\u202e[0-9]" }, "text_matches"},
		"a pattern with a space unseen":    {func(r *Rule) { r.TextMatches = "round\u200b[0-9]" }, "text_matches"},
		"an unknown where":                 {func(r *Rule) { r.Where = "workspace" }, "where"},
		"no where":                         {func(r *Rule) { r.Where = "" }, "where"},
		"a channel's rule with no channel": {func(r *Rule) { r.ChannelID = "" }, "where"},
		"a channel that is no id":          {func(r *Rule) { r.ChannelID = "C0KIOSK01'; DROP" }, "where"},
		"a thread's rule with no thread":   {func(r *Rule) { r.Where = WhereThread }, "where"},
		"a thread that is no timestamp":    {func(r *Rule) { r.Where, r.ThreadTS = WhereThread, "yesterday" }, "where"},
		"an unknown show":                  {func(r *Rule) { r.Show = "end" }, "show"},
		"an id that is none":               {func(r *Rule) { r.ID = "../../etc" }, "id"},
	} {
		r := review()
		tc.change(&r)
		_, err := r.Checked()
		var refusal *Refusal
		if !errors.As(err, &refusal) {
			t.Errorf("%s: taken (err %v), want it refused", name, err)
			continue
		}
		if refusal.Field != tc.field {
			t.Errorf("%s: refused for the field %q, want %q (%s)", name, refusal.Field, tc.field, refusal.Why)
		}
		if refusal.Why == "" || strings.ContainsAny(refusal.Why, "\n\x1b") {
			t.Errorf("%s: the refusal reads %q, want one plain sentence", name, refusal.Why)
		}
	}
}

// A pattern is plain text on one line like a rule's other words: what
// it may not hold literally it holds as an escape, which the regular
// expression reads as the character.
func TestChecked_APatternWritesATabAsItsEscape(t *testing.T) {
	r := review()
	r.TextMatches = `round\t[0-9]\x{200b}`
	got, err := r.Checked()
	if err != nil {
		t.Fatalf("a pattern of escapes is refused: %v", err)
	}
	if !Compile([]Rule{got}).Reaches(Place{ChannelID: got.ChannelID}) {
		t.Fatal("the rule reaches nothing")
	}
	m := Message{Sender: "Claude [reviewing PR 4127]", FromApp: true, Text: TextOf("round\t2\u200b is done")}
	if _, ok := Compile([]Rule{got}).Match(Place{ChannelID: got.ChannelID}, m); !ok {
		t.Error("the escapes do not match the tab and the unseen space of a message")
	}
	if says := Sentence(got, "#kiosk-app"); strings.IndexFunc(says, notPlain) >= 0 {
		t.Errorf("the rule's sentence carries a character that is not plain text: %q", says)
	}
}

// The refusal of a pattern says what is wrong and does not repeat the
// pattern: the reader has it in front of him.
func TestChecked_APatternsRefusalDoesNotRepeatThePattern(t *testing.T) {
	r := review()
	r.TextMatches = "round ((("
	_, err := r.Checked()
	if err == nil || strings.Contains(err.Error(), "(((") {
		t.Errorf("the refusal is %v, want one without the pattern", err)
	}
}

func TestDecode_ReadsARuleAndChecksIt(t *testing.T) {
	data, _ := json.Marshal(review())
	got, err := Decode(data)
	if err != nil || got != review() {
		t.Fatalf("decoded %+v (err %v), want %+v", got, err, review())
	}
	if got, err := Decode(append(data, " \n"...)); err != nil || got != review() {
		t.Errorf("a rule with a line break after it decoded as %+v (err %v)", got, err)
	}
	for name, bad := range map[string]string{
		"a field a rule has not":  `{"name":"Review updates","on":true,"where":"everywhere","from_app":true,"show":"start","action":"reply"}`,
		"two rules":               string(data) + string(data),
		"a list":                  `[` + string(data) + `]`,
		"a brace after the rule":  string(data) + `}`,
		"a bracket after it":      string(data) + `]`,
		"a word after it":         string(data) + ` true`,
		"no rule":                 ``,
		"a rule Checked refuses":  `{"name":"Review updates","on":true,"where":"everywhere","show":"start"}`,
		"a field of another kind": `{"name":"Review updates","on":"yes","where":"everywhere","from_app":true}`,
		"longer than a rule":      `{"name":"` + strings.Repeat("n", maxJSON) + `"}`,
	} {
		if r, err := Decode([]byte(bad)); err == nil {
			t.Errorf("%s: decoded as %+v, want it refused", name, r)
		}
	}
}

// The longest rule a reader can write fits in what Decode reads.
func TestDecode_TheLongestRuleFits(t *testing.T) {
	wide := "\U0001F6B2" // four bytes
	r := Rule{ID: "3f9a1c2e", Name: strings.Repeat(wide, MaxName), On: true, Where: WhereThread, ChannelID: "C0KIOSK01", ThreadTS: "1765400000.000100",
		SenderStarts: strings.Repeat(wide, MaxWords), FromApp: true, FromAnotherChannel: true,
		TextStarts: strings.Repeat(wide, MaxWords), TextContains: strings.Repeat(wide, MaxWords),
		TextMatches: strings.Repeat("a", MaxPattern), Show: ShowAfterFirstSentence}
	data, _ := json.Marshal(r)
	if got, err := Decode(data); err != nil || got != r {
		t.Errorf("the longest rule (%d bytes) was refused: %v", len(data), err)
	}
}
