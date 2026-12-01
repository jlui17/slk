package mrkdwn

import (
	"encoding/json"
	"strings"
	"testing"
)

// zwsp is U+200B, the zero-width space people type on purpose.
const zwsp = "\u200b"

// A StyleEdge between a word and a marker lets the marker open or
// close a style, and Convert drops every StyleEdge from the block,
// wherever it sits.
func TestConvert_StyleEdgeLetsAMarkerTouchAWord(t *testing.T) {
	const e = StyleEdge
	for _, tc := range []struct{ in, want string }{
		{"un" + e + "*believ*" + e + "able",
			`[{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}]`},
		{"*un*" + e + "believable",
			`[{"type":"text","text":"un","style":{"bold":true}},{"type":"text","text":"believable"}]`},
		{"*un*" + e + "believable, really",
			`[{"type":"text","text":"un","style":{"bold":true}},{"type":"text","text":"believable, really"}]`},
		{"believ" + e + "_able_",
			`[{"type":"text","text":"believ"},{"type":"text","text":"able","style":{"italic":true}}]`},
		{"un" + e + "~believ~" + e + "able",
			`[{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"strike":true}},{"type":"text","text":"able"}]`},
		{"un" + e + "`believ`" + e + "able",
			`[{"type":"text","text":"un"},{"type":"text","text":"believ","style":{"code":true}},{"type":"text","text":"able"}]`},
		{"🎉" + e + "*yay*",
			`[{"type":"text","text":"🎉"},{"type":"text","text":"yay","style":{"bold":true}}]`},
		// Stranded once its markers are gone: dropped, the word joins.
		{"un" + e + "believ" + e + "able", `[{"type":"text","text":"unbelievable"}]`},
		// A marker that still can't pair stays literal.
		{"un" + e + "X*believ*" + e + "able", `[{"type":"text","text":"unX*believ*able"}]`},
	} {
		t.Run(tc.in, func(t *testing.T) {
			block := Convert(tc.in)
			got, _ := json.Marshal(block.Elements)
			want := `[{"type":"rich_text_section","elements":` + tc.want + `}]`
			if string(got) != want {
				t.Errorf("Convert(%q)\n got  %s\n want %s", tc.in, got, want)
			}
		})
	}
}

// Text pasted with a byte-order mark in it sends without one: a
// StyleEdge goes wherever it is, in text, code, links and emoji.
func TestConvert_PastedStyleEdgeIsDropped(t *testing.T) {
	const e = StyleEdge
	for _, tc := range []struct{ name, in string }{
		{"start of the text", e + "hello there"},
		{"inside a word", "hel" + e + "lo"},
		{"inside inline code", "`co" + e + "de`"},
		{"inside a code block", "```\nco" + e + "de\n```"},
		{"inside a link label", "[la" + e + "bel](https://example.com)"},
		{"inside a bare URL", "https://example.com/pa" + e + "th"},
		{"inside an emoji shortcode", ":smi" + e + "le:"},
		{"in a list and a quote", "- it" + e + "em\n> quo" + e + "te"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			js, _ := json.Marshal(Convert(tc.in))
			if strings.Contains(string(js), e) {
				t.Errorf("Convert(%q) = %s, holds U+FEFF", tc.in, js)
			}
			if Convert(tc.in) == nil {
				t.Errorf("Convert(%q) = nil", tc.in)
			}
		})
	}
}

// A zero-width space (U+200B) is text: Convert gives the block
// upstream's Convert gives, byte for byte, next to a marker or not.
// People type one to keep a name from pinging or a link from unfurling.
// The blocks are upstream's output, pinned with the StyleEdge hooks
// taken out.
func TestConvert_ZeroWidthSpaceAwayFromAMarkerIsKept(t *testing.T) {
	const z = zwsp
	for _, tc := range []struct{ name, in, want string }{
		{"name look-alike", "@" + z + "alice",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"@{Z}alice"}]}]`},
		{"user token with one inside", "<@" + z + "U123>",
			`[{"type":"rich_text_section","elements":[{"type":"user","user_id":"{Z}U123"}]}]`},
		{"user token look-alike", "<" + z + "@U123>",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"\u003c{Z}@U123\u003e"}]}]`},
		{"domain", "exam" + z + "ple.com",
			`[{"type":"rich_text_section","elements":[{"type":"link","url":"http://exam{Z}ple.com","text":"exam{Z}ple.com"}]}]`},
		{"between letters", "a" + z + "b",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"a{Z}b"}]}]`},
		{"start of the text", z + "start",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"{Z}start"}]}]`},
		{"end of the text", "end" + z,
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"end{Z}"}]}]`},
		{"inside inline code", "`fo" + z + "o`",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"fo{Z}o","style":{"code":true}}]}]`},
		{"inside a code block", "```\nfo" + z + "o\n```",
			`[{"type":"rich_text_preformatted","elements":[{"type":"text","text":"fo{Z}o"}],"border":0}]`},
		{"after a mention", "<@U123>" + z + "hi",
			`[{"type":"rich_text_section","elements":[{"type":"user","user_id":"U123"},{"type":"text","text":"{Z}hi"}]}]`},
		{"inside an emoji shortcode", ":smile" + z + ":",
			`[{"type":"rich_text_section","elements":[{"type":"emoji","name":"smile{Z}"}]}]`},
		{"before an emoji shortcode", "hi" + z + ":smile:",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"hi{Z}"},{"type":"emoji","name":"smile"}]}]`},
		{"inside a bare URL", "https://x.com/a" + z + "b",
			`[{"type":"rich_text_section","elements":[{"type":"link","url":"https://x.com/a{Z}b","text":"https://x.com/a{Z}b"}]}]`},
		{"beside bold markers", "un" + z + "*believ*" + z + "able",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"un{Z}*believ*{Z}able"}]}]`},
		{"beside italic markers", "un" + z + "_believ_" + z + "able",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"un{Z}_believ_{Z}able"}]}]`},
		{"beside strike markers", "un" + z + "~believ~" + z + "able",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"un{Z}~believ~{Z}able"}]}]`},
		{"beside code markers", "un" + z + "`believ`" + z + "able",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"un{Z}` + "`believ`" + `{Z}able"}]}]`},
		{"after a space, before a marker", "x " + z + "*b*",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"x {Z}*b*"}]}]`},
		{"after a closing marker", "*b*" + z + " x",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"*b*{Z} x"}]}]`},
		{"alone in a code span", "`" + z + "`",
			`[{"type":"rich_text_section","elements":[{"type":"text","text":"{Z}","style":{"code":true}}]}]`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, _ := json.Marshal(Convert(tc.in).Elements)
			if want := strings.ReplaceAll(tc.want, "{Z}", z); string(got) != want {
				t.Errorf("Convert(%q)\n got  %s\n want %s", tc.in, got, want)
			}
		})
	}
}

// Typed text, which holds no StyleEdge, converts exactly as upstream's
// Convert converts it. The blocks are upstream's output, pinned before
// the StyleEdge hooks went in: a marker against a word stays literal.
func TestConvert_TypedTextUnchangedByStyleEdges(t *testing.T) {
	for _, tc := range []struct{ in, want string }{
		{"a*b*c", `[{"type":"text","text":"a*b*c"}]`},
		{"2*3*4", `[{"type":"text","text":"2*3*4"}]`},
		{"snake_case_name", `[{"type":"text","text":"snake_case_name"}]`},
		{"x~y~z", `[{"type":"text","text":"x~y~z"}]`},
		{"a`b`c", "[{\"type\":\"text\",\"text\":\"a`b`c\"}]"},
		{"un*believ*able", `[{"type":"text","text":"un*believ*able"}]`},
		{"5*rating", `[{"type":"text","text":"5*rating"}]`},
		{"rated 5* today", `[{"type":"text","text":"rated 5* today"}]`},
		{"foo* bar", `[{"type":"text","text":"foo* bar"}]`},
		{"🎉*yay*", `[{"type":"text","text":"🎉*yay*"}]`},
		// Upstream strikes this one: "~" opens at the start of the text.
		{"~/path~", `[{"type":"text","text":"/path","style":{"strike":true}}]`},
		{"*bold* and _it_", `[{"type":"text","text":"bold","style":{"bold":true}},{"type":"text","text":" and "},{"type":"text","text":"it","style":{"italic":true}}]`},
	} {
		t.Run(tc.in, func(t *testing.T) {
			got, _ := json.Marshal(Convert(tc.in).Elements)
			want := `[{"type":"rich_text_section","elements":` + tc.want + `}]`
			if string(got) != want {
				t.Errorf("Convert(%q)\n got  %s\n want %s", tc.in, got, want)
			}
		})
	}
}

// IsWordRune agrees with the lexer: a rune it calls a word rune lexes
// as a word, and every other rune does not.
func TestIsWordRune_AgreesWithTheLexer(t *testing.T) {
	var sample []rune
	for r := rune(0x20); r < 0x7f; r++ {
		sample = append(sample, r)
	}
	sample = append(sample, '\t', '\n', '\r', '\f', 'é', '—', '“', '🎉', '\u00a0', []rune(zwsp)[0], []rune(StyleEdge)[0])
	for _, r := range sample {
		toks, err := lexString(string(r))
		if err != nil || len(toks) != 1 {
			t.Fatalf("lexing %q: %v %v", r, toks, err)
		}
		if lexed := toks[0].Kind == kindWord; lexed != IsWordRune(r) {
			t.Errorf("%q: lexed as %s, IsWordRune = %v", r, toks[0].Kind, IsWordRune(r))
		}
	}
}
