# Generative Thoughts v8 — more organic

## Start

Double-click `start.command`, or run:

```sh
npm start
```

The command starts the local app and opens <http://localhost:9999> automatically.
If the app is already running, using the command again opens the existing app instead
of failing with a port-in-use error.

Synthesis uses **GPT-OSS 20B through the local Llama app** at
`http://127.0.0.1:9931/v1/chat/completions`. Keep Llama running with
`ggml-org/gpt-oss-20b-GGUF:MXFP4` installed. For a standalone server, run
`llama serve -hf ggml-org/gpt-oss-20b-GGUF:MXFP4 -c 8192`.
Restart the app server after updating, then reload the browser. Models run only
after `ANALYSIS` is confirmed.

Analysis reads the full article instead of cutting off at 9,000 characters.
Articles exceeding the conservative prompt budget are read in ordered sections
before synthesizing across them, within the Llama app’s 8k-token context.
The 200 KB article limit produces an explicit error rather than silently dropping text. Section readings
and coverage metadata are saved in the analysis trace. Responses explore meaning,
perspective, and open possibilities grounded in the article instead of defaulting
to implementation advice.

When a source image is saved, `REMOVE IMAGE` clears it from the thought and carousel
while keeping its analysis. `REGENERATE IMAGE` selects a different relevant artwork.

The optional mxbai-embed-xsmall-v1 embedding model still runs in the browser through
Transformers.js using weights in `public/models/`. Embedding failure does not block
synthesis. Publishing reuses saved analysis and never calls Llama.

Project boundaries and local-data rules are documented in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). The planned image-to-ASCII interlude
is specified separately in
[`docs/NEXT_STAGE_IMAGE_INTERLUDE.md`](docs/NEXT_STAGE_IMAGE_INTERLUDE.md).

This revision keeps the minimal interface from v7, but changes four major things:

## 1. Background texture
Every note now has a subtle background texture system, generated from the note itself.

The background uses only subtle paper-like texture:
- fine dust
- sparse short fibers
- very soft mottling

There are no grids, scan lines, crosshatching, or other lined patterns.

## 2. Structured ASCII cover engine
Each cover selects one explicit parameterized mathematical family:

- spatial Lissajous curve
- torus knot
- trefoil knot
- spherical orbit
- three-dimensional harmonograph
- spatial hypotrochoid
- shell helix

The selected function becomes a coherent figure rather than a stack of unrelated
fields. Three-dimensional points are projected with perspective, and depth changes
the width of thin parallel contours. The figure is plotted with fully opaque repeated
digits, directional symbols, punctuation, and occasional cosmic marks rather than
heavy filled geometry.

Use `RANDOM VISUAL` to generate a new function, palette, parameters, and glyph system
without changing the writing.

The cover remains static in the live preview. Publishing exports both a cover JPG
and a typed cover MP4. In the MP4, visual glyphs stagger into place while the title
is being typed.

## 3. Duotone theme selection
Each note now chooses an accessible minimal duotone palette from several soft combinations.

The chosen palette affects:
- interface background
- interface text
- preview background
- preview text
- exported publication
- background texture
- cover ASCII

## 4. Warmer synthesis
The local synthesis prompt is gentler and less clinical.

The last page now uses:
- `what returns`
- `pressure points`
- `movement`
- `undercurrent`
- `near`

instead of colder system language.

Everything else from v7 still holds:
- localhost:9999
- auto-save
- on-demand local analysis (the model loads only after `ANALYSIS`, never `PUBLISH`)
- publishing reuses saved analysis, or asks before proceeding without analysis
- `RE-ANALYZE` asks before replacing an existing analysis
- editable thought history through the archive selector
- one type size
- manual line breaks preserved
- publish a typed cover MP4, static writing-page JPGs, synthesis-page MP4s, Markdown, and local-model traces through one button
