package gui

import (
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
)

// A person's mention is a button naming the person by id, in mrkdwn and
// in rich text alike, and MentionedPerson finds exactly the people a
// message draws as mentions: not its author, not a name in its text, not
// a usergroup.
func TestMentionedPerson(t *testing.T) {
	m := core.MessageItem{TS: "1.0", UserID: "U5", UserName: "Owen", Text: "ask <@U1> and <!subteam^S1|@oncall>, not U2",
		Blocks: []blocks.Block{blocks.RichTextBlock{Elements: []slack.RichTextElement{&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionUserElement{UserID: "U3"},
		}}}}}}
	for id, want := range map[string]bool{"U1": false, "U3": true, "U2": false, "U5": false, "S1": false, "": false} {
		if got := MentionedPerson(m, id); got != want {
			t.Errorf("MentionedPerson(%q) = %v, want %v", id, got, want)
		}
	}
	m.Blocks = nil // with no blocks, the text draws
	if !MentionedPerson(m, "U1") || MentionedPerson(m, "U3") {
		t.Error("the text's mention is not found, or the dropped block's is")
	}
	if got := personMention(`U1" onclick="x`, "@<b>"); got != `<button type="button" class="mention" data-user="U1&#34; onclick=&#34;x">@&lt;b&gt;</button>` {
		t.Errorf("personMention escapes nothing: %s", got)
	}
}

// The card is slk's words, every one escaped, and its email only on the
// card. The zero card empties the part.
func TestProfileCardEscapes(t *testing.T) {
	const bad = `<img src=x onerror="alert(1)">`
	c := Card{ID: "k1", TeamID: "T1", UserID: "U1", Name: bad, Heading: bad, Presence: "away", Line2: bad, Title: bad,
		Huddle: bad, Status: bad, DND: bad, LocalTime: bad, Email: bad, Phone: bad, SlackURL: "https://acme.slack.com/team/U1"}
	got := renderCard(c)
	if strings.Contains(got, "<img") || strings.Count(got, "&lt;img") != 10 {
		t.Errorf("the card holds markup, or lacks a field:\n%s", got)
	}
	for _, want := range []string{`data-email="true"`, `<span>Away</span>`, `<dt>Email</dt>`, `data-url="https://acme.slack.com/team/U1"`} {
		if !strings.Contains(got, want) {
			t.Errorf("the card lacks %s:\n%s", want, got)
		}
	}
	c.Loading = true
	if got := renderCard(c); strings.Contains(got, "<dt>Email") || !strings.Contains(got, "Loading profile") {
		t.Errorf("a loading card shows details:\n%s", got)
	}
	if renderCard(Card{}) != "" {
		t.Error("the zero card draws something")
	}
}

// The people picker's search answers 404 until slk fed a list, then
// slk's rows in its order, escaped, at most peopleResults.
func TestPeopleSearch(t *testing.T) {
	store, srv := serveTest(t, nil)
	search := func(q string) (int, string) {
		resp, body := get(t, srv.URL()+"people?q="+url.QueryEscape(q))
		return resp.StatusCode, body
	}
	if code, _ := search(""); code != http.StatusNotFound {
		t.Errorf("before a list: %d, want 404", code)
	}
	var asked []string
	store.SetPeople(People{TeamID: "T1", Find: func(q string) []Person {
		asked = append(asked, q)
		out := []Person{{ID: "U1", Name: "<b>Nadia</b>", Handle: "nadia", Presence: "active"}, {ID: "U2", Name: "Owen", Handle: "Owen", External: true}}
		for i := range 300 {
			out = append(out, Person{ID: "U" + strings.Repeat("9", i%5+3), Name: "Someone"})
		}
		return out
	}})
	code, body := search("na")
	if code != http.StatusOK || len(asked) != 1 || asked[0] != "na" {
		t.Fatalf("search: %d, asked %v", code, asked)
	}
	for _, want := range []string{
		`"id":"U1","name":"\u003cb\u003eNadia\u003c/b\u003e"`,
		`\u0026lt;b\u0026gt;Nadia`, `aria-label=\"active\"`, `@nadia`, `external`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("the answer lacks %s:\n%.600s", want, body)
		}
	}
	if strings.Contains(body, "@Owen") {
		t.Error("a handle the same as the name is shown twice")
	}
	if n := strings.Count(body, `"id":`); n != peopleResults {
		t.Errorf("%d rows, want %d at most", n, peopleResults)
	}
}
