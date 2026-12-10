# opencode-kimi-usage-sidebar

[![npm version](https://img.shields.io/npm/v/opencode-kimi-usage-sidebar.svg)](https://www.npmjs.com/package/opencode-kimi-usage-sidebar)

[Русская версия](https://github.com/melik/opencode-kimi-usage-sidebar/blob/main/README.ru.md)

A local OpenCode plugin that shows the Kimi Code subscription quota in the sidebar next to the chat. When the `kimi-code-plan-cn` or `kimi-code-plan-global` provider is selected, it displays full information. By default, the block is hidden when another model is selected; the `showWhenInactive` setting enables a compact mode for such models (the 5-hour quota bar and countdown to reset). See "Configuration".

The `/kimi-usage` command (also available in the command palette) forces a quota refresh and opens a window with details. If a model from the `kimi-code-plan-cn` or `kimi-code-plan-global` provider is selected, the command refreshes the quota of that provider. If another provider is selected, `kimi-code-plan-global` is used by default.

## How it looks

With a Kimi model selected, the sidebar block shows full details:

```text
Kimi subscription
5 hours: □□□□□□□□□□ 3h 37m
Monthly: ■■■□□□□□□□ (70%)
```

In compact mode (another model selected with `showWhenInactive: true`), only the essentials remain:

```text
Kimi subscription
5 hours: □□□□□□□□□□ 3h 37m
```

The title is bold (`text.base`), the body is muted (`text.muted`). The `/kimi-usage` command opens a dialog with the same full details.

## Configuration

The settings are read only from a separate file, `~/.config/opencode/kimi-usage.json`. Two options are supported: `showWhenInactive` (boolean, default `false`) and `locale` (optional string):

```json
{ "showWhenInactive": true, "locale": "ru-RU" }
```

- By default (the file is missing or `{ "showWhenInactive": false }`), the block is shown only when a Kimi subscription model (`kimi-code-plan-cn` / `kimi-code-plan-global`) is selected, in full mode. When any other model is selected, the block is hidden entirely, and no polling or API requests are performed.
- With `{ "showWhenInactive": true }`, Kimi models show full mode, while other models show compact mode, and polling continues.
- `locale` sets the BCP 47 locale for date and time formatting (for example, `"ru-RU"` or `"en-US"`). Without `locale` (if it is omitted, empty, whitespace-only, or not a string), it is treated as `undefined` and formatting uses the `Intl` runtime default locale. If a non-empty string is not a valid BCP 47 tag (for example, `"en_US"`), formatting falls back to the `Intl` runtime default. Custom OS format overrides are not read or guaranteed, and the runtime default may differ from OS settings; set `locale` explicitly for a predictable format.

Both options are read when the plugin loads; after changing the file, run `/reload`. The `/kimi-usage` command always works and shows full details.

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
  - one 5-hour line with a bar of `■` (used) / `□` (remaining) characters and the countdown to reset, without a percentage: `5 hours: □□□□□□□□□□ 3h 37m`;
    if the reset time is missing or invalid, the countdown is `N/A`; if it is in the past or now, the countdown is `0m`;
  - the monthly quota (total) with the same bar and remaining percentage, if the server returned it;
  - the time of the last refresh, once it is at least three refresh intervals old.
- When another provider is selected (compact mode, `compactDetails`): only the 5-hour bar and countdown, without a percentage or monthly quotas. A stale warning is appended when the status is not `ok`.
- In compact mode (a non-Kimi provider is selected), the block is hidden entirely if the status is `missing_key` (no `KIMI_API_KEY`) or `unauthorized` (HTTP 401/403).
- The first display of each provider in a new TUI **bypasses the cache** and triggers a forced request to the server. After that, data is refreshed automatically every 2 minutes.
- The minute "clock" (`startDisplayClock`) starts whenever the visible block has fresh `ok` data, a valid future 5-hour reset, and a non-exhausted monthly quota, in both full and compact modes and regardless of the used percentage. It recalculates the countdown once a minute and does not call the API.
- Dates and times are formatted with `Intl.DateTimeFormat` using the optional `locale` from `kimi-usage.json` (or the `Intl` runtime default when `locale` is unset or invalid). If the timestamp falls on the same local day as the current time, only `{ timeStyle: "short" }` is used; for any other local day, `{ dateStyle: "short", timeStyle: "short" }` is used. Seconds are not added explicitly; the exact output (including the 12/24-hour cycle) is determined by `Intl`, with no `hourCycle` setting or OS-specific detection.
- The title is highlighted in the theme's bold color (`text.base`), and the body in a muted one (`text.muted`).

## Interface language

Russian or English, based on the TUI process locale: `LC_ALL`, then `LC_MESSAGES`, then `LANG` (see `i18n.ts`). Locales that do not start with `ru` give English. The interface language is independent of the `locale` option in `kimi-usage.json`, which affects only date/time formatting.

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
| `time-format.ts` | `Intl` date/time formatting with an optional `locale` |
| `refresh.ts` | "first display forces a refresh" policy and the minute clock |
| `config.ts` | `showWhenInactive` and `locale` settings (reads `kimi-usage.json`) |
| `*.test.js`, `*.test.ts` | tests for parsing, display, cache, config, and locale |

## Development

- SDK dependencies are pinned in the root `package.json` `devDependencies` (`@opencode/plugin`, `@opencode/theme`, etc.). Install: `bun install` from the project root.
- Tests: `bun test`.
- Type checking: `bun run typecheck` (the `tsc --noEmit` script).
- This is a standalone plugin project, not a directory inside `plugins/`; after edits, restart OpenCode or run `/reload`.
