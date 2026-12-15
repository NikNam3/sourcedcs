# Table layouts

A layout file, `<file>.yaml`, holds the geometry several printed tables share: a mapping from a layout name to the
`grid_table` panel keys that are the same on every page that uses it (`columns`, `rows`, `row_band`, `header_band`,
`rules`, `label_column`, `text_clip`, `drop_words`). A spec panel names one with `layout: <file>.<name>` (for example
`B4-3.top`); the layout's keys are merged under the panel's own, and the panel's keys win. A layout may not set `id`,
`type` or `layout`.

The extractor asserts every page against its layout: each vertical table rule over the row band must lie within 1 pt
of a column edge, and each edge must have a rule, so a page whose table differs fails naming the column. See
`perf/README.md`, "Extraction".
