package claudesession

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// testdata/real-partial.jsonl is the host's events for two turns of a
// real Claude Code 2.1.357 session started with
// --include-partial-messages, each line in its order and with its
// fields, and every text, id and number in them replaced by invented
// ones: a turn that thinks and then answers, and a turn the reader
// interrupts in the middle of its text. The pieces (stream_event lines)
// have no n: the host does not keep them.

func streamLine(t *testing.T, event map[string]any) Event {
	t.Helper()
	return lineEvent(t, map[string]any{"type": "stream_event", "event": event, "parent_tool_use_id": nil})
}

func messageStart(t *testing.T) Event {
	t.Helper()
	return streamLine(t, map[string]any{"type": "message_start", "message": map[string]any{"content": []any{}}})
}

func textStart(t *testing.T) Event {
	t.Helper()
	return streamLine(t, map[string]any{"type": "content_block_start", "index": 0, "content_block": map[string]any{"type": "text", "text": ""}})
}

func textPiece(t *testing.T, text string) Event {
	t.Helper()
	return streamLine(t, map[string]any{"type": "content_block_delta", "index": 0, "delta": map[string]any{"type": "text_delta", "text": text}})
}

func wholeText(t *testing.T, text string) Event {
	t.Helper()
	return lineEvent(t, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": text}}}})
}

// streamed reads what e is of a stream: a text block's start, a piece of
// text, or a whole text line of the session's own.
func streamed(t *testing.T, e Event) (start bool, piece, whole string) {
	t.Helper()
	var l struct {
		Type  string `json:"type"`
		Event struct {
			Type         string `json:"type"`
			ContentBlock struct {
				Type string `json:"type"`
			} `json:"content_block"`
			Delta struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"delta"`
		} `json:"event"`
		Message struct {
			Content []block `json:"content"`
		} `json:"message"`
	}
	if e.Line == nil {
		return false, "", ""
	}
	if err := json.Unmarshal(e.Line, &l); err != nil {
		t.Fatal(err)
	}
	switch {
	case l.Type == "stream_event" && l.Event.Type == "content_block_start":
		return l.Event.ContentBlock.Type == "text", "", ""
	case l.Type == "stream_event" && l.Event.Type == "content_block_delta" && l.Event.Delta.Type == "text_delta":
		return false, l.Event.Delta.Text, ""
	case l.Type == "assistant" && len(l.Message.Content) == 1 && l.Message.Content[0].Type == "text":
		return false, "", l.Message.Content[0].Text
	}
	return false, "", ""
}

// comingAt is the index of each item that is still coming.
func comingAt(tr *Transcript) []int {
	var at []int
	for i, it := range tr.Items {
		if it.Coming {
			at = append(at, i)
		}
	}
	return at
}

// The reply grows in one item, in one place, from its first piece to
// its whole line: each piece adds its text, the whole line takes the
// item's place with nothing added, and nothing else of the stream (a
// thought, a block's stop, the message's end) adds an item. In the end
// the transcript reads as it does from the whole lines alone.
func TestComing_ATextGrowsFromItsPiecesAndItsWholeLineTakesItsPlace(t *testing.T) {
	events := fixture(t, "real-partial")
	tr := NewTranscript(fixtureKey, "/work/project", "first", t0)
	said, at, pieces, texts := "", -1, 0, 0
	for i, e := range events {
		gen, had := tr.Gen, len(tr.Items)
		tr.Apply(e, t0.Add(time.Duration(i+1)*time.Second))
		start, piece, whole := streamed(t, e)
		coming := comingAt(tr)
		switch {
		case start:
			said = ""
			if len(tr.Items) != had || len(coming) != 0 {
				t.Fatalf("event %d: a text block's start with no text changed the items", i)
			}
		case piece != "":
			said += piece
			pieces++
			if len(coming) != 1 {
				t.Fatalf("event %d: %d items are coming, want 1", i, len(coming))
			}
			if at < 0 {
				at = coming[0]
				if at != len(tr.Items)-1 || len(tr.Items) != had+1 {
					t.Fatalf("event %d: the coming text began at %d of %d items (%d before)", i, at, len(tr.Items), had)
				}
			} else if coming[0] != at || len(tr.Items) != had {
				t.Fatalf("event %d: the coming text is at %d of %d items, was at %d of %d", i, coming[0], len(tr.Items), at, had)
			}
			if it := tr.Items[at]; it.Kind != ItemText || it.Text != said {
				t.Fatalf("event %d: the coming text is %v %q, want %q", i, it.Kind, it.Text, said)
			}
			if tr.Gen == gen {
				t.Fatalf("event %d: a piece did not move the transcript's Gen", i)
			}
			if tr.State != pinned.StateWorking {
				t.Fatalf("event %d: state %s while a text comes", i, tr.State)
			}
		case whole != "":
			texts++
			if len(coming) != 0 || len(tr.Items) != had || at < 0 {
				t.Fatalf("event %d: after the whole line %d items are coming and there are %d items (%d before)", i, len(coming), len(tr.Items), had)
			}
			if it := tr.Items[at]; it.Kind != ItemText || it.Text != whole || whole != said {
				t.Fatalf("event %d: the whole line left %q in the coming text's place, want %q (pieces %q)", i, it.Text, whole, said)
			}
			at = -1
		case e.N == 0:
			// A piece of the stream that is no text: nothing moves.
			if len(tr.Items) != had || tr.Gen != gen {
				t.Fatalf("event %d: a stream line that is no text changed the transcript", i)
			}
		}
	}
	if pieces < 80 || texts != 2 {
		t.Fatalf("the fixture has %d pieces of %d texts", pieces, texts)
	}
	old := NewTranscript(fixtureKey, "/work/project", "first", t0)
	for i, e := range events {
		if e.N != 0 {
			old.Apply(e, t0.Add(time.Duration(i+1)*time.Second))
		}
	}
	sameItems(t, items(tr), items(old))
	if tr.State != old.State || tr.Prompts != old.Prompts {
		t.Errorf("state %s and %d prompts, from the whole lines alone %s and %d", tr.State, tr.Prompts, old.State, old.Prompts)
	}
}

// A real interrupt in the middle of a text still brings the text's whole
// line, with what was written: it takes the coming text's place, and
// the turn ends interrupted.
func TestComing_AnInterruptedTextEndsAsItsWholeLine(t *testing.T) {
	tr, _ := replay(t, "real-partial", nil)
	its := items(tr)
	if len(its) != 6 {
		t.Fatalf("items %+v", its)
	}
	text, end := its[4], its[5]
	if text.Kind != ItemText || !strings.HasPrefix(text.Text, "Shelf 1 of the kiosk is counted.\n") || strings.Contains(text.Text, "Shelf 40") {
		t.Errorf("the interrupted text is %+v", text)
	}
	if end != (shown{Kind: ItemTurnEnd, Text: "Interrupted after 6 s"}) {
		t.Errorf("the turn's end is %+v", end)
	}
	if at := comingAt(tr); len(at) != 0 {
		t.Errorf("items %v still come after the session ended", at)
	}
}

// A text whose whole line never comes is kept as what was written of
// it: when its turn ends, when claude exits, when slk loses the session
// or the host. It no longer reads as coming, and a later whole line is
// a text of its own.
func TestComing_ATextWithNoWholeLineIsKeptAsWritten(t *testing.T) {
	code := 1
	for name, end := range map[string]func(tr *Transcript){
		"the turn's end": func(tr *Transcript) {
			tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "error_during_execution", "is_error": true, "duration_ms": 3000}), t0)
		},
		"claude's exit": func(tr *Transcript) {
			tr.Apply(Event{Key: fixtureKey, Exit: &Exit{Code: &code, Reason: "exited with code 1"}}, t0)
		},
		"the host's end":   func(tr *Transcript) { tr.Apply(Event{Key: fixtureKey, Exit: &Exit{ByHost: true}}, t0) },
		"slk losing it":    func(tr *Transcript) { tr.LoseNow(t0) },
		"slk giving it up": func(tr *Transcript) { tr.Ended("the claude host is gone", t0) },
	} {
		tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
		for _, e := range []Event{messageStart(t), textStart(t), textPiece(t, "Half a sen"), textPiece(t, "tence")} {
			tr.Apply(e, t0)
		}
		if at := comingAt(tr); len(at) != 1 || at[0] != 1 {
			t.Fatalf("%s: coming at %v before the end", name, at)
		}
		gen := tr.Gen
		end(tr)
		if it := tr.Items[1]; it.Kind != ItemText || it.Text != "Half a sentence" || it.Coming {
			t.Errorf("%s: the text is %+v", name, it)
		}
		if tr.Gen == gen {
			t.Errorf("%s: the transcript's Gen did not move", name)
		}
		if tr.State == pinned.StateStopped {
			continue
		}
		had := len(tr.Items)
		tr.Apply(wholeText(t, "A later text."), t0)
		if len(tr.Items) != had+1 || tr.Items[1].Text != "Half a sentence" || tr.Items[had].Text != "A later text." {
			t.Errorf("%s: a later whole line changed the kept text: %+v", name, items(tr))
		}
	}
}

// A second text block that starts while the first still comes (its
// whole line did not come) leaves the first as written and grows a text
// of its own.
func TestComing_ASecondTextStartsItsOwnItem(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	for _, e := range []Event{messageStart(t), textStart(t), textPiece(t, "The first."), textStart(t), textPiece(t, "The sec"), textPiece(t, "ond.")} {
		tr.Apply(e, t0)
	}
	sameItems(t, items(tr), []shown{{Kind: ItemPrompt, Text: "go"}, {Kind: ItemText, Text: "The first."}, {Kind: ItemText, Text: "The second."}})
	if at := comingAt(tr); len(at) != 1 || at[0] != 2 {
		t.Errorf("coming at %v, want the second text alone", at)
	}
}

// An agent's pieces are not the session's: a stream line that names an
// Agent call changes nothing.
func TestComing_AnAgentsPiecesAreNotTheSessions(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	gen := tr.Gen
	for _, event := range []map[string]any{
		{"type": "message_start"},
		{"type": "content_block_start", "index": 0, "content_block": map[string]any{"type": "text", "text": ""}},
		{"type": "content_block_delta", "index": 0, "delta": map[string]any{"type": "text_delta", "text": "The agent's own words."}},
	} {
		tr.Apply(lineEvent(t, map[string]any{"type": "stream_event", "event": event, "parent_tool_use_id": "toolu_agent"}), t0)
	}
	sameItems(t, items(tr), []shown{{Kind: ItemPrompt, Text: "go"}})
	if tr.Gen != gen {
		t.Errorf("an agent's pieces moved the transcript's Gen")
	}
	// Nor does an agent's whole text take the place of the session's
	// coming text: it is added, as it was.
	for _, e := range []Event{messageStart(t), textStart(t), textPiece(t, "The session's.")} {
		tr.Apply(e, t0)
	}
	tr.Apply(lineEvent(t, map[string]any{"type": "assistant", "parent_tool_use_id": "toolu_agent", "message": map[string]any{"content": "The agent's."}}), t0)
	sameItems(t, items(tr), []shown{{Kind: ItemPrompt, Text: "go"}, {Kind: ItemText, Text: "The session's."}, {Kind: ItemText, Text: "The agent's."}})
	if at := comingAt(tr); len(at) != 1 || at[0] != 1 {
		t.Errorf("coming at %v, want the session's text", at)
	}
}

// Nothing that is still coming reaches what slk keeps of the session:
// the items as kept have every whole text and no piece of the coming
// one, which the host gives again whole after a restart.
func TestComing_NothingComingReachesTheKeptItems(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	for _, e := range []Event{wholeText(t, "A whole text."), messageStart(t), textStart(t), textPiece(t, "Half a sen"), textPiece(t, "tence")} {
		tr.Apply(e, t0)
	}
	kept := func() ([]Item, string) {
		t.Helper()
		b, err := EncodeItems(tr.Items, WorkState{}, tr.Prompts)
		if err != nil {
			t.Fatal(err)
		}
		its, _, _, err := DecodeItems(b)
		if err != nil {
			t.Fatal(err)
		}
		return its, string(b)
	}
	its, raw := kept()
	if strings.Contains(raw, "Half a sen") || strings.Contains(raw, "Coming") {
		t.Errorf("the kept items hold the coming text: %s", raw)
	}
	if len(its) != 2 || its[1].Text != "A whole text." {
		t.Errorf("kept %+v, want the prompt and the whole text", its)
	}
	if len(tr.Items) != 3 || !tr.Items[2].Coming {
		t.Errorf("keeping the items changed the transcript: %+v", items(tr))
	}
	tr.Apply(wholeText(t, "Half a sentence, whole."), t0)
	its, raw = kept()
	if len(its) != 3 || its[2].Text != "Half a sentence, whole." || its[2].Coming || strings.Contains(raw, "Coming") {
		t.Errorf("kept %+v after the whole line", its)
	}
}

// A message he sends while a text comes stands after it, and the text
// goes on growing in its place and ends there.
func TestComing_APromptSentWhileATextComesLeavesItInItsPlace(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	for _, e := range []Event{messageStart(t), textStart(t), textPiece(t, "Half a sen")} {
		tr.Apply(e, t0)
	}
	tr.Prompted("and then?", t0)
	tr.Apply(textPiece(t, "tence"), t0)
	want := []shown{{Kind: ItemPrompt, Text: "go"}, {Kind: ItemText, Text: "Half a sentence"}, {Kind: ItemPrompt, Text: "and then?"}}
	sameItems(t, items(tr), want)
	if at := comingAt(tr); len(at) != 1 || at[0] != 1 {
		t.Errorf("coming at %v, want 1", at)
	}
	tr.Apply(wholeText(t, "Half a sentence, whole."), t0)
	want[1].Text = "Half a sentence, whole."
	sameItems(t, items(tr), want)
	if at := comingAt(tr); len(at) != 0 {
		t.Errorf("coming at %v after the whole line", at)
	}
}

// The host does not keep pieces, so a slk whose connection to it was
// lost for a while may have missed some of the open text's: the text
// stops growing where it was (a piece after a gap would join words that
// were apart), its whole line takes its place when it comes, and the
// next text block grows again.
func TestComing_PiecesMissedOverALostConnectionStopTheGrowing(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	for _, e := range []Event{messageStart(t), textStart(t), textPiece(t, "Half a sen")} {
		tr.Apply(e, t0)
	}
	tr.Rejoined(HostSession{Key: fixtureKey, Run: tr.Run}, t0)
	gen := tr.Gen
	tr.Apply(textPiece(t, " and the end."), t0)
	if it := tr.Items[1]; it.Text != "Half a sen" || !it.Coming || tr.Gen != gen {
		t.Errorf("a piece after the gap changed the text: %+v", it)
	}
	tr.Apply(wholeText(t, "Half a sentence, a middle, and the end."), t0)
	sameItems(t, items(tr), []shown{{Kind: ItemPrompt, Text: "go"}, {Kind: ItemText, Text: "Half a sentence, a middle, and the end."}})
	for _, e := range []Event{textStart(t), textPiece(t, "Next.")} {
		tr.Apply(e, t0)
	}
	if n := len(tr.Items); n != 3 || tr.Items[2].Text != "Next." || !tr.Items[2].Coming {
		t.Errorf("the next block did not grow: %+v", items(tr))
	}
}

// A turn claude starts by itself (work in the background ended) works
// from its message's start, and its first item is the text that comes.
func TestComing_ATurnClaudeStartsItselfWorksFromItsMessagesStart(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	tr.Apply(wholeText(t, "Started it in the background."), t0)
	tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "success", "duration_ms": 2000}), t0)
	if tr.State != pinned.StateFollowing {
		t.Fatalf("state %s after the turn", tr.State)
	}
	began := t0.Add(time.Minute)
	tr.Apply(messageStart(t), began)
	if tr.State != pinned.StateWorking {
		t.Errorf("state %s at the start of a message claude writes by itself", tr.State)
	}
	tr.Apply(textStart(t), began.Add(time.Second))
	tr.Apply(textPiece(t, "It ended."), began.Add(2*time.Second))
	at, since, ok := tr.Turn()
	if !ok || at != len(tr.Items)-1 || !tr.Items[at].Coming || !since.Equal(began) {
		t.Errorf("the turn is at %d since %v (ok %v), want the coming text at %d since %v", at, since, ok, len(tr.Items)-1, began)
	}
}

// A coming text is cut where every text is, and pieces past what an
// item can show change nothing.
func TestComing_ALongTextIsCutAsEveryText(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	tr.Apply(messageStart(t), t0)
	tr.Apply(textStart(t), t0)
	piece := strings.Repeat("word ", 1000)
	for range 5 {
		tr.Apply(textPiece(t, piece), t0)
	}
	if it := tr.Items[1]; len([]rune(it.Text)) != maxText || !strings.HasSuffix(it.Text, "…") || !it.Coming {
		t.Fatalf("the coming text has %d runes", len([]rune(it.Text)))
	}
	for range 20 {
		tr.Apply(textPiece(t, piece), t0)
	}
	gen := tr.Gen
	tr.Apply(textPiece(t, piece), t0)
	if tr.Gen != gen {
		t.Errorf("a piece past what the item shows moved the transcript's Gen")
	}
}

// When the host no longer had some of the lines since, the open text's
// whole line may be one of them: the text ends as what was written of
// it, above the line that says lines are not shown, and the next text's
// whole line is an item of its own under that line, not in the old
// text's place.
func TestComing_LinesLostOverTheGapEndTheTextAsWritten(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	for _, e := range []Event{messageStart(t), textStart(t), textPiece(t, "Half a sen")} {
		tr.Apply(e, t0)
	}
	tr.Rejoined(HostSession{Key: fixtureKey, Run: tr.Run, Lost: 3}, t0)
	if at := comingAt(tr); len(at) != 0 {
		t.Errorf("after lines were lost a text is still coming, at %v of %+v", at, items(tr))
	}
	tr.Apply(textPiece(t, " and the end."), t0)
	tr.Apply(wholeText(t, "A later text."), t0)
	sameItems(t, items(tr), []shown{
		{Kind: ItemPrompt, Text: "go"}, {Kind: ItemText, Text: "Half a sen"},
		{Kind: ItemInfo, Text: "3 lines while slk was away are not shown."}, {Kind: ItemText, Text: "A later text."},
	})
}

// A session between turns with a text open, which the host then names
// with another run: the open text is the old run's, and ends as what was
// written of it. The new run's pieces do not grow it, and its first
// whole text is an item of its own.
func TestComing_AnotherRunEndsTheOpenTextAsWritten(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/work/project", "go", t0)
	tr.Run = "run-one"
	tr.Apply(lineEvent(t, map[string]any{"type": "result", "subtype": "success", "duration_ms": 2000}), t0)
	for _, e := range []Event{textStart(t), textPiece(t, "Old te")} {
		tr.Apply(e, t0)
	}
	if tr.State != pinned.StateFollowing || len(comingAt(tr)) != 1 {
		t.Fatalf("the session is %v with a text coming at %v, want between turns with one", tr.State, comingAt(tr))
	}
	old := len(tr.Items) - 1
	tr.Adopted(HostSession{Key: fixtureKey, Run: "run-two"}, t0)
	if at := comingAt(tr); len(at) != 0 {
		t.Errorf("after another run was named a text is still coming, at %v of %+v", at, items(tr))
	}
	tr.Apply(textPiece(t, "xt of the new run"), t0)
	tr.Apply(wholeText(t, "New."), t0)
	if it := tr.Items[old]; it.Text != "Old te" || it.Coming {
		t.Errorf("the old run's text is %+v, want Old te as it was written", it)
	}
	if last := tr.Items[len(tr.Items)-1]; len(tr.Items) != old+2 || last.Kind != ItemText || last.Text != "New." {
		t.Errorf("the new run's text is not an item of its own after the old one: %+v", items(tr))
	}
}
