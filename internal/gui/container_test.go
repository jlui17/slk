package gui

import (
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// A container that folds and starts shut draws its header and, in the
// page, what it holds, which the page hides while it is shut
// (plans.css): the fold is the page's own (plans.js).
func TestContainerBlockThatFolds(t *testing.T) {
	inMessage := func() *renderer {
		r := testRenderer()
		r.marking = true
		return r
	}
	got := inMessage().blocks([]blocks.Block{blocks.ContainerBlock{
		Title: ":rocket: Shipped <4> fixes", Subtitle: "Merged *since* Monday", Width: "standard",
		Collapsible: true, StartsCollapsed: true,
		Children: []blocks.Block{blocks.SectionBlock{Text: "*ready* to ship"}, blocks.DividerBlock{}},
	}})
	want := `<div class="cb folds shut"><div class="cb-head"><div class="cb-titles">` +
		`<div class="cb-title">🚀 Shipped &lt;4&gt; fixes</div><div class="cb-sub">Merged *since* Monday</div></div></div>` +
		`<div class="cb-body"><div class="bk"><p><strong>ready</strong> to ship</p></div><hr></div></div>`
	if got != want {
		t.Errorf("blocks\n got %s\nwant %s", got, want)
	}
	starts := blocks.ContainerBlock{Title: "Open", Collapsible: true, Children: []blocks.Block{blocks.DividerBlock{}}}
	if open := inMessage().blocks([]blocks.Block{starts}); !strings.HasPrefix(open, `<div class="cb folds"><div class="cb-head">`) {
		t.Errorf("a fold that starts open must not be drawn shut: %s", open)
	}
	// Outside a message's own blocks (an app's Home, a legacy
	// attachment's card) the page has no fold: the container is drawn
	// open, with nothing that says it folds.
	starts.StartsCollapsed = true
	if home := testRenderer().blocks([]blocks.Block{starts}); !strings.HasPrefix(home, `<div class="cb"><div class="cb-head">`) {
		t.Errorf("a container outside a message must be drawn open: %s", home)
	}
	card := testRenderer().message(core.MessageItem{TS: "1.0", UserName: "Harbor CI", LegacyAttachments: []blocks.LegacyAttachment{{Blocks: []blocks.Block{starts}}}}, false)
	if !strings.Contains(card, `<div class="cb"><div class="cb-head">`) {
		t.Errorf("a container in a legacy attachment's card must be drawn open: %s", card)
	}
}

// A container that does not fold has no fold class; its width, its
// header divider and its icon are drawn, a rich text title stands in the
// plain one's place, and a mrkdwn subtitle is drawn as mrkdwn.
func TestContainerBlockThatDoesNotFold(t *testing.T) {
	digest := blockkittest.ContainerDigest()[0].(blocks.ContainerBlock)
	got := testRenderer().blocks([]blocks.Block{digest})
	for _, want := range []string{
		`<div class="cb wide divided"><div class="cb-head"><img class="cb-icon" src="img/gui-`,
		`" alt="Harbor" loading="lazy"><div class="cb-titles"><div class="cb-title">Weekly digest</div>`,
		`<div class="cb-sub"><p>For <strong>#kiosk-app</strong>, the week of the regatta</p></div></div></div><div class="cb-body"><div class="bk"><div class="fields">`,
		`<div class="context"><div><p>Sent every Friday at five.</p></div></div></div></div>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("the digest lacks %s\n%s", want, got)
		}
	}
	rich := blockkittest.FromJSON(`[{"type":"container","title":{"type":"plain_text","text":"Release notes"},
		"rich_text_title":{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[
			{"type":"text","text":"Release notes for "},{"type":"text","text":"v2.4.1","style":{"code":true}}]}]},
		"child_blocks":[{"type":"divider"}]}]`)
	got = testRenderer().blocks(rich)
	if !strings.Contains(got, `<div class="cb-title"><p>Release notes for <code>v2.4.1</code></p></div>`) || strings.Count(got, "Release notes") != 1 {
		t.Errorf("the rich text title must stand in the plain one's place: %s", got)
	}
}

// Nothing an app wrote in a container becomes markup, an attribute or a
// class: its text is escaped, and a width Slack does not name draws as
// the standard one.
func TestContainerBlockTextIsUntrusted(t *testing.T) {
	got := testRenderer().blocks([]blocks.Block{blocks.ContainerBlock{
		Title: `<img src=x onerror=alert(1)>`, Subtitle: `"><script>alert(2)</script>`,
		Width: `wide" onclick="alert(3)`, IconURL: `javascript:alert(4)`, IconAlt: `" onload="alert(5)`,
		Collapsible: true,
		Children:    []blocks.Block{blocks.SectionBlock{Text: "<javascript:alert(6)|click>"}},
	}})
	if !strings.HasPrefix(got, `<div class="cb"><div class="cb-head"><img class="cb-icon" src="img/gui-`) {
		t.Errorf("the width reached the class, or the icon's address the page: %s", got)
	}
	for _, bad := range []string{"<script", "<img src=x", `onclick="`, `onload="`, `href="javascript`, `src="javascript`} {
		if strings.Contains(got, bad) {
			t.Errorf("%q reached the page: %s", bad, got)
		}
	}
	for _, want := range []string{`&lt;img src=x onerror=alert(1)&gt;`, `&#34;&gt;&lt;script&gt;alert(2)&lt;/script&gt;`, `alt="&#34; onload=&#34;alert(5)"`} {
		if !strings.Contains(got, want) {
			t.Errorf("the page lacks the escaped %s\n%s", want, got)
		}
	}
}

// A message of containers draws them and not its text, Slack's fallback
// for them, and its edited mark stands under them, never inside a fold
// that may be shut.
func TestMessageOfContainersDrawsNoFallbackText(t *testing.T) {
	got := testRenderer().message(core.MessageItem{
		TS: "1.0", UserName: "Ines Okafor", Text: "Kiosk report: 4 shipped", IsEdited: true,
		Blocks: blockkittest.ContainerReport()[:1],
	}, false)
	if strings.Contains(got, "Kiosk report: 4 shipped") || strings.Contains(got, "nodraw") {
		t.Errorf("the container must stand for the body:\n%s", got)
	}
	if !strings.Contains(got, `</div></div><p><span class="edited">(edited)</span></p>`) {
		t.Errorf("the edited mark must follow the container:\n%s", got)
	}
}

// A button inside a container is one the page presses, by its own block
// and action ids and its place among the message's buttons, and the
// mention and the link beside it are a mention and a link.
func TestButtonInAContainerIsPressable(t *testing.T) {
	m := core.MessageItem{TS: "1.0", UserName: "Harbor CI", BotID: "B1", Blocks: append(blockkittest.ContainerWithButton("U1", "https://kiosk.example/runbook"),
		blocks.ActionsBlock{BlockID: "after", Elements: []blocks.ActionElement{{Kind: "button", Label: "Later", ActionID: "later"}}})}
	got := testRenderer().message(m, false)
	drawn := ButtonsDrawn(m)
	for _, want := range []string{
		fmt.Sprintf(`<button type="button" class="btn press main" data-index="0" data-block="move-acts" data-action="approve" data-drawn="%s">Approve the move</button>`, drawn),
		fmt.Sprintf(`<button type="button" class="btn press" data-index="1" data-block="after" data-action="later" data-drawn="%s">Later</button>`, drawn),
		`<button type="button" class="mention" data-user="U1">@Nadia Brandt</button> signs it off. The plan is <a href="https://kiosk.example/runbook" target="_blank" rel="noopener noreferrer">in the runbook</a>.`,
		`<ul class="indent0"><li><p>Unbolt the kiosk on Thursday</p></li><li><p>Carry it to the new dock on Friday</p></li></ul>`,
		`alt="The new dock at Pier 9" loading="lazy">`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("the message lacks %s\n%s", want, got)
		}
	}
	other := m
	other.Blocks = blockkittest.ContainerWithButton("U1", "https://kiosk.example/other")
	other.Blocks[0] = func() blocks.Block {
		c := other.Blocks[0].(blocks.ContainerBlock)
		c.Children = c.Children[:3] // without its row of buttons
		return c
	}()
	if ButtonsDrawn(other) == drawn || len(Buttons(other)) != 0 {
		t.Error("the digest of the buttons drawn must follow a button inside a container")
	}
}

// The thread tools/pagetest/containers.mjs reads: an app's report of
// three folds with buttons under them, a container that does not fold
// with an icon, a subtitle and a header divider, one that does not fold
// with a title alone, one that folds with an icon, one with no subtitle
// and one whose rich text title links and mentions, a full-width one
// with a button inside and a button under it, a plan and a long card
// beside a container, one with a long title, and one that starts open
// and holds a list, a section, an image and a button; with a person's
// messages around them. And an app's Home with a container that the
// block says starts collapsed.
//
//	tools/go.sh test ./internal/gui -run TestContainersFixture -args -write-fixtures
func TestContainersFixture(t *testing.T) {
	at := func(h, m int) string {
		return fmt.Sprint(time.Date(2026, 12, 3, h, m, 0, 0, time.UTC).Unix()) + ".000100"
	}
	bot := func(ts string, bs []blocks.Block) core.MessageItem {
		return core.MessageItem{TS: ts, UserID: "B-HARBOR", UserName: "Harbor CI", BotID: "B1", Text: "Kiosk report", Blocks: bs}
	}
	long := blockkittest.FromJSON(`[{"type":"container","block_id":"long","is_collapsible":true,"default_collapsed":true,"width":"narrow",
		"title":{"type":"plain_text","text":"Everything the harbor team shipped to the kiosks between the regatta and the first frost, with the two changes that were pulled back"},
		"subtitle":{"type":"plain_text","text":"A long title wraps inside the container and the subtitle stays under it, however many lines the title takes"},
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Eleven changes in all."}}]}]`)
	plain := blockkittest.FromJSON(`[{"type":"container","block_id":"oncall","title":{"type":"plain_text","text":"On call this week"},
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"*Rowan Ashby* has the kiosk pager until Friday. After that it goes to the dock team."}}]}]`)
	icon := blockkittest.FromJSON(`[{"type":"container","block_id":"tides","is_collapsible":true,"default_collapsed":true,
		"icon":{"type":"image","image_url":"https://kiosk.example/icons/harbor.png","alt_text":"Harbor"},
		"title":{"type":"plain_text","text":"Tide table"},
		"subtitle":{"type":"plain_text","text":"High and low water for the week"},
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"High water at 6:12 and 18:40 on Monday."}}]}]`)
	bare := blockkittest.FromJSON(`[{"type":"container","block_id":"night","is_collapsible":true,"default_collapsed":true,
		"title":{"type":"plain_text","text":"Night shift notes"},
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Pier 4 lamp is out."}}]},
		{"type":"container","block_id":"walk","is_collapsible":true,"default_collapsed":true,
		"title":{"type":"plain_text","text":"Dock walk"},
		"rich_text_title":{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[
			{"type":"text","text":"Notes from "},{"type":"link","url":"https://kiosk.example/walks/7","text":"the dock walk"},
			{"type":"text","text":" with "},{"type":"user","user_id":"U2"}]}]},
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Two cleats are loose on Pier 2."}}]}]`)
	full := blockkittest.FromJSON(`[{"type":"container","block_id":"uptime","is_collapsible":true,"width":"full",
		"title":{"type":"plain_text","text":"Kiosk uptime, every pier"},
		"subtitle":{"type":"plain_text","text":"A full-width container takes the whole width of its message"},
		"child_blocks":[
			{"type":"section","text":{"type":"mrkdwn","text":"All 14 kiosks answered every check this week, apart from Pier 9, which was moved on Friday and was off for the afternoon."}},
			{"type":"actions","block_id":"uptime-acts","elements":[
				{"type":"button","action_id":"checks","text":{"type":"plain_text","text":"See the checks"},"value":"week"}]}]},
		{"type":"actions","block_id":"uptime-more","elements":[
			{"type":"button","action_id":"snooze","text":{"type":"plain_text","text":"Snooze the report"},"value":"1w"}]}]`)
	// A plan, a container that folds and a card long enough to fold, in
	// one message: the page's three folds side by side.
	rollout := bot(at(10, 55), append(blockkittest.Plan("Rollout plan", "complete", "in_progress", "pending"),
		blockkittest.FromJSON(`[{"type":"container","block_id":"rollout-notes","is_collapsible":true,"default_collapsed":true,
			"title":{"type":"plain_text","text":"Rollout notes"},
			"subtitle":{"type":"plain_text","text":"Three stores this week"},
			"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Pier 2 first, then Pier 4 and Pier 9."}}]}]`)...))
	rollout.LegacyAttachments = []blocks.LegacyAttachment{{AuthorName: "Build bot", Title: "Kiosk app build", Text: strings.Join([]string{
		"Build 418 finished on the kiosk runner.", "Unit tests: 1,204 passed.", "Lint: clean.", "Bundle size: 2.1 MB, down 40 KB.",
		"Screens checked: onboarding, checkout, receipts.", "Deploy window: Thursday after the morning rush.", "Owner on call: the kiosk team."}, "\n")}}
	say := func(ts, id, name, text string) core.MessageItem {
		return core.MessageItem{TS: ts, UserID: id, UserName: name, Text: text}
	}
	const report, move = 1, 10
	t3 := Thread{
		TeamID: "T1", ChannelID: "C1", ThreadTS: at(9, 41),
		Parent: say(at(9, 41), "U1", "Ines Okafor", "Morning. Harbor CI posts the week's kiosk report here."),
		Replies: []core.MessageItem{
			say(at(9, 43), "U2", "Rowan Ashby", "I only need the blocked ones."),
			report: bot(at(9, 58), blockkittest.ContainerReport()),
			say(at(10, 2), "U1", "Ines Okafor", "The digest is under it."),
			bot(at(10, 12), blockkittest.ContainerDigest()),
			bot(at(10, 15), plain),
			bot(at(10, 25), icon),
			bot(at(10, 35), bare),
			bot(at(10, 45), full),
			rollout,
			bot(at(11, 20), long),
			move: bot(at(11, 30), blockkittest.ContainerWithButton("U1", "https://kiosk.example/runbook")),
			say(at(11, 41), "U2", "Rowan Ashby", "Thanks, that is all of it."),
		},
		UserNames:    map[string]string{"U1": "Ines Okafor", "U2": "Rowan Ashby"},
		ChannelNames: map[string]string{"C1": "kiosk-app"},
		Now:          time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC),
	}
	html, _ := renderThread(t3)
	checkFixture(t, "containers", "thread.html", html)
	// The same thread with a reaction on the report and on the kiosk
	// move, as slk draws a message again when one arrives.
	t3.Replies[report].Reactions = []core.ReactionItem{{Emoji: "eyes", Count: 1}}
	t3.Replies[move].Reactions = []core.ReactionItem{{Emoji: "white_check_mark", Count: 2}}
	html, _ = renderThread(t3)
	checkFixture(t, "containers", "thread-reacted.html", html)
	if n := len(regexp.MustCompile(`<div class="cb[ "]`).FindAllString(html, -1)); n != 12 {
		t.Errorf("the fixture draws %d containers, want 12", n)
	}
	// An app's Home has no fold: its container is drawn open.
	home, _ := renderAppHome(AppHome{TeamID: "T1", ChannelID: "D1", ViewID: "VH1", AppName: "Harbor CI", Messages: true, Blocks: []HomeBlock{
		{Block: blocks.HeaderBlock{Text: "This week"}},
		{Block: blockkittest.ContainerReport()[0]},
		{Block: blocks.ContextBlock{Elements: []blocks.ContextElement{{Text: "Updated a minute ago"}}}},
	}})
	checkFixture(t, "containers", "apphome.html", home)
	if strings.Contains(home, "folds") || strings.Contains(home, "shut") {
		t.Errorf("the Home's container must be drawn open, with no fold: %s", home)
	}
}
