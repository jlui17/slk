package gui

import (
	"regexp"
	"strings"
	"testing"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
)

// slk opens a channel from the page only when the message the page names
// shows a mention of it as the page draws it: in mrkdwn text, in rich
// text, under the name the page shows; never a channel the message only
// names in code, in a link, or not at all.
func TestMentionedChannelIsWhatThePageDrew(t *testing.T) {
	names := map[string]string{"C1": "kiosk-app"}
	rich := func(els ...slack.RichTextSectionElement) []blocks.Block {
		return []blocks.Block{blocks.RichTextBlock{Elements: []slack.RichTextElement{&slack.RichTextSection{Elements: els}}}}
	}
	for _, c := range []struct {
		name string
		msg  core.MessageItem
		id   string
		want string // the name the mention shows; "" for none
	}{
		{"mrkdwn, name from slk", core.MessageItem{Text: "see <#C1>"}, "C1", "kiosk-app"},
		{"mrkdwn, label", core.MessageItem{Text: "see <#C2|harbor-loop>"}, "C2", "harbor-loop"},
		{"rich text", core.MessageItem{Text: "see #kiosk-app", Blocks: rich(&slack.RichTextSectionChannelElement{ChannelID: "C1"})}, "C1", "kiosk-app"},
		{"another channel", core.MessageItem{Text: "see <#C1>"}, "C2", ""},
		{"in code", core.MessageItem{Text: "`<#C1>`"}, "C1", ""},
		{"only a link", core.MessageItem{Text: "<https://tidewater.slack.com/archives/C1|kiosk>"}, "C1", ""},
		{"none", core.MessageItem{Text: "nothing here"}, "C1", ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			name, ok := MentionedChannel(c.msg, names, c.id)
			if ok != (c.want != "") || name != c.want {
				t.Errorf("MentionedChannel = %q, %v; want %q", name, ok, c.want)
			}
		})
	}
}

// The page asks before a join on slk's refusal word for word: the
// sentence in channelmention.js is MentionJoinAsk.
func TestMentionJoinAskIsWhatThePageWaitsFor(t *testing.T) {
	js, err := assets.ReadFile("assets/channelmention.js")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(js), "'"+MentionJoinAsk+"'") {
		t.Errorf("channelmention.js does not wait for %q", MentionJoinAsk)
	}
	// And it reads the name back from MentionNowKnown with its nowKnown
	// pattern.
	m := regexp.MustCompile(`const nowKnown = /(.*)/;`).FindSubmatch(js)
	if m == nil {
		t.Fatal("channelmention.js has no nowKnown pattern")
	}
	if got := regexp.MustCompile(string(m[1])).FindStringSubmatch(MentionNowKnown("field-notes")); len(got) != 2 || got[1] != "field-notes" {
		t.Errorf("nowKnown /%s/ reads %q from %q, want field-notes", m[1], got, MentionNowKnown("field-notes"))
	}
	// And the name slk asked Slack for, from MentionJoinAskNamed with its
	// joinAskNamed pattern, which the plain sentence does not match.
	m = regexp.MustCompile(`const joinAskNamed = /(.*)/;`).FindSubmatch(js)
	if m == nil {
		t.Fatal("channelmention.js has no joinAskNamed pattern")
	}
	named := regexp.MustCompile(string(m[1]))
	if got := named.FindStringSubmatch(MentionJoinAskNamed("roof-deck")); len(got) != 2 || got[1] != "roof-deck" {
		t.Errorf("joinAskNamed /%s/ reads %q from %q, want roof-deck", m[1], got, MentionJoinAskNamed("roof-deck"))
	}
	if named.MatchString(MentionJoinAsk) {
		t.Errorf("joinAskNamed /%s/ matches the sentence with no name, %q", m[1], MentionJoinAsk)
	}
}
