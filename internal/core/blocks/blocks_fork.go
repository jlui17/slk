package blocks

// TableBlock is the Slack `table` block. Slack draws the first row as the
// header.
type TableBlock struct {
	Rows [][]string
}

func (TableBlock) blockType() string { return "table" }

// PlanBlock is the Slack `plan` block: a title over a checklist of tasks.
type PlanBlock struct {
	Title string
	Tasks []TaskCardBlock
}

func (PlanBlock) blockType() string { return "plan" }

// TaskCardBlock is the Slack `task_card` block, alone or as a task of a
// plan. Status is as Slack sends it: complete, in_progress, pending or
// error; empty when Slack sent none. Details and Output are rich text
// with no elements when absent.
type TaskCardBlock struct {
	Title   string
	Status  string
	Details RichTextBlock
	Output  RichTextBlock
	Sources []TaskCardSource
}

func (TaskCardBlock) blockType() string { return "task_card" }

// TaskCardSource is a URL a task cites.
type TaskCardSource struct {
	URL  string
	Text string
}

// ContainerBlock is the Slack `container` block: child blocks grouped
// under a title, which the reader may fold when the block says so. (A
// block action's "container", in internal/slack, is something else: the
// message the action came from.)
type ContainerBlock struct {
	BlockID string
	// Title is the plain-text title. RichTitle is drawn in its place
	// when it has elements, as Slack does when a block carries both.
	Title     string
	RichTitle RichTextBlock
	// Subtitle is the line under the title: mrkdwn when SubtitleMrkdwn,
	// else text drawn as it is.
	Subtitle       string
	SubtitleMrkdwn bool
	// IconURL and IconAlt are the small image beside the title.
	IconURL string
	IconAlt string
	// Width is narrow, standard, wide or full, and nothing else.
	Width string
	// Collapsible lets the reader fold the container to its header, and
	// StartsCollapsed is the state it is first drawn in.
	Collapsible     bool
	StartsCollapsed bool
	// HeaderDivider draws a line under the header. Slack draws one only
	// on a container that does not fold.
	HeaderDivider bool
	Children      []Block
}

func (ContainerBlock) blockType() string { return "container" }

// All is bs with the blocks inside each container after it, in the
// order they are drawn: every block of a message, for what looks
// through them (its buttons, its links, the names it shows).
func All(bs []Block) []Block {
	var out []Block
	for _, b := range bs {
		out = append(out, b)
		if c, ok := b.(ContainerBlock); ok {
			out = append(out, All(c.Children)...)
		}
	}
	return out
}

// Folds is the containers of bs the reader can fold, in the order they
// are drawn. A fold is known by its place here, which an app's update of
// the message keeps where its block_id may change.
func Folds(bs []Block) []ContainerBlock {
	var out []ContainerBlock
	for _, b := range All(bs) {
		if c, ok := b.(ContainerBlock); ok && c.Collapsible {
			out = append(out, c)
		}
	}
	return out
}
