package reactionsview

// SetGroups replaces what the open modal lists and keeps its scroll: a
// reactor's name arrived (ui.App.nameShownReactors). A group lists one
// line for each person, so the lines stay where they were.
func (m *Model) SetGroups(groups []ReactionGroup) {
	if m.visible {
		m.groups = groups
	}
}
