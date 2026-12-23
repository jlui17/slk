package compose

import (
	"encoding/json"
	"math/rand/v2"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/bubbles/channelpicker"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/mentionpicker"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

func TestCursorOnFirstVisualRow(t *testing.T) {
	m := New("general")
	m.SetWidth(30)
	m.Focus()
	if !m.CursorOnFirstVisualRow() {
		t.Fatal("an empty box has its cursor on the first row")
	}

	// One logical line that wraps: the cursor ends up on a lower row
	// of line 0.
	m.SetValue(strings.Repeat("word ", 20))
	if !m.CursorAtFirstLine() {
		t.Fatal("setup: the cursor should still be on logical line 0")
	}
	if m.CursorOnFirstVisualRow() {
		t.Fatal("the cursor is on a wrapped row of the first line, not on the first row")
	}
	m.MoveCursorToStart()
	if !m.CursorOnFirstVisualRow() {
		t.Fatal("the start of the text is on the first row")
	}

	m.SetValue("one\ntwo")
	if m.CursorOnFirstVisualRow() {
		t.Fatal("the cursor is on the second line")
	}
}

func TestRemoveAttachmentAt(t *testing.T) {
	m := New("general")
	for _, name := range []string{"a.png", "b.png", "c.png"} {
		m.AddAttachment(core.PendingAttachment{Filename: name})
	}
	before := m.Version()

	m.RemoveAttachmentAt(1)

	var names []string
	for _, a := range m.Attachments() {
		names = append(names, a.Filename)
	}
	if got := strings.Join(names, ","); got != "a.png,c.png" {
		t.Fatalf("attachments = %s, want a.png,c.png", got)
	}
	if m.Version() == before {
		t.Fatal("removing an attachment must bump the version so the box redraws")
	}
}

// The placeholder is one row, cut with an ellipsis where it does not
// fit, in a box with the text inset and in one without.
func TestPlaceholderIsOneRow(t *testing.T) {
	for _, c := range []struct {
		name         string
		inset, text  int
		width, limit int
	}{
		{"text column", 6, 20, 30, 20},
		{"upstream box", 0, 0, 24, 20},
	} {
		m := New("a-long-channel-name")
		m.SetTextColumn(c.inset, c.text)
		m.SetWidth(c.width)
		rows := strings.Split(ansi.Strip(m.View(c.width, false)), "\n")
		if len(rows) != 3 {
			t.Fatalf("%s: box is %d rows, want the placeholder's one and the padding: %q", c.name, len(rows), rows)
		}
		text := strings.TrimRight(strings.TrimLeft(rows[1], "▌ "), " ")
		if !strings.HasSuffix(text, "…") || ansi.StringWidth(text) > c.limit {
			t.Errorf("%s: placeholder row %q, want it cut with … to %d cells", c.name, text, c.limit)
		}
	}
}

// mentionBox is a box that knows a person, a group and a channel.
func mentionBox() Model {
	m := New("general")
	m.SetUsers([]mentionpicker.User{{ID: "U1", DisplayName: "owen", Username: "owen"}})
	m.SetUserGroups(map[string]string{"S1": "design"})
	m.SetChannels([]channelpicker.Channel{{ID: "C1", Name: "general", Type: "channel"}})
	return m
}

// sent is the block a send of typed makes, as JSON.
func sent(t *testing.T, m *Model, typed string) string {
	t.Helper()
	b, err := json.Marshal(mrkdwn.Convert(m.TranslateMentionsForSend(typed)))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// A name inside a word mentions no one, as in the Slack app: an email
// address at here.com is not an @here.
func TestMentionInsideAWordIsText(t *testing.T) {
	m := mentionBox()
	for _, typed := range []string{
		"mail me@here.com",
		"mail me@channel.example",
		"mail me@everyone.example",
		"so everyone@here knows",
		"name@owen.example",
		"team@design.example",
		"fixed in issue#general.",
		// The letter is the nearest one before the name: marks and
		// digits between them belong to its word.
		"cafe\u0301@here.com",
		"नमस्ते@here.com",
		"v2@owen",
		"+1@owen",
		// One of _ + - after a letter or a digit is part of the word.
		"name_@here.com",
		"bob+@here.com",
		"j-@here.com",
		// The rule's price: these pinged before it.
		"cc@owen",
		"thanks@here",
		"@owen@here",
	} {
		if got := m.TranslateMentionsForSend(typed); got != typed {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want it as typed", typed, got)
		}
	}
	want := `{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"mail "},{"type":"link","url":"mailto:me@here.com","text":"me@here.com"}]}]}`
	if got := sent(t, &m, "mail me@here.com"); got != want {
		t.Errorf("mail me@here.com is sent as\n got  %s\n want %s", got, want)
	}

	// After anything but a letter or a digit it is still a mention, and
	// after a letter of a script written with no space between words.
	for _, c := range []struct{ typed, want string }{
		{"@here: (@owen) cc:@design, see #general.", "<!here>: (<@U1>) cc:<!subteam^S1|@design>, see <#C1|general>."},
		{"+@owen", "+<@U1>"},
		{"確認お願いします@owen", "確認お願いします<@U1>"},
		{"会議@here", "会議<!here>"},
		{"メンバー@here", "メンバー<!here>"},
		{"カタカナ@channel", "カタカナ<!channel>"},
		{"여러분@everyone", "여러분<!everyone>"},
		{"ทุกคน@here", "ทุกคน<!here>"},
		{"ທຸກຄົນ@here", "ທຸກຄົນ<!here>"},
		{"ក@here", "ក<!here>"},
		{"က@here", "က<!here>"},
		{"会議#general", "会議<#C1|general>"},
		// A digit or a mark after such a letter is in its word, and
		// so is an ideograph Unicode gives to no script.
		{"会議2@here", "会議2<!here>"},
		{"資料2@owen", "資料2<@U1>"},
		{"ที่@here", "ที่<!here>"},
		{"明日〆@owen", "明日〆<@U1>"},
		// Other letters make a word.
		{"café@here", "café@here"},
		{"почта@here", "почта@here"},
		// A _ + or - after no letter or digit is no part of a word.
		{"cc:@here", "cc:<!here>"},
		{"hi,@owen", "hi,<@U1>"},
		{"(@owen)", "(<@U1>)"},
		{"_@owen now_", "_<@U1> now_"},
		{"so -@owen", "so -<@U1>"},
		{"c++@owen", "c++<@U1>"},
	} {
		if got := m.TranslateMentionsForSend(c.typed); got != c.want {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want %q", c.typed, got, c.want)
		}
	}
}

// Code keeps what was typed, as in the Slack app: a name in a fenced
// block or between ticks mentions no one and is sent as its characters.
func TestMentionInCodeIsText(t *testing.T) {
	m := mentionBox()
	for _, typed := range []string{
		"```\n@channel\n```",
		"```\n@here @everyone @owen @design #general\n```",
		"```@here now```",
		"run `@here now` and `@channel now` and `@everyone now`",
		"`@owen x` `@design x` `#general x`",
		"*bold `@here now` bold*",
		"> `@here now`",
		"see ```@here now``` this",
	} {
		if got := m.TranslateMentionsForSend(typed); got != typed {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want it as typed", typed, got)
		}
	}
	want := `{"type":"rich_text","elements":[{"type":"rich_text_preformatted","elements":[{"type":"text","text":"@channel"}],"border":0}]}`
	if got := sent(t, &m, "```\n@channel\n```"); got != want {
		t.Errorf("a fenced @channel is sent as\n got  %s\n want %s", got, want)
	}

	// Outside the code it is still a mention, and ticks that close no
	// code hide nothing.
	for typed, want := range map[string]string{
		"@here see `@here now` @owen":   "<!here> see `@here now` <@U1>",
		"```\n@here\n```\n@channel now": "```\n@here\n```\n<!channel> now",
		"a ` @here":                     "a ` <!here>",
		"``` @here":                     "``` <!here>",
	} {
		if got := m.TranslateMentionsForSend(typed); got != want {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want %q", typed, got, want)
		}
	}
}

// A mention the box would send as text stays in wire form in an edit:
// written as a name it would not be sent as the mention again.
func TestMentionsForEditKeepsWhatWouldBeText(t *testing.T) {
	m := mentionBox()
	for _, wire := range []string{
		"so everyone<!here> knows",
		"name<@U1> x",
		"bob+<!here> x",
		"cafe\u0301<@U1> x",
		"type `<!here> now` to ping",
		"```\n<!channel> <@U1> <#C1|general>\n```",
	} {
		edit := m.MentionsForEdit(wire)
		if got := m.TranslateMentionsForSend(edit); got != wire {
			t.Errorf("MentionsForEdit(%q) = %q, which is sent as %q", wire, edit, got)
		}
	}
	if got, want := m.MentionsForEdit("hi <@U1>, `x` <!here>"), "hi @owen, `x` @here"; got != want {
		t.Errorf("MentionsForEdit = %q, want %q", got, want)
	}
}

// A name that holds an @ or a # after a letter is still found whole.
func TestMentionOfANameHoldingATrigger(t *testing.T) {
	m := New("general")
	m.SetUsers([]mentionpicker.User{{ID: "U7", DisplayName: "c#dev@work", Username: "dev"}})
	if got, want := m.TranslateMentionsForSend("ask @c#dev@work, not dev@work"), "ask <@U7>, not dev@work"; got != want {
		t.Errorf("TranslateMentionsForSend = %q, want %q", got, want)
	}
}

// A group's token left in wire form in the box is sent as it is: the
// @handle of its label is no mention of its own.
func TestGroupTokenInWireFormIsSentAsItIs(t *testing.T) {
	m := mentionBox()
	for _, wire := range []string{
		"<!subteam^S1|@design>'s plan",
		"team<!subteam^S1|@design> x",
	} {
		edit := m.MentionsForEdit(wire)
		if got := m.TranslateMentionsForSend(edit); got != wire {
			t.Errorf("MentionsForEdit(%q) = %q, which is sent as %q", wire, edit, got)
		}
	}
}

// A name in a fence opened after text on its line is in code, as in the
// Slack app, and mentions no one.
func TestMentionInAFenceOpenedAfterTextIsText(t *testing.T) {
	m := mentionBox()
	for _, typed := range []string{
		"see ```\n@here now\n```",
		"the log: ```\n@channel @everyone @owen @design #general\n``` so",
		"see ```@here now``` this",
		"- item ```\n@here now\n```",
	} {
		if got := m.TranslateMentionsForSend(typed); got != typed {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want it as typed", typed, got)
		}
	}
	want := `{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"see "}]},{"type":"rich_text_preformatted","elements":[{"type":"text","text":"@here now"}],"border":0}]}`
	if got := sent(t, &m, "see ```\n@here now\n```"); got != want {
		t.Errorf("a late fence is sent as\n got  %s\n want %s", got, want)
	}
	// After the block it is a mention again.
	if got, want := m.TranslateMentionsForSend("see ```\n@here\n``` @channel now"), "see ```\n@here\n``` <!channel> now"; got != want {
		t.Errorf("TranslateMentionsForSend = %q, want %q", got, want)
	}
}

// A name inside a link is text, as in the Slack app: the address of a
// page at /@here is no @here.
func TestMentionInALinkIsText(t *testing.T) {
	m := mentionBox()
	for _, typed := range []string{
		"see https://social.example/@here",
		"see https://video.example/@channel for more",
		"https://blog.example/@owen",
		"https://blog.example/@design, and https://x.example/#general.",
		"mail x_@here.com",
		"[notes for @here now](https://x.example/a)",
		"<https://x.example/a|notes for @here now>",
	} {
		if got := m.TranslateMentionsForSend(typed); got != typed {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want it as typed", typed, got)
		}
	}
	for typed, want := range map[string]string{
		"see https://social.example/@here": `{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"see "},{"type":"link","url":"https://social.example/@here","text":"https://social.example/@here"}]}]}`,
		"https://blog.example/@owen":       `{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"link","url":"https://blog.example/@owen","text":"https://blog.example/@owen"}]}]}`,
	} {
		if got := sent(t, &m, typed); got != want {
			t.Errorf("%s is sent as\n got  %s\n want %s", typed, got, want)
		}
	}

	// After the link's end, and before a link that starts at the name,
	// it is still a mention.
	for typed, want := range map[string]string{
		"https://x.example @here":            "https://x.example <!here>",
		"https://x.example/a, @owen":         "https://x.example/a, <@U1>",
		"(https://x.example/a) @here":        "(https://x.example/a) <!here>",
		"[notes](https://x.example/a) @here": "[notes](https://x.example/a) <!here>",
		"thanks @owen.so we":                 "thanks <@U1>.so we",
	} {
		if got := m.TranslateMentionsForSend(typed); got != want {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want %q", typed, got, want)
		}
	}
}

// A mention right after a link stays in wire form in an edit: written
// as a name it would be part of the link.
func TestMentionsForEditKeepsAMentionAfterALink(t *testing.T) {
	m := mentionBox()
	for _, wire := range []string{
		"https://social.example/<!here>",
		"https://social.example/a,<@U1> x",
	} {
		edit := m.MentionsForEdit(wire)
		if got := m.TranslateMentionsForSend(edit); got != wire {
			t.Errorf("MentionsForEdit(%q) = %q, which is sent as %q", wire, edit, got)
		}
	}
	if got, want := m.MentionsForEdit("https://social.example/a <!here>"), "https://social.example/a @here"; got != want {
		t.Errorf("MentionsForEdit = %q, want %q", got, want)
	}
}

// savedUntouched is the block an edit saves of a message whose block is
// stored (a JSON list of elements), when nothing is changed in the box,
// as the JSON of its elements, and the text the box opened with.
func savedUntouched(t *testing.T, m *Model, stored string) (saved, box string) {
	t.Helper()
	var block slack.RichTextBlock
	if err := json.Unmarshal([]byte(`{"type":"rich_text","elements":`+stored+`}`), &block); err != nil {
		t.Fatal(err)
	}
	box = m.MentionsForEdit(messages.EditBoxSource(messages.MessageItem{Blocks: []blocks.Block{blockkit.RichTextBlock{Elements: block.Elements}}}))
	sent := mrkdwn.Convert(m.TranslateMentionsForSend(box))
	if sent == nil {
		return "null", box
	}
	b, err := json.Marshal(sent.Elements)
	if err != nil {
		t.Fatal(err)
	}
	return string(b), box
}

// A name right before a fence that opens a block is a mention: the
// fence ends the name as a line's end would. It was sent as text beside
// the block, and an edit saved untouched made it a mention.
func TestMentionBeforeAFenceThatOpensABlock(t *testing.T) {
	m := mentionBox()
	for typed, want := range map[string]string{
		"hi @owen```x``` y":  `[{"type":"rich_text_section","elements":[{"type":"text","text":"hi "},{"type":"user","user_id":"U1"}]},{"type":"rich_text_preformatted","elements":[{"type":"text","text":"x"}],"border":0},{"type":"rich_text_section","elements":[{"type":"text","text":" y"}]}]`,
		"@here```x```":       `[{"type":"rich_text_section","elements":[{"type":"broadcast","range":"here"}]},{"type":"rich_text_preformatted","elements":[{"type":"text","text":"x"}],"border":0}]`,
		"@here```\nx\n```":   `[{"type":"rich_text_section","elements":[{"type":"broadcast","range":"here"}]},{"type":"rich_text_preformatted","elements":[{"type":"text","text":"x"}],"border":0}]`,
		"in #general```x```": `[{"type":"rich_text_section","elements":[{"type":"text","text":"in "},{"type":"channel","channel_id":"C1"}]},{"type":"rich_text_preformatted","elements":[{"type":"text","text":"x"}],"border":0}]`,
	} {
		got := sent(t, &m, typed)
		if got != `{"type":"rich_text","elements":`+want+`}` {
			t.Errorf("%q is sent as\n got  %s\n want %s", typed, got, want)
		}
		// An edit saved untouched sends the same mention.
		if saved, box := savedUntouched(t, &m, want); !strings.Contains(saved, want[:strings.Index(want, `]},`)]) {
			t.Errorf("%q, edited untouched (the box holds %q), is saved as %s", typed, box, saved)
		}
	}
	// Ticks that open no block end no name.
	for _, typed := range []string{
		"hi @owen```",
		"hi @owen``` x",
		"hi @owen`x`",
		"@owen``````",
		"@owen``` ``` x",
	} {
		if got := m.TranslateMentionsForSend(typed); got != typed {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want it as typed", typed, got)
		}
	}
}

// A name right after a link, with no space between them, is text: the
// name's token ended an address typed with no scheme, which became a
// link cut short beside a mention (example.com/@owen pinged owen and
// linked example.com/).
func TestNameRightAfterALinkIsText(t *testing.T) {
	m := mentionBox()
	for _, typed := range []string{
		"example.com/@owen",
		"example.com/@here",
		"see example.com/@owen ok",
		"www.example.com/@owen",
		"example.com/a/@owen",
		"example.com/?u=@owen",
		"example.com/#general",
		"[notes](https://x.example/a)@here",
		"<https://x.example/a|the notes>@owen",
	} {
		if got := m.TranslateMentionsForSend(typed); got != typed {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want it as typed", typed, got)
		}
		if got := sent(t, &m, typed); strings.Contains(got, `"type":"user"`) || strings.Contains(got, `"type":"broadcast"`) || strings.Contains(got, `"type":"channel"`) {
			t.Errorf("%q is sent with a mention: %s", typed, got)
		}
	}
	// With a space, or a mark the link leaves out, between them, the
	// name is a mention.
	for typed, want := range map[string]string{
		"example.com @here":                      "example.com <!here>",
		"example.com/ @owen":                     "example.com/ <@U1>",
		"example.com, @owen":                     "example.com, <@U1>",
		"example.com,@owen":                      "example.com,<@U1>",
		"(example.com)@owen":                     "(example.com)<@U1>",
		"https://x.example @here":                "https://x.example <!here>",
		"e.g.@owen":                              "e.g.<@U1>",
		"cc:@here":                               "cc:<!here>",
		"see [notes](https://x.example/a) @here": "see [notes](https://x.example/a) <!here>",
	} {
		if got := m.TranslateMentionsForSend(typed); got != want {
			t.Errorf("TranslateMentionsForSend(%q) = %q, want %q", typed, got, want)
		}
	}
}

// An edit saved untouched keeps a mention stored after a link, with one
// mark between them or none: the token stays in wire form in the box,
// where its name would be read as part of the address, or as text right
// after the link.
func TestUntouchedEditKeepsAMentionAfterALink(t *testing.T) {
	m := mentionBox()
	const user = `{"type":"user","user_id":"U1"}`
	for _, mark := range []string{"", "#", "$", "%", "&", "'", "=", "^", "`", "{", "|", "}", "+", ",", ".", "_", "/"} {
		text := ""
		if mark != "" {
			b, _ := json.Marshal(mark)
			text = `{"type":"text","text":` + string(b) + `},`
		}
		stored := `[{"type":"rich_text_section","elements":[{"type":"link","url":"https://x.example","text":"https://x.example"},` + text + user + `]}]`
		saved, box := savedUntouched(t, &m, stored)
		if !strings.Contains(saved, user) {
			t.Errorf("a link, %q and a mention, edited untouched (the box holds %q), is saved as %s", mark, box, saved)
		}
	}
	// A link the Slack app made of an address with no scheme.
	stored := `[{"type":"rich_text_section","elements":[{"type":"link","url":"http://example.com/","text":"example.com/"},` + user + `]}]`
	if saved, box := savedUntouched(t, &m, stored); !strings.Contains(saved, user) {
		t.Errorf("example.com/ and a mention, edited untouched (the box holds %q), is saved as %s", box, saved)
	}
	// A link with a label of two words.
	stored = `[{"type":"rich_text_section","elements":[{"type":"link","url":"https://x.example/a","text":"the notes"},` + user + `]}]`
	if saved, box := savedUntouched(t, &m, stored); !strings.Contains(saved, user) {
		t.Errorf("a link with a label and a mention, edited untouched (the box holds %q), is saved as %s", box, saved)
	}
	// After a space the box shows the name.
	if got, want := m.MentionsForEdit("https://x.example/a <!here>"), "https://x.example/a @here"; got != want {
		t.Errorf("MentionsForEdit = %q, want %q", got, want)
	}
}

// No mention is written into code or a link. On texts strung from
// names, addresses, ticks, fences and markers, each name
// TranslateMentionsForSend writes as a mention has its @ or # outside
// the code and the links of the text typed, and its token lies outside
// the code of the text sent, and no link of the text sent ends where
// the token starts. (A token can land in a link of the text sent: its
// ">" closes an "<address" typed before it and left open.)
func TestNoMentionIsWrittenIntoCodeOrALink(t *testing.T) {
	m := mentionBox()
	tokens := map[string]string{
		"@here": "<!here>", "@channel": "<!channel>", "@everyone": "<!everyone>",
		"@owen": "<@U1>", "@design": "<!subteam^S1|@design>", "#general": "<#C1|general>",
	}
	pieces := []string{
		"@here", "@channel", "@everyone", "@owen", "@design", "#general",
		"@here", "@owen", "#general", " ", " ", "\n", "a", "word", ".", ",", "!",
		"`", "```", "*", "_", "~", "> ", "- ", "(", ")", "[", "](", "<", ">", "|",
		"https://x.example/", "http://", "x.example", "me", ".com", "/", "?q=", "mailto:",
	}
	r := rand.New(rand.NewPCG(1, 2))
	written, kept, wrong := 0, 0, 0
	for range 20000 {
		var b strings.Builder
		for range r.IntN(12) + 1 {
			b.WriteString(pieces[r.IntN(len(pieces))])
		}
		typed := b.String()
		if strings.TrimSpace(typed) == "" {
			continue
		}
		sent := m.TranslateMentionsForSend(typed)
		typedSpans := codeAndLinks(typed)
		sentCode, sentLinks := mrkdwn.CodeAndLinkSpans(sent)
		for _, span := range typedSpans {
			kept += strings.Count(typed[span[0]:span[1]], "@") + strings.Count(typed[span[0]:span[1]], "#")
		}
		// Walk the two texts together: where they differ, a name was
		// written as its token.
		i, j := 0, 0
		for i < len(typed) && j < len(sent) {
			if typed[i] == sent[j] {
				i, j = i+1, j+1
				continue
			}
			name := ""
			for n, token := range tokens {
				if strings.HasPrefix(typed[i:], n) && strings.HasPrefix(sent[j:], token) {
					name = n
				}
			}
			if name == "" {
				t.Fatalf("%q is sent as %q: they differ at bytes %d and %d by no name", typed, sent, i, j)
			}
			written++
			token := tokens[name]
			inSentCode := false
			for _, span := range sentCode {
				inSentCode = inSentCode || span[0] < j+len(token) && span[1] > j
			}
			if inSpans(typedSpans, i) || inSentCode {
				if wrong++; wrong <= 10 {
					t.Errorf("%q is sent as %q: the %s at byte %d is in the code or links of the text typed %v, or its token in the code of the text sent %v", typed, sent, name, i, typedSpans, sentCode)
				}
			}
			if slices.ContainsFunc(sentLinks, func(link [2]int) bool { return link[1] == j }) {
				if wrong++; wrong <= 10 {
					t.Errorf("%q is sent as %q: the token of the %s at byte %d comes right after a link of the text sent %v", typed, sent, name, i, sentLinks)
				}
			}
			i, j = i+len(name), j+len(token)
		}
		if i != len(typed) || j != len(sent) {
			t.Fatalf("%q is sent as %q: one ends before the other", typed, sent)
		}
	}
	t.Logf("%d names written as mentions, %d @ and # left in code and links, %d wrong", written, kept, wrong)
	if written == 0 || kept == 0 {
		t.Errorf("the texts hold no name written (%d) or none kept (%d): the test checks nothing", written, kept)
	}
}

// mentionsIn is the mentions of a block's JSON, in order.
var mentionsIn = regexp.MustCompile(`\{"type":"(user|channel|broadcast|usergroup)","[a-z_]+":"[^"]*"`)

// An edit saved untouched keeps each mention, and makes none. On
// messages strung from mentions, addresses and marks, the block the
// edit saves holds the mentions the stored block holds, in its order.
// Ticks, fences and the markers of a list and a quote are among the
// pieces.
func TestUntouchedEditKeepsEachMention(t *testing.T) {
	m := mentionBox()
	pieces := []string{
		"<!here>", "<@U1>", "<#C1|general>", "<!subteam^S1|@design>", "<!here>", "<@U1>",
		" ", " ", "\n", "a", "word", "1", "`", "```", "`", "```", "- ", "> ", "x",
		"https://x.example/", "https://x.example", "me.com", "me.com/", "x@me.com", "/a", "?q=", "www.",
		"[a](https://x.example/a)", "<https://x.example/a|a b>",
		"#", "$", "%", "&", "'", "=", "^", "{", "|", "}", "+", ",", ".", "_", "/", "(", ")", ":", ";", "!", "?", "*", "~", "-", "\"",
	}
	r := rand.New(rand.NewPCG(3, 4))
	messages, mentions, emoji, wrong := 0, 0, 0, 0
	for range 30000 {
		var b strings.Builder
		for range r.IntN(10) + 1 {
			b.WriteString(pieces[r.IntN(len(pieces))])
		}
		block := mrkdwn.Convert(b.String())
		if block == nil {
			continue
		}
		stored, err := json.Marshal(block.Elements)
		if err != nil {
			t.Fatal(err)
		}
		want := mentionsIn.FindAllString(string(stored), -1)
		if len(want) == 0 {
			continue
		}
		messages++
		mentions += len(want)
		saved, box := savedUntouched(t, &m, string(stored))
		if got := mentionsIn.FindAllString(saved, -1); !slices.Equal(got, want) {
			// A limit (docs/fork.md, "Markers and names sent as text"):
			// the parser reads a token between two colons with no space
			// as the name of an emoji.
			if strings.Contains(saved, `{"type":"emoji","name":"`) && !strings.Contains(string(stored), `{"type":"emoji"`) {
				emoji++
				continue
			}
			if wrong++; wrong <= 10 {
				t.Errorf("%q is stored as %s\n the box holds %q\n saved %s", b.String(), stored, box, saved)
			}
		}
	}
	t.Logf("%d messages with %d mentions, %d wrong, %d left out (a token read as an emoji's name)", messages, mentions, wrong, emoji)
	if wrong > 0 {
		t.Errorf("an untouched edit changed the mentions of %d messages of %d", wrong, messages)
	}
}
