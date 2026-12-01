package blockkit

import (
	"encoding/json"
	"strconv"

	"github.com/slack-go/slack"
)

func parseTable(t *slack.TableBlock) TableBlock {
	out := TableBlock{Rows: make([][]string, 0, len(t.Rows))}
	for _, row := range t.Rows {
		cells := make([]string, len(row))
		for i, cell := range row {
			cells[i] = tableCellMrkdwn(cell)
		}
		out.Rows = append(out.Rows, cells)
	}
	return out
}

func tableCellMrkdwn(cell slack.TableCell) string {
	switch v := cell.(type) {
	case *slack.TableRichTextCell:
		return RichTextToDrawnMrkdwn(RichTextBlock{Elements: v.Elements})
	case *slack.TableRawTextCell:
		return v.Text
	case *slack.TableRawNumberCell:
		if v.Text != "" {
			return v.Text
		}
		return strconv.FormatFloat(v.Value, 'f', -1, 64)
	}
	return ""
}

// ParseJSON parses one block from its JSON, as a Home view carries it.
// A block that doesn't parse is an UnknownBlock of typ.
func ParseJSON(raw []byte, typ string) Block {
	var set slack.Blocks
	if err := json.Unmarshal([]byte("["+string(raw)+"]"), &set); err != nil || len(set.BlockSet) != 1 {
		return UnknownBlock{Type: typ}
	}
	return Parse(set)[0]
}
