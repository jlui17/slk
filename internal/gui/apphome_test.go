package gui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core/blocks"
)

// homeOf is an invented app's Home: text, a select, a main button, a
// button that asks first, a link button and a control slk cannot press.
func homeOf() AppHome {
	return AppHome{
		TeamID: "T1", ChannelID: "D1", ViewID: "VH1", AppName: "Fixit", Messages: true,
		Blocks: []HomeBlock{
			{Block: blocks.HeaderBlock{Text: "Open reports"}},
			{Block: blocks.SectionBlock{BlockID: "sort", Text: "*4 kiosks* need a look"}, Controls: []HomeControl{
				{Block: "sort", Action: "order", Type: "static_select", Supported: true, Placeholder: "Sort by", Chosen: 0,
					Options: []FormOption{{"Newest first", "new"}, {"Oldest first", "old"}}, Drawn: "d-order"},
			}},
			{Block: blocks.ActionsBlock{BlockID: "acts"}, Controls: []HomeControl{
				{Block: "acts", Action: "take", Type: "button", Supported: true, Label: "Take the next report", Style: "primary", Drawn: "d-take"},
				{Block: "acts", Action: "close-all", Type: "button", Supported: true, Label: "Close all", Style: "danger",
					Confirm: &HomeConfirm{Title: "Close 4 reports?", Text: "The riders who sent them are told.", Yes: "Close them", No: "Cancel"}, Drawn: "d-close-all"},
				{Block: "acts", Action: "map", Type: "button", Supported: true, Label: "Station map", URL: "https://example.com/map", Drawn: "d-map"},
				{Block: "acts", Action: "when", Type: "datepicker", Label: "", Drawn: "d-when"},
			}},
			{Block: blocks.ContextBlock{Elements: []blocks.ContextElement{{Text: "Updated a minute ago"}}}},
		},
	}
}

// The Home part draws the blocks, each control a row named by its ids,
// the question a button asks, and the tabs; every string is escaped.
func TestRenderAppHome(t *testing.T) {
	got, _ := renderAppHome(homeOf())
	for _, want := range []string{
		`<div class="vw home" data-view="apphome" data-team="T1" data-channel="D1" data-home-view="VH1">`,
		`<header class="head-in" data-title="Fixit"><span class="chan">Fixit</span><nav class="apptabs"`,
		`<button type="button" class="apptab" data-tab="home" aria-current="page">Home</button>`,
		`<strong>4 kiosks</strong>`,
		`<div class="vrow hrow" data-key="sort/order" data-block="sort" data-action="order" data-kind="select" data-drawn="d-order"><select class="hsel" aria-label="Sort by"><option value="new" selected>Newest first</option>`,
		`data-kind="button" data-drawn="d-take"><span class="btn hbtn main" role="button">Take the next report</span>`,
		`data-drawn="d-close-all" data-ask-title="Close 4 reports?" data-ask-text="The riders who sent them are told." data-ask-yes="Close them"><span class="btn hbtn warn" role="button">Close all</span>`,
		`data-kind="link" data-drawn="d-map"><span class="btn hbtn" role="button">Station map <svg`,
		`data-kind="needs-slack" data-drawn="d-when"><span class="btn hbtn" role="button" aria-disabled="true">datepicker</span><span class="hnote">needs Slack</span>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("Home lacks %q:\n%s", want, got)
		}
	}
	h := homeOf()
	h.AppName = `<img src=x onerror=alert(1)>`
	h.Blocks[2].Controls[0].Label = `<b>x</b>`
	if got, _ := renderAppHome(h); strings.Contains(got, "<img") || strings.Contains(got, "<b>x") {
		t.Errorf("not escaped:\n%s", got)
	}
	if got, _ := renderAppHome(AppHome{}); got != "" {
		t.Errorf("no Home draws %q", got)
	}
	if got := renderAppTabs(AppTabs{"T1", "D1"}, "messages"); !strings.Contains(got, `data-tab="messages" aria-current="page">Messages`) {
		t.Errorf("tabs: %s", got)
	}
}

// The Home tools/pagetest/apps.mjs drives is what internal/gui renders.
//
//	tools/go.sh test ./internal/gui -run TestAppHomeFixtures -args -write-fixtures
func TestAppHomeFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "apps")
	home, _ := renderAppHome(homeOf())
	for name, html := range map[string]string{"apphome.html": home, "apptabs.html": renderAppTabs(AppTabs{"T1", "D1"}, "messages")} {
		path := filepath.Join(dir, name)
		if *writeFixtures {
			if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != html {
			t.Errorf("%s is not what internal/gui renders (err %v); write it again with -write-fixtures", name, err)
		}
	}
}
