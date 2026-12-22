---
name: excalidraw-sketches
description: Draw an editable offline Excalidraw board in the conversation from a declarative list of shapes, labels, arrows and lines. Use for architecture sketches, flow diagrams, mind maps, system overviews and hand-drawn explanations even when the user does not name Excalidraw. 架构草图、流程草图、思维导图、系统概览和手绘示意图。
---

# Interactive sketches

For a sketch request, prefer the Excalidraw MCP tool so the user receives a real
editable board in the message instead of an ASCII diagram, a Markdown table or
an image file. This is separate from HTML widgets, data charts and diagram
editors.

1. Call `create_sketch` with:
   - `title`: a short title in the user's language.
   - `elements`: an ordered list of shapes, text and connectors. Every entry
     declares `type` plus its own fields; the plugin owns the canvas, the
     hand-drawn styling, the fonts and the PNG/SVG export.
2. Pick the element kind that matches the intent:
   - `rectangle`, `ellipse`, `diamond`: steps, states and decisions. They
     need `x`, `y`, `width` and `height`.
   - `text`: free captions and notes. It needs `x` and `y`.
   - `arrow`: a directed connector with an optional label. It needs `x`,
     `y`, `x2` and `y2`.
   - `line`: an undirected connector. It needs `x`, `y`, `x2` and `y2`.
3. Lay the board out on a grid: keep a 40 pixel margin, place boxes 180 pixels
   wide and 80 pixels high, and leave 60 pixels between neighbours. Start every
   element near the origin (`0`, `0`); negative coordinates are accepted but
   make the board harder to read. Draw arrows from the right edge of a box to
   the left edge of the next box so the arrowheads stay visible.
4. Keep the scene readable: at most 200 elements, at most 500 characters per
   label, and a serialized scene below 60 000 characters. Prefer 5 to 15
   elements and short labels over dense boards.
5. The successful result embeds the sketch board. Do not substitute an ASCII
   diagram, a code block, an image or a claim that a sketch opened. The user can
   edit the board, save the edits back through the tool and export PNG or SVG
   inside that view.
6. When the user changes the board in the view, the sketch service reports the
   applied update through the tool result. Do not redraw the same sketch with a
   new identifier unless the content itself changed.
7. If the tool is unavailable or fails, say so accurately and offer a plain
   text outline instead of claiming an interactive board.
