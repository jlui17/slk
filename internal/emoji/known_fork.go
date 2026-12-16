package emoji

// Known reports whether slk knows an emoji named name: a standard emoji
// by any of its Slack names or its codepoint form, one of the
// workspace's customs, or either of those with a skin tone.
func Known(name string, customs map[string]string) bool {
	if _, ok := customs[name]; ok {
		return true
	}
	if _, ok := slackCodeMap[":"+name+":"]; ok {
		return true
	}
	if _, ok := CodepointFormCanonicalName(name); ok {
		return true
	}
	if base, _, ok := splitSkinToneSuffix(name); ok {
		return Known(base, customs)
	}
	return false
}
