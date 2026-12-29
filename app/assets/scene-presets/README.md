# Gallery scene presets

Minimal presets used by the Agent Gallery scenes. They are packaged with the repository and intentionally small enough to ship inside the container image.

- `board/`: default board preset
- `subagent/`: four SubAgent presets
- `standalone/`: four external-event presets

The runtime prefers `BOARD_CASE_FOLDER`, `SUBAGENT_DATA_ROOT`, or `STANDALONE_DATA_ROOT` when set; otherwise it falls back to these packaged files.
