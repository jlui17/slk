package messages

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// editSourceCases are stored rich_text blocks, as JSON element lists,
// that the edit box must give back unchanged when saved as seeded.
var editSourceCases = []struct{ name, elements string }{
	{"bold part of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"bold":true}},{"type":"text","text":"believable"}]}]`},
	{"italic part of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"italic":true}},{"type":"text","text":"believable"}]}]`},
	{"strike part of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"strike":true}},{"type":"text","text":"believable"}]}]`},
	{"code part of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"code":true}},{"type":"text","text":"believable"}]}]`},
	{"bold italic part of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"bold":true,"italic":true}},{"type":"text","text":"believable"}]}]`},
	{"bold part of a word, text after it", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"bold":true}},{"type":"text","text":"believable, really"}]}]`},
	{"code part of a word, text after it", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"code":true}},{"type":"text","text":"believable, really"}]}]`},
	{"bold middle of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}]}]`},
	{"italic middle of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"italic":true}},{"type":"text","text":"able"}]}]`},
	{"strike middle of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"strike":true}},{"type":"text","text":"able"}]}]`},
	{"code middle of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"code":true}},{"type":"text","text":"able"}]}]`},
	{"bold end of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"believ"},{"type":"text","text":"able","style":{"bold":true}}]}]`},
	{"italic end of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"believ"},{"type":"text","text":"able","style":{"italic":true}}]}]`},
	{"strike end of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"believ"},{"type":"text","text":"able","style":{"strike":true}}]}]`},
	{"code end of a word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"believ"},{"type":"text","text":"able","style":{"code":true}}]}]`},
	{"bold inside italic mid-word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"be","style":{"italic":true}},
		{"type":"text","text":"liev","style":{"bold":true,"italic":true}},{"type":"text","text":"able"}]}]`},
	{"two styles meeting mid-word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un","style":{"bold":true}},{"type":"text","text":"believ","style":{"italic":true}},
		{"type":"text","text":"able"}]}]`},
	{"mid-word style in a list item", `[{"type":"rich_text_list","style":"bullet","indent":0,"elements":[
		{"type":"rich_text_section","elements":[
			{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}]}]}]`},
	{"mid-word style in a quote", `[{"type":"rich_text_quote","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"italic":true}},{"type":"text","text":"able"}]}]`},
	{"style after an emoji character", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"🎉"},{"type":"text","text":"yay","style":{"bold":true}},{"type":"text","text":"é"}]}]`},
	{"style beside an emoji", `[{"type":"rich_text_section","elements":[
		{"type":"emoji","name":"tada"},{"type":"text","text":"yay","style":{"bold":true}},{"type":"emoji","name":"tada"}]}]`},
	{"style beside a mention", `[{"type":"rich_text_section","elements":[
		{"type":"user","user_id":"U123"},{"type":"text","text":"ok","style":{"bold":true}},{"type":"text","text":"ay"}]}]`},
	{"style beside a link", `[{"type":"rich_text_section","elements":[
		{"type":"link","url":"https://example.com/docs","text":"the docs"},{"type":"text","text":"now","style":{"italic":true}},
		{"type":"text","text":"here"}]}]`},
	{"bold link mid-word", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"pre"},{"type":"link","url":"https://example.com/docs","text":"docs","style":{"bold":true}},
		{"type":"text","text":"post"}]}]`},
	{"bold word before punctuation", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"it is "},{"type":"text","text":"done","style":{"bold":true}},{"type":"text","text":"!"}]}]`},
	{"nested list", `[
		{"type":"rich_text_list","style":"bullet","indent":0,"elements":[
			{"type":"rich_text_section","elements":[{"type":"text","text":"one"}]}]},
		{"type":"rich_text_list","style":"bullet","indent":1,"elements":[
			{"type":"rich_text_section","elements":[{"type":"text","text":"two"}]}]}]`},
	{"quote with a list", `[{"type":"rich_text_quote","elements":[
		{"type":"text","text":"said:\n"}]},
		{"type":"rich_text_list","style":"bullet","indent":0,"border":1,"elements":[
			{"type":"rich_text_section","elements":[{"type":"text","text":"a point"}]}]}]`},
	{"link with a label", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"see "},{"type":"link","url":"https://example.com/docs","text":"the docs"}]}]`},
	{"user mention", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"hi "},{"type":"user","user_id":"U123"}]}]`},
	{"channel mention", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"in "},{"type":"channel","channel_id":"C123"}]}]`},
	{"emoji", `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"ok "},{"type":"emoji","name":"thumbsup"}]}]`},
}

func storedBlock(t *testing.T, elements string) slack.RichTextBlock {
	t.Helper()
	var stored slack.RichTextBlock
	if err := json.Unmarshal([]byte(`{"type":"rich_text","elements":`+elements+`}`), &stored); err != nil {
		t.Fatal(err)
	}
	return stored
}

func editBoxSeed(stored slack.RichTextBlock) string {
	return EditBoxSource(MessageItem{Blocks: []blocks.Block{blockkit.RichTextBlock{Elements: stored.Elements}}})
}

// checkNoStyleEdge fails when the block or the text field slk would
// send with it (Client.EditMessage builds it with RichTextToMrkdwn)
// holds a style edge or a zero-width space; the stored blocks under
// test have neither.
func checkNoStyleEdge(t *testing.T, seed string, sent *slack.RichTextBlock) {
	t.Helper()
	js, _ := json.Marshal(sent)
	text := blockkit.RichTextToMrkdwn(blockkit.RichTextBlock{Elements: sent.Elements})
	for _, invisible := range []string{mrkdwn.StyleEdge, "\u200b"} {
		if strings.Contains(string(js), invisible) {
			t.Errorf("seed %q: block sent to Slack holds %+q: %s", seed, invisible, js)
		}
		if strings.Contains(text, invisible) {
			t.Errorf("seed %q: text sent to Slack holds %+q: %q", seed, invisible, text)
		}
	}
}

// TestEditSource_SavingUnchangedKeepsTheBlock seeds the edit box from a
// stored rich_text block, sends the seed back through mrkdwn.Convert (as
// Client.EditMessage does) and checks the block that goes out is the
// block that came in, with no style edge in it or in its text.
func TestEditSource_SavingUnchangedKeepsTheBlock(t *testing.T) {
	for _, tc := range editSourceCases {
		t.Run(tc.name, func(t *testing.T) {
			stored := storedBlock(t, tc.elements)
			seed := editBoxSeed(stored)
			sent := mrkdwn.Convert(seed)
			if sent == nil {
				t.Fatalf("seed %q converts to no block", seed)
			}
			want, _ := json.Marshal(stored.Elements)
			got, _ := json.Marshal(sent.Elements)
			if string(got) != string(want) {
				t.Errorf("seed %q\n got  %s\n want %s", seed, got, want)
			}
			checkNoStyleEdge(t, seed, sent)
		})
	}
}

// An edit that changes another word of the message keeps a style that
// starts or ends inside a word.
func TestEditBoxSource_ChangingAnotherWordKeepsTheStyle(t *testing.T) {
	stored := storedBlock(t, `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"quite un"},{"type":"text","text":"believ","style":{"bold":true}},
		{"type":"text","text":"able and wo"},{"type":"text","text":"nder","style":{"italic":true}},{"type":"text","text":"ful"}]}]`)
	seed := editBoxSeed(stored)
	edited := strings.Replace(seed, "quite", "truly", 1)
	if edited == seed {
		t.Fatalf("seed %q does not hold the word to change", seed)
	}
	sent := mrkdwn.Convert(edited)
	want := `[{"type":"rich_text_section","elements":[` +
		`{"type":"text","text":"truly un"},{"type":"text","text":"believ","style":{"bold":true}},` +
		`{"type":"text","text":"able and wo"},{"type":"text","text":"nder","style":{"italic":true}},{"type":"text","text":"ful"}]}]`
	got, _ := json.Marshal(sent.Elements)
	if string(got) != want {
		t.Errorf("edited %q\n got  %s\n want %s", edited, got, want)
	}
	checkNoStyleEdge(t, edited, sent)
}

// A style edge is invisible in the edit box, so an edit made around one
// must not leave it in the message. Where the edit leaves a marker that
// can't pair, the message is what the visible text sends: the markers go
// out as typed. Where the marker still pairs, the style is kept.
func TestEditBoxSource_EditingAroundAStyleEdgeLeavesNoTrace(t *testing.T) {
	const e = mrkdwn.StyleEdge
	stored := storedBlock(t, `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}]}]`)
	seed := editBoxSeed(stored)
	if seed != "un"+e+"*believ*"+e+"able" {
		t.Fatalf("seed = %q", seed)
	}
	for _, tc := range []struct{ name, edited, want string }{
		{"both markers deleted", "un" + e + "believ" + e + "able",
			`{"type":"text","text":"unbelievable"}`},
		{"opening marker deleted", "un" + e + "believ*" + e + "able",
			`{"type":"text","text":"unbeliev*able"}`},
		{"typed between the edge and the opening marker", "un" + e + "X*believ*" + e + "able",
			`{"type":"text","text":"unX*believ*able"}`},
		{"typed between the closing marker and the edge", "un" + e + "*believ*X" + e + "able",
			`{"type":"text","text":"un*believ*Xable"}`},
		{"typed before the opening edge", "unX" + e + "*believ*" + e + "able",
			`{"type":"text","text":"unX"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}`},
		{"typed after the closing edge", "un" + e + "*believ*" + e + "Xable",
			`{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"Xable"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sent := mrkdwn.Convert(tc.edited)
			got, _ := json.Marshal(sent.Elements)
			want := `[{"type":"rich_text_section","elements":[` + tc.want + `]}]`
			if string(got) != want {
				t.Errorf("edited %q\n got  %s\n want %s", tc.edited, got, want)
			}
			checkNoStyleEdge(t, tc.edited, sent)
		})
	}
}

// Only the edit box seeds with style edges. Drafts (EditSource) and
// every other writer of a message's mrkdwn get none.
func TestEditBoxSource_OnlyTheEditBoxGetsStyleEdges(t *testing.T) {
	stored := storedBlock(t, `[{"type":"rich_text_section","elements":[
		{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}]}]`)
	msg := MessageItem{Blocks: []blocks.Block{blockkit.RichTextBlock{Elements: stored.Elements}}}
	if got := EditBoxSource(msg); !strings.Contains(got, mrkdwn.StyleEdge) {
		t.Errorf("EditBoxSource = %q, want style edges", got)
	}
	rt := blockkit.RichTextBlock{Elements: stored.Elements}
	for name, got := range map[string]string{
		"EditSource":            EditSource(msg),
		"RichTextToMrkdwnUser":  blockkit.RichTextToMrkdwnUser(rt),
		"RichTextToMrkdwn":      blockkit.RichTextToMrkdwn(rt),
		"RichTextToDrawnMrkdwn": DropZeroWidthSpaces(blockkit.RichTextToDrawnMrkdwn(rt)),
	} {
		if strings.Contains(got, mrkdwn.StyleEdge) {
			t.Errorf("%s = %q, holds a style edge", name, got)
		}
	}
	// EditBoxSource reads msg's blocks without changing them.
	if got, _ := json.Marshal(msg.Blocks[0].(blockkit.RichTextBlock).Elements); strings.Contains(string(got), mrkdwn.StyleEdge) {
		t.Errorf("EditBoxSource changed the message's block: %s", got)
	}
}

// RestoreStyleEdges puts an edge back wherever the two runes around it
// came back from $EDITOR unchanged and side by side, and nowhere else.
func TestRestoreStyleEdges(t *testing.T) {
	const e = mrkdwn.StyleEdge
	original := "first un" + e + "*believ*" + e + "able\nsecond wo" + e + "_nder_" + e + "ful\nthird"
	for _, tc := range []struct{ name, edited, want string }{
		{"unchanged", StripStyleEdges(original), original},
		{"another word on the line changed", "1st un*believ*able\nsecond wo_nder_ful\nthird",
			"1st un" + e + "*believ*" + e + "able\nsecond wo" + e + "_nder_" + e + "ful\nthird"},
		{"a line added above", "zeroth\nfirst un*believ*able\nsecond wo_nder_ful\nthird",
			"zeroth\n" + original},
		{"a line removed", "first un*believ*able\nthird",
			"first un" + e + "*believ*" + e + "able\nthird"},
		{"edits on two lines", "first un*believ*able!\nsecond wo_nder_fully\nthird",
			"first un" + e + "*believ*" + e + "able!\nsecond wo" + e + "_nder_" + e + "fully\nthird"},
		{"typed against a marker", "first unX*believ*able\nsecond wo_nder_ful\nthird",
			"first unX*believ*" + e + "able\nsecond wo" + e + "_nder_" + e + "ful\nthird"},
		{"everything replaced", "something else", "something else"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := RestoreStyleEdges(original, tc.edited); got != tc.want {
				t.Errorf("RestoreStyleEdges(%q)\n got  %+q\n want %+q", tc.edited, got, tc.want)
			}
		})
	}
	if got := StripStyleEdges(original); strings.Contains(got, e) {
		t.Errorf("StripStyleEdges = %+q", got)
	}
	// Text that never had an edge comes back as the editor left it.
	if got := RestoreStyleEdges("plain", "plain edited"); got != "plain edited" {
		t.Errorf("RestoreStyleEdges without edges = %q", got)
	}
}

// A stored message whose code holds nothing, only white space, or a
// blank line (the Slack app can make these) gets no tick it never had
// when an edit of it is saved untouched, or when it is read as a Slack
// draft and sent: a pair of ticks with nothing between them is sent as
// two ticks.
func TestEditSource_CodeHoldingNothingAddsNoTicks(t *testing.T) {
	for _, tc := range []struct{ name, elements, want string }{
		{"a space of code between code", `[{"type":"rich_text_section","elements":[
			{"type":"text","text":"a","style":{"bold":true,"code":true}},{"type":"text","text":" ","style":{"code":true}},
			{"type":"text","text":"b","style":{"bold":true,"code":true}}]}]`,
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"a","style":{"bold":true,"code":true}},{"type":"text","text":" "},{"type":"text","text":"b","style":{"bold":true,"code":true}}]}]`},
		{"code that is one space", `[{"type":"rich_text_section","elements":[
			{"type":"text","text":"a"},{"type":"text","text":" ","style":{"code":true}},{"type":"text","text":"b"}]}]`,
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"a b"}]}]`},
		{"code with a blank line", `[{"type":"rich_text_section","elements":[
			{"type":"text","text":"a\n\nb","style":{"code":true}}]}]`,
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"a","style":{"code":true}},{"type":"text","text":"\n\n"},{"type":"text","text":"b","style":{"code":true}}]}]`},
		{"code that holds nothing", `[{"type":"rich_text_section","elements":[
			{"type":"text","text":"a"},{"type":"text","text":"","style":{"code":true}},{"type":"text","text":"b"}]}]`,
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"ab"}]}]`},
	} {
		stored := storedBlock(t, tc.elements)
		msg := MessageItem{Blocks: []blocks.Block{blockkit.RichTextBlock{Elements: stored.Elements}}}
		for path, seed := range map[string]string{"the edit box": EditBoxSource(msg), "a draft": EditSource(msg)} {
			sent := mrkdwn.Convert(seed)
			if sent == nil {
				t.Errorf("%s, %s: seed %q converts to no block", tc.name, path, seed)
				continue
			}
			if got, _ := json.Marshal(sent.Elements); string(got) != tc.want {
				t.Errorf("%s, %s: seed %q\n got  %s\n want %s", tc.name, path, seed, got, tc.want)
			}
		}
	}
}
