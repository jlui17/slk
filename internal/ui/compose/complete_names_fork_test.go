package compose

import (
	"slices"
	"testing"

	"github.com/gammons/slk/internal/bubbles/channelpicker"
	"github.com/gammons/slk/internal/ui/mentionpicker"
)

// SendNames answers a word of a box's text with the names a send turns
// into a mention that the word may start, and with no other: the page
// draws a name as a mention only when it is one of these.
func TestSendNamesAreTheNamesASendRewrites(t *testing.T) {
	m := New("general")
	m.SetUsers([]mentionpicker.User{
		{ID: "U1", DisplayName: "Owen Pike", Username: "owen"},
		{ID: "U2", DisplayName: "Owen", Username: "o"},
		{ID: "U3", DisplayName: "Mei-Lin Castell", Username: "mei"},
	})
	m.SetUserGroups(map[string]string{"S1": "kiosk-crew"})
	m.SetChannels([]channelpicker.Channel{{ID: "C1", Name: "kiosk-app"}})
	c := m.Completer()

	for _, tt := range []struct {
		trigger byte
		word    string
		want    []string
	}{
		{'@', "Owen", []string{"Owen Pike", "Owen"}},
		{'@', "Owen,", []string{"Owen"}},
		{'@', "here.", []string{"here"}},
		{'@', "kiosk-crew:", []string{"kiosk-crew"}},
		{'@', "Mei-Lin", []string{"Mei-Lin Castell"}},
		{'@', "Ow", nil},
		{'@', "Nobody", nil},
		{'@', "Owens", nil},
		{'@', "kiosk-app", nil},
		{'@', "", nil},
		{'#', "kiosk-app", []string{"kiosk-app"}},
		{'#', "kiosk-app)", []string{"kiosk-app"}},
		{'#', "kiosk-apps", nil},
		{'#', "Owen", nil},
	} {
		got := c.SendNames(tt.trigger, tt.word)
		if !slices.Equal(got, tt.want) {
			t.Errorf("SendNames(%q, %q) = %q, want %q", tt.trigger, tt.word, got, tt.want)
		}
		for _, name := range got {
			typed := string(tt.trigger) + name
			if sent := m.TranslateMentionsForSend(typed); sent == typed {
				t.Errorf("SendNames(%q, %q) answers %q, which a send leaves as typed", tt.trigger, tt.word, name)
			}
		}
	}
}

// OwnEmoji knows the workspace's own emoji and no standard one.
func TestOwnEmojiIsTheWorkspacesOwn(t *testing.T) {
	m := New("general")
	m.SetEmojiCustoms(map[string]string{"tidewater": "https://emoji.invalid/tidewater.png"})
	c := m.Completer()
	if !c.OwnEmoji("tidewater") {
		t.Error("OwnEmoji(tidewater) = false for one of the workspace's own")
	}
	if c.OwnEmoji("tada") {
		t.Error("OwnEmoji(tada) = true for a standard emoji")
	}
}
