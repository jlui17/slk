package blockkit

import "github.com/gammons/slk/internal/core/blocks"

// TableBlock lives in core/blocks beside the Block interface it
// implements; the interface's method is unexported.
type TableBlock = blocks.TableBlock

type (
	PlanBlock      = blocks.PlanBlock
	TaskCardBlock  = blocks.TaskCardBlock
	TaskCardSource = blocks.TaskCardSource
)

type ContainerBlock = blocks.ContainerBlock

func (ctx Context) renderText(s string, width int) string {
	if ctx.RenderTextForWidth != nil {
		return ctx.RenderTextForWidth(s, ctx.UserNames, width)
	}
	if ctx.RenderText != nil {
		return ctx.RenderText(s, ctx.UserNames)
	}
	return s
}

func (ctx Context) renderMutedText(s string, width int) string {
	if ctx.RenderMutedText != nil {
		return ctx.RenderMutedText(s, ctx.UserNames, width)
	}
	return ctx.renderText(s, width)
}
