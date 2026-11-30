package mrkdwn

import "testing"

// A block after a list starts on its own line in the mrkdwn text, after the
// blank line the source had, as upstream's TestConvert_BlockAfterList wants.
// The rich_text block must not change: each want block is what Convert
// returned before the fix.
func TestConvertBlockAfterListKeepsItsLine(t *testing.T) {
	const (
		bullet = `{"type":"rich_text_list","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"one"}]},{"type":"rich_text_section","elements":[{"type":"text","text":"two"}]}],"style":"bullet","indent":0,"border":0,"offset":0}`
		after  = `{"type":"rich_text_section","elements":[{"type":"text","text":"closing paragraph"}]}`
	)
	cases := []struct{ name, in, want, wantBlock string }{
		{
			"nested list then paragraph",
			"intro line:\n\n- first item\n- second item\n  - nested item ends here.\n\nclosing paragraph",
			"intro line:\n\n• first item\n• second item\n  • nested item ends here.\n\nclosing paragraph",
			`{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"intro line:"}]},{"type":"rich_text_list","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"first item"}]},{"type":"rich_text_section","elements":[{"type":"text","text":"second item"}]}],"style":"bullet","indent":0,"border":0,"offset":0},{"type":"rich_text_list","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"nested item ends here."}]}],"style":"bullet","indent":1,"border":0,"offset":0},` + after + `]}`,
		},
		{
			"list then paragraph",
			"- one\n- two\n\nclosing paragraph",
			"• one\n• two\n\nclosing paragraph",
			`{"type":"rich_text","elements":[` + bullet + `,` + after + `]}`,
		},
		{
			"ordered list then paragraph",
			"1. one\n2. two\n\nclosing paragraph",
			"1. one\n2. two\n\nclosing paragraph",
			`{"type":"rich_text","elements":[{"type":"rich_text_list","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"one"}]},{"type":"rich_text_section","elements":[{"type":"text","text":"two"}]}],"style":"ordered","indent":0,"border":0,"offset":0},` + after + `]}`,
		},
		{
			"list then code block",
			"- one\n- two\n\n```\ncode\n```",
			"• one\n• two\n\n```\ncode\n```",
			`{"type":"rich_text","elements":[` + bullet + `,{"type":"rich_text_preformatted","elements":[{"type":"text","text":"code\n"}],"border":0}]}`,
		},
		{
			"list then quote",
			"- one\n- two\n\n> quote",
			"• one\n• two\n\n> quote",
			`{"type":"rich_text","elements":[` + bullet + `,{"type":"rich_text_section","elements":[{"type":"text","text":"\u003e quote"}]}]}`, // json.Marshal escapes '>'
		},
		{
			// Without the blank line the paragraph is a lazy continuation
			// of the last item, so its text already starts a new line.
			"list then line without blank line",
			"- one\n- two\nclosing paragraph",
			"• one\n• two\nclosing paragraph",
			`{"type":"rich_text","elements":[{"type":"rich_text_list","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"one"}]},{"type":"rich_text_section","elements":[{"type":"text","text":"two\nclosing paragraph"}]}],"style":"bullet","indent":0,"border":0,"offset":0}]}`,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			mr, blk := Convert(c.in)
			if mr != c.want {
				t.Errorf("mrkdwn = %q, want %q", mr, c.want)
			}
			if got := blockJSON(blk); got != c.wantBlock {
				t.Errorf("block = %s\nwant    %s", got, c.wantBlock)
			}
		})
	}
}
