# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com), and this project adheres to [Semantic Versioning](https://semver.org).

## [1.1.1] - 2026-12-11

### Fixed

- The 5-hour and monthly quota bars now start at the same column in the Russian interface, with English output unchanged.

### Commits

- `fa7546d`: Align Russian quota bars

## [1.1.0] - 2026-12-10

### Added

- Optional `locale` setting in `kimi-usage.json` (a BCP 47 tag such as `"ru-RU"` or `"en-US"`) to control date and time formatting independently of the interface language.

### Changed

- Simplified date and time formatting with `Intl.DateTimeFormat` using short styles (`{ timeStyle: "short" }` for timestamps on the same local day, `{ dateStyle: "short", timeStyle: "short" }` for other days) and the `Intl` runtime default locale when `locale` is omitted, with a safe fallback to the runtime default for invalid locale tags. Custom OS date/time format overrides are not read or guaranteed, and the runtime default may differ from OS settings; set `locale` explicitly in `kimi-usage.json` for a predictable format.
- The `Updated` line in full mode now appears only when the last successful refresh is at least three polling intervals old (6 minutes).
- The 5-hour quota in both full and compact modes is now a single line combining the quota bar and reset countdown (for example, `5 hours: □□□□□□□□□□ 3h 37m`), without a percentage.
- The monthly quota now combines the quota bar and remaining percentage on a single line (for example, `Monthly: ■■■□□□□□□□ (70%)`).
- The minute countdown clock now runs in both full and compact modes regardless of the 5-hour `usedRatio`, recalculating once per minute without making additional API calls.

### Removed

- Separate `Time until refresh` and `Window time` rows.

### Fixed

- Removed the top padding above the sidebar block.

### Commits

- `fcd424d`: Simplify sidebar date and refresh display
- `9c0b415`: Simplify quota countdown display
