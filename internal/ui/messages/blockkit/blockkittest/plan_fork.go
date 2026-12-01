package blockkittest

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// planTaskTitles name a plan's tasks in order.
var planTaskTitles = [...]string{
	"Reproduce the failure on a clean checkout",
	"Find the cause",
	"Write the fix",
	"Run the whole suite",
	"Post the result here",
}

// Plan is a plan block as Slack sends it, titled title, with one task per
// status (at most five).
func Plan(title string, statuses ...string) []blockkit.Block {
	tasks := make([]string, len(statuses))
	for i, s := range statuses {
		tasks[i] = fmt.Sprintf(`{"type":"task_card","task_id":"t%d","title":%q,"status":%q}`, i+1, planTaskTitles[i], s)
	}
	return FromJSON(fmt.Sprintf(`[{"type":"plan","block_id":"plan","title":%q,"tasks":[%s]}]`, title, strings.Join(tasks, ",")))
}

// SectionAbovePlan is a section whose text starts with a ◐ of its own,
// directly above a running plan titled "Fix it": a turn that lands one
// row high changes the section's ◐.
func SectionAbovePlan() []blockkit.Block {
	return append(FromJSON(`[{"type":"section","text":{"type":"mrkdwn","text":"◐ Waiting on CI"}}]`),
		Plan("Fix it", "in_progress", "pending")...)
}

// RunningPlan is a plan a bot has just started: the first of five tasks
// in progress, the rest pending.
func RunningPlan() []blockkit.Block {
	return Plan("Fixing the flaky deploy test (0 of 5 done)", "in_progress", "pending", "pending", "pending", "pending")
}
