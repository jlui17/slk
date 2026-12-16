package ui

import (
	"errors"
	"fmt"
	"html"
	"image"
	"image/color"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/imgrender"
	"github.com/gammons/slk/internal/ui/messages"
)

// uploadCall is one batch the fake upload was asked to send.
type uploadCall struct {
	channel, thread, caption string
	files                    []string // each "name:size:mime:bytes"
}

// recordUploads has app's uploads go to a fake that records each batch
// and answers nothing: a test hands slk the progress and result itself.
// The upload's toasts set no timers.
func recordUploads(t *testing.T, app *App) *[]uploadCall {
	noToastTimers(t)
	calls := &[]uploadCall{}
	app.setUploaderForTest(func(channelID, threadTS, caption string, atts []core.PendingAttachment) tea.Cmd {
		c := uploadCall{channel: channelID, thread: threadTS, caption: caption}
		for _, f := range atts {
			c.files = append(c.files, fmt.Sprintf("%s:%d:%s:%s", f.Filename, f.Size, f.Mime, f.Bytes))
		}
		*calls = append(*calls, c)
		return nil
	})
	return calls
}

// attach is the page's upload of a file named name holding body, for
// the thread pageApp opens, or with channel set for the conversation
// channelApp shows.
func attach(id, name, body string, channel bool) gui.Action {
	t := gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}
	if channel {
		t.ThreadTS = ""
	}
	return gui.Action{Type: gui.ActionAttach, ID: id, Target: t, Args: &gui.Attach{Name: name, Bytes: []byte(body)}}
}

func detach(id string, index int, name string, size int64) gui.Action {
	return gui.Action{Type: gui.ActionDetach, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &gui.Detach{Index: index, Name: name, Size: size}}
}

func boxFileNames(box *compose.Model) []string {
	var out []string
	for _, f := range box.Attachments() {
		out = append(out, f.Filename)
	}
	return out
}

func outcomeOf(page, id string) string {
	i := strings.Index(page, `<i data-id="`+id+`" data-state="`)
	if i < 0 {
		return ""
	}
	page = page[i:]
	return html.UnescapeString(page[:strings.Index(page, "</i>")])
}

// A file from the page goes into slk's own message box for the thread or
// conversation, as a pasted file does, and both boxes show it.
func TestPageAttach_PutsTheFileInSlksBox(t *testing.T) {
	t.Run("thread", func(t *testing.T) {
		app, _, pageURL := pageApp(t, nil)
		update(app, pageActOnly(t, app, attach("a1", `<b>"total".csv`, "a,b\n1,2\n", false)))
		got := app.threadCompose.Attachments()
		if len(got) != 1 || got[0].Filename != `<b>"total".csv` || string(got[0].Bytes) != "a,b\n1,2\n" || got[0].Size != 8 || got[0].Mime != "text/csv; charset=utf-8" {
			t.Fatalf("slk's thread box holds %+v", got)
		}
		page := pageThread(t, pageURL)
		if !strings.Contains(page, `<i data-name="&lt;b&gt;&#34;total&#34;.csv" data-size="8"></i>`) || !strings.Contains(page, `<i data-id="a1" data-state="done">`) {
			t.Errorf("the box part does not show the file, escaped:\n%s", page)
		}
		if strings.Contains(page, `<b>"total"`) {
			t.Errorf("the file's name reached the page as markup:\n%s", page)
		}
	})
	t.Run("conversation", func(t *testing.T) {
		app, _, pageURL := channelApp(t, nil)
		update(app, pageActOnly(t, app, attach("a1", "receipt.png", "png", true)))
		if names := boxFileNames(&app.compose); len(names) != 1 || names[0] != "receipt.png" {
			t.Fatalf("slk's channel box holds %v", names)
		}
		if page := channelPage(t, pageURL); !strings.Contains(page, `<i data-name="receipt.png" data-size="3"></i>`) {
			t.Errorf("the channel box part does not show the file:\n%s", page)
		}
	})
}

// slk adds no file where its box could not send it, nor an eleventh, and
// says why.
func TestPageAttach_Refuses(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(*App, *gui.Action)
		why    string
	}{
		{"uploading", func(app *App, _ *gui.Action) { app.compose.SetUploading(true) }, "slk is uploading a file"},
		{"editing in the thread", func(app *App, _ *gui.Action) { app.editing.Begin("C1", "2.0", PanelThread, "") }, "slk is editing a message in this thread"},
		{"read-only", func(app *App, _ *gui.Action) { app.readOnlyChannels = map[string]bool{"C1": true} }, "This conversation is read-only."},
		{"another thread", func(_ *App, act *gui.Action) { act.ThreadTS = "9.0" }, "no longer open"},
		{"another workspace", func(_ *App, act *gui.Action) { act.TeamID = "T2" }, "another workspace"},
		{"ten already", func(app *App, _ *gui.Action) {
			for i := range pageMaxFiles {
				app.threadCompose.AddAttachment(core.PendingAttachment{Filename: fmt.Sprintf("f%d.txt", i), Bytes: []byte("x"), Size: 1})
			}
		}, "A message takes 10 files at most, so slk did not add more.txt."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, _, pageURL := pageApp(t, nil)
			act := attach("a1", "more.txt", "x", false)
			c.change(app, &act)
			before := len(app.threadCompose.Attachments())
			update(app, pageActOnly(t, app, act))
			if n := len(app.threadCompose.Attachments()); n != before {
				t.Errorf("slk's box went from %d files to %d", before, n)
			}
			if o := outcomeOf(pageThread(t, pageURL), "a1"); !strings.Contains(o, `data-state="refused"`) || !strings.Contains(o, c.why) {
				t.Errorf("outcome %q, want refused with %q", o, c.why)
			}
		})
	}
}

// The page takes out the file it showed, and only that one.
func TestPageDetach_TakesOutTheFileThePageShowed(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	for _, n := range []string{"a.txt", "b.txt", "c.txt"} {
		app.threadCompose.AddAttachment(core.PendingAttachment{Filename: n, Bytes: []byte("xy"), Size: 2})
	}
	for _, c := range []struct {
		act  gui.Action
		want []string
	}{
		{detach("d1", 1, "c.txt", 2), []string{"a.txt", "b.txt", "c.txt"}}, // b.txt sits there now
		{detach("d2", 1, "b.txt", 3), []string{"a.txt", "b.txt", "c.txt"}}, // another b.txt
		{detach("d3", 7, "b.txt", 2), []string{"a.txt", "b.txt", "c.txt"}},
		{detach("d4", 1, "b.txt", 2), []string{"a.txt", "c.txt"}},
	} {
		update(app, pageActOnly(t, app, c.act))
		if got := boxFileNames(&app.threadCompose); strings.Join(got, ",") != strings.Join(c.want, ",") {
			t.Errorf("%s: slk's box holds %v, want %v", c.act.ID, got, c.want)
		}
	}
	page := pageThread(t, pageURL)
	for _, id := range []string{"d1", "d2", "d3"} {
		if o := outcomeOf(page, id); !strings.Contains(o, "That file is no longer in slk's message box.") {
			t.Errorf("%s: outcome %q", id, o)
		}
	}
	if !strings.Contains(outcomeOf(page, "d4"), `data-state="done"`) {
		t.Errorf("outcomes:\n%s", page)
	}
}

// While the terminal has one of the box's pasted images selected, the
// page cannot take a file out of the box: the selection is a place in
// the row of thumbnails, and a file taken out before it moved it to
// another image or off the row, so the terminal's Enter (view) sent the
// message and its ⌫ removed another image. Once the terminal lets go
// (Esc), the page's detach goes through.
func TestPageDetach_RefusedWhileTheTerminalHasAnImageSelected(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	uploads := recordUploads(t, app)
	app.SetImageProtocol(imgpkg.ProtoHalfBlock)
	app.SetImageContext(imgrender.ImageContext{CellPixels: image.Pt(8, 16)})
	a := namedPaste("a.png", pastePNG(t, 64, 64, color.RGBA{10, 90, 200, 255}))
	b := namedPaste("b.png", pastePNG(t, 64, 64, color.RGBA{90, 90, 200, 255}))
	app.threadCompose.AddAttachment(a)
	app.threadCompose.AddAttachment(b)
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	_ = app.threadCompose.Focus()
	app.threadCompose.SetValue("hello")
	press := func(k tea.KeyMsg) { _, _ = app.Update(k); _ = app.View() }
	_ = app.View()
	press(keyCode(tea.KeyUp)) // b.png, the last thumbnail
	if sel := app.selectedPasteThumb(&app.threadCompose); sel != 1 {
		t.Fatalf("the terminal selected thumbnail %d, want 1", sel)
	}
	for _, act := range []gui.Action{detach("d1", 0, "a.png", a.Size), detach("d2", 1, "b.png", b.Size)} {
		update(app, pageActOnly(t, app, act))
		_ = app.View()
		if o := outcomeOf(pageThread(t, pageURL), act.ID); !strings.Contains(o, "slk has an image selected in this box in the terminal. Press Esc there first.") {
			t.Errorf("%s: outcome %q", act.ID, o)
		}
	}
	if got := strings.Join(boxFileNames(&app.threadCompose), ","); got != "a.png,b.png" || app.selectedPasteThumb(&app.threadCompose) != 1 {
		t.Fatalf("slk's box holds %s, selected %d; want both files and b.png selected", got, app.selectedPasteThumb(&app.threadCompose))
	}
	press(keyCode(tea.KeyEnter))
	if len(*uploads) != 0 || !app.preview.Active() {
		t.Errorf("the terminal's Enter: uploads %v, preview open %v; want b.png's preview and no upload", *uploads, app.preview.Active())
	}
	app.preview.Close()
	press(keyCode(tea.KeyEscape))
	if app.selectedPasteThumb(&app.threadCompose) >= 0 {
		t.Fatalf("Esc left thumbnail %d selected", app.selectedPasteThumb(&app.threadCompose))
	}
	update(app, pageActOnly(t, app, detach("d3", 0, "a.png", a.Size)))
	if got := strings.Join(boxFileNames(&app.threadCompose), ","); got != "b.png" {
		t.Errorf("after Esc the page's detach left %s, want b.png", got)
	}
}

// A send naming the box's files uploads them with the text as their
// caption, through slk's own upload: the page shows how far it got, and
// the send is done, with the box empty, once Slack has them all.
func TestPageSendFiles_UploadsThroughSlk(t *testing.T) {
	t.Run("thread", func(t *testing.T) {
		app, posted, pageURL := pageApp(t, nil)
		uploads := recordUploads(t, app)
		update(app, pageActOnly(t, app, attach("a1", "one.txt", "1", false)))
		update(app, pageActOnly(t, app, attach("a2", "two.txt", "22", false)))
		act := reply("  the receipts  ")
		replyArgs(&act).Files = []gui.BoxFile{{Name: "one.txt", Size: 1}, {Name: "two.txt", Size: 2}}
		update(app, pageAct(t, app, act))

		want := uploadCall{"C1", "1.0", "the receipts", []string{"one.txt:1:text/plain; charset=utf-8:1", "two.txt:2:text/plain; charset=utf-8:22"}}
		if len(*uploads) != 1 || fmt.Sprint((*uploads)[0]) != fmt.Sprint(want) || len(*posted) != 0 {
			t.Fatalf("uploaded %+v, posted %+v; want [%+v] and no post", *uploads, *posted, want)
		}
		page := pageThread(t, pageURL)
		if !strings.Contains(page, `<b data-sent="0" data-of="2"></b>`) || !strings.Contains(outcomeOf(page, "p1"), `data-state="pending"`) {
			t.Errorf("the page does not show the upload under way:\n%s", page)
		}
		app.Update(UploadProgressMsg{Done: 1, Total: 2})
		if page := pageThread(t, pageURL); !strings.Contains(page, `<b data-sent="1" data-of="2"></b>`) {
			t.Errorf("the page does not follow the upload's progress:\n%s", page)
		}
		app.Update(UploadResultMsg{})
		page = pageThread(t, pageURL)
		if strings.Contains(page, "data-name=") || strings.Contains(page, "data-sent=") || !strings.Contains(outcomeOf(page, "p1"), `data-state="done"`) {
			t.Errorf("the page does not show the files sent:\n%s", page)
		}
		if len(app.threadCompose.Attachments()) != 0 || app.threadCompose.Value() != "" {
			t.Errorf("slk's box holds %v %q after the upload", boxFileNames(&app.threadCompose), app.threadCompose.Value())
		}
	})
	t.Run("conversation, files alone", func(t *testing.T) {
		app, posted, pageURL := channelApp(t, nil)
		uploads := recordUploads(t, app)
		update(app, pageActOnly(t, app, attach("a1", "receipt.png", "png", true)))
		act := chanSend("")
		sendArgs(&act).Files = []gui.BoxFile{{Name: "receipt.png", Size: 3}}
		update(app, pageAct(t, app, act))
		want := uploadCall{"C1", "", "", []string{"receipt.png:3:image/png:png"}}
		if len(*uploads) != 1 || fmt.Sprint((*uploads)[0]) != fmt.Sprint(want) || len(*posted) != 0 {
			t.Fatalf("uploaded %+v, posted %+v; want [%+v]", *uploads, *posted, want)
		}
		app.Update(UploadResultMsg{})
		if o := outcomeOf(channelPage(t, pageURL), "s1"); !strings.Contains(o, `data-state="done"`) {
			t.Errorf("outcome %q, want done", o)
		}
	})
}

// An upload Slack refuses leaves the files and the text in slk's box, as
// the terminal leaves them, and the page says why, with no address.
func TestPageSendFiles_FailedUploadKeepsTheFiles(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	recordUploads(t, app)
	update(app, pageActOnly(t, app, attach("a1", "one.txt", "1", false)))
	act := reply("the receipts")
	replyArgs(&act).Files = []gui.BoxFile{{Name: "one.txt", Size: 1}}
	update(app, pageAct(t, app, act))
	app.Update(UploadResultMsg{Err: errors.New("upload one.txt to https://files.slack.com/upload/v1/secret-part: HTTP 500")})

	page := pageThread(t, pageURL)
	want := `data-state="failed">Slack did not take the files (upload one.txt to (an address) HTTP 500). They are still in the box.`
	if !strings.Contains(outcomeOf(page, "p1"), want) || strings.Contains(page, "secret-part") {
		t.Errorf("outcome %q, want %q", outcomeOf(page, "p1"), want)
	}
	if names := boxFileNames(&app.threadCompose); len(names) != 1 || app.threadCompose.Value() != "the receipts" || app.threadCompose.Uploading() {
		t.Errorf("slk's box holds %v %q (uploading %v), want the file and the text kept", names, app.threadCompose.Value(), app.threadCompose.Uploading())
	}
	if !strings.Contains(page, `<i data-name="one.txt" data-size="1"></i>`) || strings.Contains(page, "data-sent=") {
		t.Errorf("the page does not show the file back in the box:\n%s", page)
	}
}

// slk uploads only the files the page showed, never to the channel too,
// and never during an edit; nothing is uploaded and the page says why.
func TestPageSendFiles_Refuses(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(*App, *gui.Action)
		why    string
	}{
		{"a file the page does not show", func(_ *App, act *gui.Action) { replyArgs(act).Files = nil }, "holds a file the page does not show"},
		{"other files", func(_ *App, act *gui.Action) { replyArgs(act).Files = []gui.BoxFile{{Name: "one.txt", Size: 9}} }, "The files in slk's message box for this thread changed as you sent"},
		{"files the terminal took out", func(app *App, _ *gui.Action) { app.threadCompose.RemoveAttachmentAt(0) }, "changed as you sent"},
		{"also to the channel", func(_ *App, act *gui.Action) { replyArgs(act).Broadcast = true }, "slk sends files to the thread only"},
		{"an edit in the channel", func(app *App, _ *gui.Action) { app.editing.Begin("C1", "7.0", PanelMessages, "") }, "slk is editing a message, and sends no files"},
		{"no upload in slk", func(app *App, _ *gui.Action) { app.files = nil }, "slk cannot send files here."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, posted, pageURL := pageApp(t, nil)
			uploads := recordUploads(t, app)
			update(app, pageActOnly(t, app, attach("a1", "one.txt", "1", false)))
			act := reply("the receipts")
			replyArgs(&act).Files = []gui.BoxFile{{Name: "one.txt", Size: 1}}
			c.change(app, &act)
			update(app, pageAct(t, app, act))
			if len(*uploads) != 0 || len(*posted) != 0 || app.threadCompose.Uploading() {
				t.Errorf("uploaded %+v, posted %+v", *uploads, *posted)
			}
			if o := outcomeOf(pageThread(t, pageURL), "p1"); !strings.Contains(o, `data-state="refused"`) || !strings.Contains(o, c.why) {
				t.Errorf("outcome %q, want refused with %q", o, c.why)
			}
		})
	}
}

// While slk uploads, the page can neither change the files, send again,
// nor take slk to another conversation, as the terminal's keys cannot.
func TestPageSendFiles_BusyWhileUploading(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	uploads := recordUploads(t, app)
	app.sidebar.SetItems(listItems)
	app.activeChannelID = "C1"
	update(app, pageActOnly(t, app, attach("a1", "one.txt", "1", false)))
	act := reply("")
	replyArgs(&act).Files = []gui.BoxFile{{Name: "one.txt", Size: 1}}
	update(app, pageAct(t, app, act))
	if !app.threadCompose.Uploading() {
		t.Fatal("the send did not start an upload")
	}
	again := act
	again.ID = "p2"
	open := openConversation("o1", "T1", "C2")
	for _, a := range []gui.Action{attach("a2", "two.txt", "2", false), detach("d1", 0, "one.txt", 1), again, open} {
		update(app, pageActOnly(t, app, a))
	}
	page := pageThread(t, pageURL)
	for _, id := range []string{"a2", "d1", "p2", "o1"} {
		if o := outcomeOf(page, id); !strings.Contains(o, `data-state="refused">slk is uploading a file.`) {
			t.Errorf("%s: outcome %q, want refused while slk uploads", id, o)
		}
	}
	if len(*uploads) != 1 || app.activeChannelID != "C1" || len(app.threadCompose.Attachments()) != 1 {
		t.Errorf("uploads %d, channel %s, files %v", len(*uploads), app.activeChannelID, boxFileNames(&app.threadCompose))
	}
}

// The page's send with files and the Enter key's upload the same batch
// and leave slk's box the same, before and after Slack answers. The one
// difference: the key leaves insert mode, and the page moves no mode.
func TestPageSendFiles_MatchesTheEnterKey(t *testing.T) {
	type state struct {
		uploads       string
		during, after string
	}
	run := func(viaPage bool) state {
		app, _, _ := pageApp(t, nil)
		uploads := recordUploads(t, app)
		app.threadCompose.AddAttachment(core.PendingAttachment{Filename: "one.txt", Bytes: []byte("1"), Size: 1, Mime: "text/plain; charset=utf-8"})
		app.threadCompose.SetValue(" the receipts ")
		if viaPage {
			act := reply(" the receipts ")
			replyArgs(&act).Files = []gui.BoxFile{{Name: "one.txt", Size: 1}}
			update(app, pageActOnly(t, app, act))
		} else {
			app.focusedPanel = PanelThread
			app.SetMode(ModeInsert)
			app.threadCompose.Focus()
			_, cmd := app.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
			drainCmds(cmd)
		}
		box := func() string {
			return fmt.Sprint(boxFileNames(&app.threadCompose), app.threadCompose.Value(), app.threadCompose.Uploading(), app.compose.Uploading())
		}
		s := state{uploads: fmt.Sprint(*uploads), during: box()}
		app.Update(UploadResultMsg{})
		s.after = box()
		return s
	}
	key, page := run(false), run(true)
	if key.uploads == "[]" {
		t.Fatalf("the Enter key uploaded nothing: %+v", key)
	}
	if page != key {
		t.Errorf("the page's send differs from the Enter key's:\npage  %+v\nEnter %+v", page, key)
	}
}

// Files from the page leave the terminal's mode, focus and text as they
// were, whatever the terminal was doing.
func TestPageFiles_LeaveTheTerminalAsItIs(t *testing.T) {
	app, _, _ := pageApp(t, nil)
	recordUploads(t, app)
	app.focusedPanel = PanelMessages
	app.SetMode(ModeInsert)
	app.compose.Focus()
	app.compose.SetValue("half a thought")
	update(app, pageActOnly(t, app, attach("a1", "one.txt", "1", false)))
	update(app, pageActOnly(t, app, attach("a2", "two.txt", "2", false)))
	update(app, pageActOnly(t, app, detach("d1", 1, "two.txt", 1)))
	act := reply("")
	replyArgs(&act).Files = []gui.BoxFile{{Name: "one.txt", Size: 1}}
	update(app, pageActOnly(t, app, act))
	app.Update(UploadResultMsg{})
	if app.mode != ModeInsert || app.focusedPanel != PanelMessages || app.compose.Value() != "half a thought" || len(app.compose.Attachments()) != 0 {
		t.Errorf("mode %v, focus %v, channel box %q %v", app.mode, app.focusedPanel, app.compose.Value(), boxFileNames(&app.compose))
	}
}

// heldThread is pageApp with a load policy in mode and a parent message
// whose images the policy may hold back.
func heldThread(t *testing.T, mode imgpkg.LoadMode) (*App, *imgpkg.LoadPolicy, string) {
	t.Helper()
	p := imgpkg.NewLoadPolicy(mode, nil)
	app, _, pageURL := pageApp(t, nil)
	app.SetImageContext(imgrender.ImageContext{Policy: p})
	parent := heldImagesMessage()
	parent.Attachments[0].DownloadURL = "https://files.slack.com/files-pri/T1-F1/cat.png"
	app.threadPanel.SetThread(parent, []messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserName: "Owen", Text: "looking"}}, "C1", "1.0")
	app.Update(threadPageNoopMsg{})
	return app, p, pageURL
}

// loadImages is the page's answer naming the images and hosts its
// question showed.
func loadImages(id string, trust bool, urls, hosts []string) gui.Action {
	return gui.Action{Type: gui.ActionLoadImages, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "1.0"}, Args: &gui.LoadImages{Trust: trust, Images: imageKeys(urls...), Hosts: hosts}}
}

func imageKeys(urls ...string) []string {
	var keys []string
	for _, u := range urls {
		keys = append(keys, gui.ImageKey(u))
	}
	return keys
}

// What the page's question names on heldThread's message in each mode:
// with confirm both images are held, with trusted only the pixel.
var (
	heldConfirmURLs  = []string{heldPixel, heldThumb}
	heldConfirmHosts = []string{"tracker.example", "files.slack.com"}
	heldTrustedURLs  = []string{heldPixel}
	heldTrustedHosts = []string{"tracker.example"}
)

// Load on the page answers slk's `I` prompt for the message: the images
// slk holds back there load, the page draws them, and slk's prompt never
// opens. With Trust their hosts are trusted for the session, as the
// prompt's "a" trusts them.
func TestPageLoadImages_AnswersSlksPrompt(t *testing.T) {
	t.Run("load", func(t *testing.T) {
		app, p, pageURL := heldThread(t, imgpkg.LoadConfirm)
		if page := pageThread(t, pageURL); strings.Count(page, `data-held="ask"`) != 2 || !strings.Contains(page, `data-host="tracker.example" data-external="1"`) {
			t.Fatalf("the page does not show both images held:\n%s", page)
		}
		update(app, pageActOnly(t, app, loadImages("l1", false, heldConfirmURLs, heldConfirmHosts)))
		if p.Decide(heldPixel) != imgpkg.Load || p.Decide(heldThumb) != imgpkg.Load || p.Decide("https://tracker.example/other.png") != imgpkg.Ask {
			t.Error("Load did not allow just the message's images")
		}
		page := pageThread(t, pageURL)
		if strings.Contains(page, "data-held=") || !strings.Contains(outcomeOf(page, "l1"), `data-state="done"`) {
			t.Errorf("the page still holds the images back:\n%s", page)
		}
		if app.mode != ModeNormal {
			t.Errorf("mode %v, want slk's prompt never opened", app.mode)
		}
	})
	t.Run("trust", func(t *testing.T) {
		app, p, _ := heldThread(t, imgpkg.LoadTrusted)
		update(app, pageActOnly(t, app, loadImages("l1", true, heldTrustedURLs, heldTrustedHosts)))
		if p.Decide("https://tracker.example/other.png") != imgpkg.Load {
			t.Error("Trust did not trust tracker.example for the session")
		}
	})
	// The page draws one size of an attached image; Load allows every
	// size slk holds back, as the prompt does.
	t.Run("every size of a named image", func(t *testing.T) {
		app, p, _ := heldThread(t, imgpkg.LoadConfirm)
		big := "https://files.slack.com/files-tmb/T1-F1-x/cat_720.png"
		parent := heldImagesMessage()
		parent.Attachments[0].Thumbs = append(parent.Attachments[0].Thumbs, messages.ThumbSpec{URL: big, W: 720, H: 480})
		app.threadPanel.SetThread(parent, nil, "C1", "1.0")
		update(app, pageActOnly(t, app, loadImages("l1", false, heldConfirmURLs, heldConfirmHosts)))
		if p.Decide(big) != imgpkg.Load {
			t.Error("Load did not allow the image's other size")
		}
	})
}

func TestPageLoadImages_Refuses(t *testing.T) {
	for _, c := range []struct {
		name   string
		mode   imgpkg.LoadMode
		change func(*App, *imgpkg.LoadPolicy, *gui.Action)
		why    string
	}{
		{"images off", imgpkg.LoadOff, func(*App, *imgpkg.LoadPolicy, *gui.Action) {}, `Images are off in slk (image_loading = "off").`},
		{"nothing held", imgpkg.LoadTrusted, func(_ *App, p *imgpkg.LoadPolicy, _ *gui.Action) { p.AllowHosts("tracker.example") }, "No images are waiting to load on this message."},
		{"another message", imgpkg.LoadTrusted, func(_ *App, _ *imgpkg.LoadPolicy, act *gui.Action) { act.MessageTS = "8.0" }, "no longer"},
		{"another workspace", imgpkg.LoadTrusted, func(_ *App, _ *imgpkg.LoadPolicy, act *gui.Action) { act.TeamID = "T2" }, "another workspace"},
		// The message changed while the question was open: its held
		// image now comes from a host the question never named.
		{"a host the question did not name", imgpkg.LoadTrusted, func(app *App, _ *imgpkg.LoadPolicy, _ *gui.Action) {
			parent := heldImagesMessage()
			parent.LegacyAttachments[0].ImageURL = "https://beacon.example/p.png"
			app.threadPanel.SetThread(parent, nil, "C1", "1.0")
		}, "changed since the page asked"},
		{"a host slk no longer holds", imgpkg.LoadTrusted, func(_ *App, _ *imgpkg.LoadPolicy, act *gui.Action) {
			act.Args.(*gui.LoadImages).Hosts = []string{"tracker.example", "beacon.example"}
		}, "changed since the page asked"},
		{"an image slk does not hold", imgpkg.LoadTrusted, func(_ *App, _ *imgpkg.LoadPolicy, act *gui.Action) {
			act.Args.(*gui.LoadImages).Images = imageKeys(heldPixel, "https://tracker.example/other.png")
		}, "changed since the page asked"},
		{"no image named", imgpkg.LoadTrusted, func(_ *App, _ *imgpkg.LoadPolicy, act *gui.Action) {
			act.Args.(*gui.LoadImages).Images = nil
		}, "changed since the page asked"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, p, pageURL := heldThread(t, c.mode)
			act := loadImages("l1", true, heldTrustedURLs, heldTrustedHosts)
			c.change(app, p, &act)
			update(app, pageActOnly(t, app, act))
			if c.mode == imgpkg.LoadTrusted && c.name != "nothing held" && (p.Decide(heldPixel) != imgpkg.Ask || p.Decide("https://beacon.example/p.png") != imgpkg.Ask) {
				t.Error("an image loaded")
			}
			if o := outcomeOf(pageThread(t, pageURL), "l1"); !strings.Contains(o, `data-state="refused"`) || !strings.Contains(o, c.why) {
				t.Errorf("outcome %q, want refused with %q", o, c.why)
			}
		})
	}
}

// A message's file downloads through slk: the page links the file by an
// id under its token, never by Slack's address.
func TestThreadPage_FileDownloadsThroughSlk(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	parent := messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the totals", Attachments: []messages.Attachment{{
		Kind: "file", FileID: "F9", Name: "totals.csv", Size: 2048,
		URL: "https://acme.slack.com/files/U1/F9/totals.csv", DownloadURL: "https://files.slack.com/files-pri/T1-F9/download/totals.csv",
	}}}
	app.threadPanel.SetThread(parent, nil, "C1", "1.0")
	app.Update(threadPageNoopMsg{})
	page := pageThread(t, pageURL)
	if !strings.Contains(page, `<a class="dl" href="file/`) || !strings.Contains(page, `download="totals.csv"`) || strings.Contains(page, "files-pri") {
		t.Errorf("the file does not download through slk:\n%s", page)
	}
}
