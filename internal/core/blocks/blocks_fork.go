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

// ButtonFields are what a button carries besides its label, filled for
// Kind "button" only: the URL of a link button, which Slack opens instead
// of calling the app.
type ButtonFields struct {
	URL string
}
