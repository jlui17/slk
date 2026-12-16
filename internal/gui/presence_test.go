package gui

import (
	"strings"
	"testing"
	"time"
)

// The part draws the menu's rows in groups, each row named by slk's own
// label (the action sends it back) and worded for a reader; the state in
// force has a check with the word "current", and a status's text and a
// recent status's are escaped.
func TestRenderPresence(t *testing.T) {
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, time.Local)
	html, images := renderPresence(Presence{
		TeamID: "T1", Presence: "away", DND: true, DNDEnd: now.Add(90 * time.Minute),
		StatusEmoji: "shipit", StatusText: `<i>Shipping</i> & "more"`, StatusExpires: now.Add(26 * time.Hour),
		Rows: []PresenceRow{
			{Kind: "active", Label: "Active"},
			{Kind: "away", Label: "Away", Current: true},
			{Kind: "wfh", Label: "Working from home"},
			{Kind: "set-status", Label: "Set a status..."},
			{Kind: "recent", Label: `:tea: <b>tea</b>`, Emoji: ":tea:", Text: "<b>tea</b>"},
			{Kind: "snooze", Label: "Snooze for 20 minutes"},
			{Kind: "snooze-custom", Label: "Snooze custom..."},
			{Kind: "clear-status", Label: "Clear status"},
			{Kind: "end-dnd", Label: "End snooze / DND"},
		},
		ClearAfter: []string{"Don't clear", "Today"}, ClearDefault: 1,
		EmojiCustoms: map[string]string{"shipit": "https://emoji.example/shipit.png"},
		Now:          now,
	})
	for _, want := range []string{
		`<div class="me" data-team="T1"><div class="me-face"><span class="me-pres dnd"><span class="g" aria-hidden="true">` + svgNotDistb + `</span><span class="w">Do not disturb</span><span class="until">until 11:30 AM</span></span>`,
		`<span class="t">&lt;i&gt;Shipping&lt;/i&gt; &amp; &#34;more&#34;</span>`,
		`<span class="me-until">Your status clears on Friday at 12:00 PM</span>`,
		`<p class="me-lab" aria-hidden="true">Presence</p><button type="button" class="me-row" tabindex="-1" data-kind="active" data-label="Active">`,
		`data-kind="away" data-label="Away" aria-current="true"><span class="g" aria-hidden="true">` + svgAway + `</span><span class="nm">Away</span><span class="cur" role="img" aria-label="current">`,
		`data-kind="set-status" data-label="Set a status..."><span class="g" aria-hidden="true">` + svgPencil + `</span><span class="nm">Set a status…</span>`,
		`data-kind="recent" data-label=":tea: &lt;b&gt;tea&lt;/b&gt;"><span class="g" aria-hidden="true">🍵</span><span class="nm">&lt;b&gt;tea&lt;/b&gt;</span>`,
		`<span class="nm">Snooze for a number of minutes…</span>`,
		`<span class="nm">Turn off do not disturb</span>`,
		`<div class="me-clear" data-default="1"><i data-i="0">Don&#39;t clear</i><i data-i="1">Today</i></div>`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("the part lacks %s:\n%s", want, html)
		}
	}
	// The groups come in their order, the status's rows together.
	order := []string{`aria-label="Presence"`, `aria-label="Status"`, `data-kind="wfh"`, `data-kind="set-status"`, `data-kind="clear-status"`, `aria-label="Recent"`, `aria-label="Do not disturb"`, `data-kind="end-dnd"`}
	at := 0
	for _, s := range order {
		i := strings.Index(html[at:], s)
		if i < 0 {
			t.Fatalf("%s is missing or out of order:\n%s", s, html)
		}
		at += i
	}
	if len(images) != 1 {
		t.Errorf("images %v, want the custom emoji's", images)
	}
	if strings.Contains(html, "<b>") || strings.Contains(html, "<i>") {
		t.Errorf("markup from a status reached the page:\n%s", html)
	}
	if html, _ := renderPresence(Presence{}); html != "" {
		t.Errorf("with no workspace the part is %q", html)
	}
	face, _ := renderPresence(Presence{TeamID: "T1", Presence: "active", Now: now})
	if !strings.Contains(face, `<span class="me-pres"><span class="g" aria-hidden="true">`+svgActive+`</span><span class="w">Active</span></span><span class="me-st none">No status</span>`) {
		t.Errorf("active with no status:\n%s", face)
	}
	// Do not disturb whose end passed shows the presence under it.
	face, _ = renderPresence(Presence{TeamID: "T1", Presence: "active", DND: true, DNDEnd: now.Add(-time.Minute), Now: now})
	if strings.Contains(face, "Do not disturb") || !strings.Contains(face, `<span class="w">Active</span>`) {
		t.Errorf("an ended snooze:\n%s", face)
	}
}

// whenWords names a time with nothing relative in it.
func TestWhenWords(t *testing.T) {
	now := time.Date(2026, 12, 3, 22, 0, 0, 0, time.Local) // a Thursday
	for _, c := range []struct {
		at         time.Time
		clock24    bool
		day, clock string
	}{
		{now.Add(time.Hour), false, "", "11:00 PM"},
		{now.Add(time.Hour), true, "", "23:00"},
		{now.Add(11 * time.Hour), false, "Friday", "9:00 AM"},
		{now.Add(5 * 24 * time.Hour), true, "Tuesday", "22:00"},
		{now.Add(8 * 24 * time.Hour), false, "December 11", ""},
	} {
		day, clock := whenWords(c.at, now, c.clock24)
		if day != c.day || clock != c.clock {
			t.Errorf("%s: %q %q, want %q %q", c.at, day, clock, c.day, c.clock)
		}
	}
}
