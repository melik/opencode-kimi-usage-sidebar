# opencode-kimi-usage-sidebar

[![npm version](https://img.shields.io/npm/v/opencode-kimi-usage-sidebar.svg)](https://www.npmjs.com/package/opencode-kimi-usage-sidebar)

[Русская версия](https://github.com/melik/opencode-kimi-usage-sidebar/blob/main/README.ru.md)

A local OpenCode plugin that shows the Kimi Code subscription quota in the sidebar next to the chat. When the `kimi-code-plan-cn` or `kimi-code-plan-global` provider is selected, it displays full information. By default, the block is hidden when another model is selected; the `showWhenInactive` setting enables a compact mode for such models (percentage of the 5-hour window remaining and the window time). See "Configuration".

The `/kimi-usage` command (also available in the command palette) forces a quota refresh and opens a window with details. If a model from the `kimi-code-plan-cn` or `kimi-code-plan-global` provider is selected, the command refreshes the quota of that provider. If another provider is selected, `kimi-code-plan-global` is used by default.

## How it looks

With a Kimi model selected, the sidebar block shows full details:

```text
Kimi subscription
5 hours: 40% remaining
■■■■■■□□□□
Time until refresh: 1h 23m
Window time: 14:32
Monthly: 45% remaining
Updated: 14:05
```

In compact mode (another model selected with `showWhenInactive: true`), only the essentials remain:

```text
Kimi subscription
5 hours: 40% remaining
Window time: 14:32
```

The title is bold (`text.base`), the body is muted (`text.muted`). The `/kimi-usage` command opens a dialog with the same full details.

## Configuration

The only option is `showWhenInactive` (boolean, default `false`). The setting is read only from a separate file, `~/.config/opencode/kimi-usage.json`:

```json
{ "showWhenInactive": true }
```

- By default (the file is missing or `{ "showWhenInactive": false }`), the block is shown only when a Kimi subscription model (`kimi-code-plan-cn` / `kimi-code-plan-global`) is selected, in full mode. When any other model is selected, the block is hidden entirely, and no polling or API requests are performed.
- With `{ "showWhenInactive": true }`, Kimi models show full mode, while other models show compact mode, and polling continues.

The option is read when the plugin loads; after changing it, run `/reload`. The `/kimi-usage` command always works and shows full details.

## How it works

The plugin consists of two parts that communicate via RPC (`@opencode/plugin/rpc`):

- **Server side** (`index.ts` + `rpc.ts` + `usage.js`): registers the `kimi-usage.get` RPC method, requests the API, and caches results.
- **TUI side** (`tui.tsx` + `tui-controller.tsx` + `i18n.ts` + `display.js` + `time-format.ts` + `refresh.ts` + `config.ts`): adds the block to `sidebar.content`, subscribes to the selected model, and calls the server method.

### Server side

- The key is taken from the `KIMI_API_KEY` environment variable of the OpenCode server process. Keys saved in the OpenCode config are not used. The plugin never writes the key to disk and never passes it to the TUI.
- Endpoints:
  - `https://api.kimi.com/coding/v1/usages` for `kimi-code-plan-cn`;
  - `https://api.kimi.ai/coding/v1/usages` for `kimi-code-plan-global`.
- The response is read for `usages.limit_5h` (required), `usages.limit_month_total` and `usages.limit_month_code` (optional), as well as the `reset_time` of the nearest window. A malformed response results in an error status rather than a distorted display.
- The cache is kept **separately for each provider** and lives for 2 minutes. While the fresh data has not expired, the server makes no new requests; concurrent calls are merged into a single HTTP request.
- Statuses: `ok`, `loading`, `missing_key` (no `KIMI_API_KEY`), `unauthorized` (401/403), `unavailable` (network or malformed response). On error, the last successful value is kept, but the screen is marked "data is stale".
- The request timeout is 8 seconds, and redirects are disabled (`redirect: "error"`).

### TUI side

- By default, it is shown only when a Kimi subscription provider is selected. With `showWhenInactive: true` it is always shown: full mode for Kimi, compact mode for the rest.
- When the `kimi-code-plan-cn` or `kimi-code-plan-global` provider is selected (full mode, `details`):
  - the percentage of the 5-hour window remaining and a bar of `■` (used) / `□` (remaining) characters;
  - "Window time": the moment the 5-hour window resets;
  - an "Until refresh" countdown, only if more than 50% of the window has been used and the reset time is known;
  - the monthly quota (total), if the server returned it;
  - the time of the last refresh.
- When another provider is selected (compact mode, `compactDetails`): only the percentage of the 5-hour window remaining and "Window time"; no bar, monthly quotas, or countdown.
- In compact mode (a non-Kimi provider is selected), the block is hidden entirely if the status is `missing_key` (no `KIMI_API_KEY`) or `unauthorized` (HTTP 401/403).
- The first display of each provider in a new TUI **bypasses the cache** and triggers a forced request to the server. After that, data is refreshed automatically every 2 minutes.
- The minute "clock" (`startDisplayClock`) starts only when a Kimi provider is selected; it recalculates the countdown once a minute, does not tick in compact mode, and does not call the API.
- The clock and date follow system settings: on macOS, the 12- or 24-hour format is determined asynchronously via `osascript` (`execFile`, does not block the TUI); if the result is unavailable, it falls back to the hour cycle of the system locale (`LC_ALL`, `LC_TIME`, `LANG`, then the `Intl` locale). Seconds are not shown; if the timestamp is from today, only the time is displayed, while for a past time the date is shown in numeric format according to the system locale (`Intl.DateTimeFormat`, cached for the day).
- The title is highlighted in the theme's bold color (`text.base`), and the body in a muted one (`text.muted`).

## Interface language

Russian or English, based on the TUI process locale: `LC_ALL`, then `LC_MESSAGES`, then `LANG` (see `i18n.ts`). Locales that do not start with `ru` give English.

## File structure

| File | Purpose |
| --- | --- |
| `index.ts` | registration of the server plugin and the RPC handler |
| `rpc.ts` | schema of the `kimi-usage.get` RPC method (input, output, statuses) |
| `usage.js` | endpoints, response parsing, cache, and polling service |
| `tui.tsx` | adapter: reads the config, creates i18n, invokes the TUI controller |
| `tui-controller.tsx` | orchestration: state and refresh, recovery, `/kimi-usage` command, sidebar block rendering |
| `i18n.ts` | RU/EN translations, time and label formatting, compact and full modes |
| `display.js` | quota bar `■■■□□□□□□□` |
| `time-format.ts` | system 12/24-hour format and date format |
| `refresh.ts` | "first display forces a refresh" policy and the minute clock |
| `config.ts` | `showWhenInactive` setting (reads `kimi-usage.json`) |
| `*.test.js`, `*.test.ts` | tests for parsing, display, cache, config, and locale |

## Development

- SDK dependencies are pinned in the root `package.json` `devDependencies` (`@opencode/plugin`, `@opencode/theme`, etc.). Install: `bun install` from the project root.
- Tests: `bun test`.
- Type checking: `bun run typecheck` (the `tsc --noEmit` script).
- This is a standalone plugin project, not a directory inside `plugins/`; after edits, restart OpenCode or run `/reload`.
