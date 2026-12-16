package gui

// ActionRemovePreview removes a link preview from the reader's own
// message the action names, as x does once its question is answered.
// Slack cannot bring a removed preview back: the page asks first.
const ActionRemovePreview = "remove-preview"

// RemovePreview is a remove-preview's own fields: the preview as the
// more part named it.
type RemovePreview struct {
	Preview int    `json:"preview"`
	URL     string `json:"url"`
}
