package messages

import (
	"encoding/json"
	stdimage "image"
	"maps"
	"slices"
	"testing"
	"time"

	"github.com/slack-go/slack"

	emojiutil "github.com/gammons/slk/internal/emoji"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
	"github.com/gammons/slk/internal/ui/peerstatus"
	"github.com/gammons/slk/internal/usernames"
)

// richTextMention returns Block Kit whose only mention of userID is a
// rich_text user element: the ID is in no text field.
func richTextMention(t *testing.T, userID string) []blockkit.Block {
	t.Helper()
	var p struct {
		Blocks slack.Blocks `json:"blocks"`
	}
	raw := `{"blocks":[{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[` +
		`{"type":"text","text":"ping "},{"type":"user","user_id":"` + userID + `"}]}]}]}`
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		t.Fatal(err)
	}
	return blockkit.Parse(p.Blocks)
}

// thumbsUpURL is the image a :thumbsup: draws in emoji image mode.
var thumbsUpURL = emojiutil.CDNBaseURL + "1f44d.png"

// forkBlockRichText is a rich text that draws :thumbsup: and <#C9>.
const forkBlockRichText = `{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[` +
	`{"type":"emoji","name":"thumbsup"},{"type":"text","text":" done in "},{"type":"channel","channel_id":"C9"}]}]}`

// forkBlocks are the block kinds the fork draws, each holding
// :thumbsup: and <#C9> in a place it draws: a table cell, a plan
// task's details, a plan task's output, a task card.
var forkBlocks = map[string]func() []blockkit.Block{
	"a table cell": func() []blockkit.Block {
		return []blockkit.Block{blockkit.TableBlock{Rows: [][]string{{"Status"}, {":thumbsup: done in <#C9>"}}}}
	},
	"a plan task's details": func() []blockkit.Block {
		return blockkittest.FromJSON(`[{"type":"plan","title":"Checklist","tasks":[{"type":"task_card","task_id":"t1",` +
			`"title":"Look","status":"complete","details":` + forkBlockRichText + `}]}]`)
	},
	"a plan task's output": func() []blockkit.Block {
		return blockkittest.FromJSON(`[{"type":"plan","title":"Checklist","tasks":[{"type":"task_card","task_id":"t1",` +
			`"title":"Look","status":"complete","output":` + forkBlockRichText + `}]}]`)
	},
	"a task card": func() []blockkit.Block {
		return blockkittest.FromJSON(`[{"type":"task_card","task_id":"t1","title":"Look","status":"complete","details":` +
			forkBlockRichText + `}]`)
	},
}

// withForkBlock is prMessages(7) with the last message drawn from
// kind's block. The last message is the cursor's, so z opens a plan.
func withForkBlock(kind string) func() []MessageItem {
	return func() []MessageItem {
		msgs := prMessages(7)
		msgs[6].Text = "fallback"
		msgs[6].Blocks = forkBlocks[kind]()
		return msgs
	}
}

// openPlan opens the cursor message's plan, as z does once the pane is
// drawn.
func openPlan(m *Model) {
	_ = m.View(prH, prW)
	m.ToggleAttachmentFold()
}

// emojiArrives is a setup that draws :thumbsup: cold in image mode and
// opens a plan, and the event that lands its image.
func emojiArrives() (setup, event func(m *Model)) {
	ff := newFakePlaceFetcher()
	setup = func(m *Model) {
		emojiutil.SetImageMode(true, 2)
		m.SetEmojiContext(EmojiContext{PlaceCtx: emojiutil.PlaceContext{Fetcher: ff}, Cells: 2})
		openPlan(m)
	}
	event = func(m *Model) {
		ff.setPrerendered(emojiutil.EmojiCacheKey(thumbsUpURL), stdimage.Pt(2, 1), imgpkg.Render{
			Cells: stdimage.Pt(2, 1),
			Lines: []string{"\U0010EEEE\U0010EEEE"},
		})
		m.HandleEmojiImageReady(thumbsUpURL)
	}
	return setup, event
}

// Every event the channel pane handles without a full rebuild leaves
// the pane exactly as a full rebuild would (assertMatchesFullRebuild),
// rendering only the entries it changed. A dependency an event misses
// shows here as a row that differs from the full rebuild's.
func TestModel_TargetedInvalidationMatchesFullRebuild(t *testing.T) {
	base := prMessages(7) // U1 wrote the even ones, U2 the odd ones
	base[2].Text = "hi <@U7>"
	base[4].Text = "ping"
	base[4].Blocks = richTextMention(t, "U8")
	base[6].Reactions = []ReactionItem{{Emoji: "eyes", Count: 1}, {Emoji: "tada", Count: 2}}
	base[3].Reactions = []ReactionItem{{Emoji: "eyes", Count: 1}}
	ts := tsOf(base)
	odd := []string{ts[1], ts[3], ts[5]}
	even := []string{ts[0], ts[2], ts[4], ts[6]}
	later := time.Now().Add(time.Hour)
	store := usernames.FromMap(map[string]string{"U7": "gus"})
	avatars := map[string]string{}

	type oracleCase struct {
		name     string
		msgs     func() []MessageItem // the starting messages; base when nil
		setup    func(m *Model)       // before the first View
		event    func(m *Model)
		rendered []string // entries rendered again by the event's View
	}
	var forkBlockCases []oracleCase
	for _, kind := range slices.Sorted(maps.Keys(forkBlocks)) {
		setup, event := emojiArrives()
		forkBlockCases = append(forkBlockCases,
			oracleCase{name: "an emoji image lands in " + kind, msgs: withForkBlock(kind), setup: setup, event: event, rendered: []string{ts[6]}},
			oracleCase{
				name: "a channel mentioned in " + kind + " is renamed",
				msgs: withForkBlock(kind),
				setup: func(m *Model) {
					m.SetChannelNames(map[string]string{"C9": "old"})
					openPlan(m)
				},
				event:    func(m *Model) { m.SetChannelNames(map[string]string{"C9": "renamed"}) },
				rendered: []string{ts[6]},
			})
	}

	cases := append(forkBlockCases, []oracleCase{
		{
			name:     "a mentioned name changes in the store",
			setup:    func(m *Model) { m.SetUserNames(store) },
			event:    func(m *Model) { store.Set("U7", "gustav"); m.SetUserNames(store) },
			rendered: []string{ts[2]},
		},
		{
			name:     "another name store",
			setup:    func(m *Model) { m.SetUserNames(usernames.FromMap(map[string]string{"U7": "gus"})) },
			event:    func(m *Model) { m.SetUserNames(usernames.FromMap(map[string]string{"U7": "gus", "U8": "hal"})) },
			rendered: []string{ts[4]},
		},
		{
			// A name written to the shared store with no message for
			// this pane, then a resolve for someone else: the next
			// SetUserNames still re-renders the first name's rows.
			name:  "a store write, a resolve for another user, then SetUserNames",
			setup: func(m *Model) { m.SetUserNames(usernames.FromMap(map[string]string{"U7": "gus"})) },
			event: func(m *Model) {
				m.userNames.Set("U7", "gustav")
				m.PatchUserName("U8", "hal")
				_ = m.View(prH, prW)
				m.SetUserNames(m.userNames)
			},
			rendered: []string{ts[2], ts[4]},
		},
		{
			name:  "an avatar lands",
			setup: func(m *Model) { m.SetAvatarFunc(func(id string) string { return avatars[id] }) },
			event: func(m *Model) {
				avatars["U2"] = "▀▀▀▀\n▄▄▄▄"
				m.HandleAvatarReady("U2")
			},
			rendered: odd,
		},
		{name: "an image lands", event: func(m *Model) { m.HandleImageReady("general", ts[3], "img-key") }, rendered: []string{ts[3]}},
		{name: "an author's name", event: func(m *Model) { m.PatchUserName("U1", "alicia") }, rendered: even},
		{name: "a name mentioned in text", event: func(m *Model) { m.PatchUserName("U7", "gus") }, rendered: []string{ts[2]}},
		{name: "a name mentioned in a block", event: func(m *Model) { m.PatchUserName("U8", "hal") }, rendered: []string{ts[4]}},
		{name: "a name nobody here uses", event: func(m *Model) { m.PatchUserName("U99", "zed") }},
		{
			name:     "an author's status",
			event:    func(m *Model) { m.PatchUserStatus("U2", peerstatus.Status{Emoji: ":calendar:"}) },
			rendered: odd,
		},
		{
			name: "an author's status expires",
			setup: func(m *Model) {
				m.SetUserStatuses(map[string]peerstatus.Status{"U2": {Emoji: ":calendar:", Expires: later}})
			},
			event:    func(m *Model) { m.ExpireStatuses(later.Add(time.Minute)) },
			rendered: odd,
		},
		{name: "another client marks read", event: func(m *Model) { m.SetLastReadTS(ts[3]) }},
		{
			name:  "the new divider moves",
			setup: func(m *Model) { m.SetLastReadTS(ts[1]) },
			event: func(m *Model) { m.SetLastReadTS(ts[5]) },
		},
		{name: "reaction nav starts", event: func(m *Model) { m.EnterReactionNav() }, rendered: []string{ts[6]}},
		{
			name:     "reaction nav right",
			setup:    func(m *Model) { m.EnterReactionNav() },
			event:    func(m *Model) { m.ReactionNavRight() },
			rendered: []string{ts[6]},
		},
		{
			name:     "reaction nav left",
			setup:    func(m *Model) { m.EnterReactionNav() },
			event:    func(m *Model) { m.ReactionNavLeft() },
			rendered: []string{ts[6]},
		},
		{
			name:     "reaction nav ends",
			setup:    func(m *Model) { m.EnterReactionNav() },
			event:    func(m *Model) { m.ExitReactionNav() },
			rendered: []string{ts[6]},
		},
		{
			// The highlight was drawn on the last message; the cursor
			// moved under the nav, and a reaction on the new cursor
			// message clamps the nav: both entries change.
			name:  "reaction nav after the cursor moved",
			setup: func(m *Model) { m.EnterReactionNav() },
			event: func(m *Model) {
				m.SelectByIndex(3)
				_ = m.View(prH, prW)
				m.UpdateReaction(ts[3], "tada", "U9", false)
			},
			rendered: []string{ts[3], ts[6]},
		},
		{name: "the fetch lands unchanged", event: func(m *Model) { m.SetMessages(slices.Clone(base)) }},
		{
			name: "the fetch lands with an edit, a new message and one gone",
			event: func(m *Model) {
				msgs := slices.Clone(base[1:])
				msgs[2].Text = "edited"
				msgs = append(msgs, MessageItem{TS: "1700400000.000100", UserID: "U3", UserName: "carol", Text: "new", Timestamp: "11:00 AM"})
				m.SetMessages(msgs)
			},
			rendered: []string{ts[3], ts[6], "1700400000.000100"},
		},
		{
			name: "another channel",
			event: func(m *Model) {
				m.SetChannel("random", "")
				m.SetMessages([]MessageItem{
					{TS: "1600000000.000100", UserID: "U1", UserName: "alice", Text: "elsewhere", Timestamp: "9:00 AM"},
					{TS: "1600000001.000100", UserID: "U2", UserName: "bob", Text: "also", Timestamp: "9:01 AM"},
				})
			},
			rendered: []string{"1600000000.000100", "1600000001.000100"},
		},
		{
			name:     "older messages arrive",
			msgs:     func() []MessageItem { return slices.Clone(base[2:]) },
			event:    func(m *Model) { m.PrependMessages(slices.Clone(base[:2])) },
			rendered: []string{ts[0], ts[1]},
		},
		{
			name: "a sent message gets its ts",
			msgs: func() []MessageItem {
				return append(slices.Clone(base), MessageItem{TS: "local:1", UserID: "U1", UserName: "alice", Text: "sent"})
			},
			event: func(m *Model) {
				m.SwapLocalSent("local:1", MessageItem{TS: "1700400000.000100", UserID: "U1", UserName: "alice", Text: "sent", Timestamp: "11:00 AM"})
			},
			rendered: []string{"1700400000.000100"},
		},
		{
			name: "a send fails",
			msgs: func() []MessageItem {
				return append(slices.Clone(base), MessageItem{TS: "local:1", UserID: "U1", UserName: "alice", Text: "sent"})
			},
			event:    func(m *Model) { m.RemoveLocalSent("local:1") },
			rendered: []string{ts[6]},
		},
		{
			name: "the sent copy replaces the echo",
			event: func(m *Model) {
				m.UpsertSelfSent(MessageItem{TS: ts[5], UserID: "U2", UserName: "bob", Text: "line one\nline two", Timestamp: "10:30 AM"})
			},
			rendered: []string{ts[5]},
		},
		{
			name: "the sent copy lands first",
			event: func(m *Model) {
				m.UpsertSelfSent(MessageItem{TS: "1700400000.000100", UserID: "U2", UserName: "bob", Text: "sent", Timestamp: "11:00 AM"})
			},
			rendered: []string{ts[6], "1700400000.000100"},
		},
		{
			// Selected rows are built when drawn, in the focus of that
			// moment: an event under another focus renders only the
			// entries it changes, and SetFocused only the selected one.
			name: "a name after a focus change",
			event: func(m *Model) {
				m.SetFocused(false)
				_ = m.View(prH, prW)
				m.PatchUserName("U7", "gus")
			},
			rendered: []string{ts[2], ts[6]},
		},
		{name: "the cursor moves up", event: func(m *Model) { m.MoveUp() }},
		{name: "the cursor jumps", event: func(m *Model) { m.SelectByIndex(1) }},
		{
			name: "the cursor visits every message",
			event: func(m *Model) {
				for i := range base {
					m.SelectByIndex(i)
					_ = m.View(prH, prW)
				}
			},
		},
		{
			// The visited message drew its selected rows; the reaction
			// renders it again, and its selected rows with it.
			name: "a reaction on a message the cursor visited",
			event: func(m *Model) {
				m.SelectByIndex(2)
				_ = m.View(prH, prW)
				m.SelectByIndex(5)
				_ = m.View(prH, prW)
				m.UpdateReaction(ts[2], "tada", "U9", false)
			},
			rendered: []string{ts[2]},
		},
	}...)
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Cleanup(func() { emojiutil.SetImageMode(false, 2) })
			msgs := slices.Clone(base)
			if tc.msgs != nil {
				msgs = tc.msgs()
			}
			m := New(msgs, "general")
			m.SetFocused(true)
			if tc.setup != nil {
				tc.setup(m)
			}
			_ = m.View(prH, prW)
			before := slices.Clone(m.list.Entries())

			tc.event(m)
			_ = m.View(prH, prW)

			if got := rerendered(before, m.list.Entries()); !slices.Equal(got, tc.rendered) {
				t.Errorf("rendered %v again, want %v", got, tc.rendered)
			}
			assertMatchesFullRebuild(t, m)
		})
	}
}
