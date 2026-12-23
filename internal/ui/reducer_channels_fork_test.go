package ui

import (
	"strings"
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// A conversation whose channel is stamped synced a moment ago, with none
// of its messages in the cache, still asks Slack when it is opened, and
// draws what Slack answers. The stamp alone cannot tell a conversation
// Slack said is empty from one whose messages were not kept or could
// not be read (an older slk on the same cache stamps without keeping, a
// failed read answers no rows): taken as fresh, it drew "No messages
// yet" and asked nothing until the stamp aged out.
func TestChannelOpen_SyncedWithNoCachedMessagesAsksSlack(t *testing.T) {
	fetches := 0
	a := newHarnessApp(t, withApp(func(a *App) {
		a.activeTeamID = "T1"
		a.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
			ReadCache: func(ids.ChannelID) []messages.MessageItem { return nil },
			SyncedAt:  func(ids.ChannelID) int64 { return time.Now().Unix() },
			Fetch: func(id ids.ChannelID, _ string) core.Msg {
				fetches++
				return MessagesLoadedMsg{ChannelID: string(id), Messages: []messages.MessageItem{
					{TS: "1.0", UserName: "ben", UserID: "U1", Text: "The kiosk screens arrive on Thursday.", Timestamp: "9:28 AM"},
				}}
			},
			MarkRead: func(ids.ChannelID, ids.MessageTS) core.Msg { return nil },
		}))
	}))

	_, cmd := a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	for _, msg := range drainCmds(cmd) {
		_, _ = a.Update(msg)
	}
	if fetches != 1 {
		t.Errorf("a synced channel with no cached messages asked Slack %d times when opened, want 1", fetches)
	}
	if screen := ansi.Strip(a.View().Content); !strings.Contains(screen, "The kiosk screens arrive on Thursday.") || strings.Contains(screen, "No messages yet") {
		t.Errorf("the open conversation does not show its message:\n%s", screen)
	}
}

// emptyConversationApp is an App on conversation C1, which Slack says
// is empty and the cache holds no row of: a fetch stamps it synced, as
// slk's own does, and answers no messages. fetches counts the requests,
// and syncedAt is the channel's stamp in the cache.
func emptyConversationApp(t *testing.T, fetches *int, syncedAt *int64) *App {
	t.Helper()
	return newHarnessApp(t, withApp(func(a *App) {
		a.activeTeamID = "T1"
		a.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
			ReadCache: func(ids.ChannelID) []messages.MessageItem { return nil },
			SyncedAt:  func(ids.ChannelID) int64 { return *syncedAt },
			Fetch: func(id ids.ChannelID, _ string) core.Msg {
				*fetches++
				*syncedAt = time.Now().Unix()
				return MessagesLoadedMsg{ChannelID: string(id), Messages: []messages.MessageItem{}}
			},
			MarkRead: func(ids.ChannelID, ids.MessageTS) core.Msg { return nil },
		}))
	}))
}

// openC1 opens conversation C1 and returns the screen as the opening
// draws it, before any fetch answers.
func openC1(a *App) (atOnce string) {
	_, cmd := a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	atOnce = ansi.Strip(a.View().Content)
	for _, msg := range drainCmds(cmd) {
		_, _ = a.Update(msg)
	}
	return atOnce
}

// An empty conversation this slk itself asked Slack for is drawn at
// once, with nothing asked, when it is opened again within the 30 s a
// fresh cache lasts, as one with messages is. The opening asks Slack
// about a fresh stamp with no rows because the stamp alone cannot say
// the conversation is empty; this slk's own fetch can, and without its
// word each opening showed "Loading messages..." and sent a request.
func TestChannelOpen_EmptyConversationThisSlkFetchedIsAskedForOnce(t *testing.T) {
	fetches, syncedAt := 0, int64(0)
	a := emptyConversationApp(t, &fetches, &syncedAt)

	openC1(a)
	for opening := 2; opening <= 5; opening++ {
		if atOnce := openC1(a); !strings.Contains(atOnce, "No messages yet") || strings.Contains(atOnce, "Loading messages") {
			t.Errorf("opening %d of an empty conversation does not draw No messages yet at once:\n%s", opening, atOnce)
		}
	}
	if fetches != 1 {
		t.Errorf("five openings of an empty conversation asked Slack %d times, want 1", fetches)
	}
}

// The word of this slk's own fetch ends when a message arrives in the
// conversation or one is sent to it: the conversation is no longer
// empty, whatever the cache holds of it, and the next opening asks. It
// ends at a reconnect too: a stamp another slk writes after it is fresh,
// and the word is from before what the socket missed.
func TestChannelOpen_EmptyConversationIsAskedForAgain(t *testing.T) {
	said := messages.MessageItem{TS: "1700000001.000100", UserID: "U1", UserName: "ben", Text: "The kiosk screens arrive on Thursday."}
	for _, c := range []struct {
		after string
		then  func(a *App, syncedAt *int64)
	}{
		{"a message arrives", func(a *App, _ *int64) {
			_, _ = a.Update(NewMessageMsg{ChannelID: "C1", Message: said})
		}},
		{"a message is sent", func(a *App, _ *int64) {
			_, _ = a.Update(MessageSentMsg{ChannelID: "C1", Message: said})
		}},
		{"a reconnect, and another slk's stamp since", func(a *App, syncedAt *int64) {
			reconnect := time.Now().Add(2 * time.Second)
			_, _ = a.Update(CacheStaleBeforeMsg{WorkspaceID: "T1", Before: reconnect})
			*syncedAt = reconnect.Unix()
		}},
	} {
		t.Run(c.after, func(t *testing.T) {
			fetches, syncedAt := 0, int64(0)
			a := emptyConversationApp(t, &fetches, &syncedAt)
			openC1(a)
			c.then(a, &syncedAt)
			openC1(a)
			if fetches != 2 {
				t.Errorf("the conversation was asked for %d times, want 2: once when first opened, once after", fetches)
			}
		})
	}
}
