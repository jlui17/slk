package compose

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/bubbles/channelpicker"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/mentionpicker"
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
