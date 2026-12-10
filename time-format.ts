const TIME_OPTIONS: Intl.DateTimeFormatOptions = { timeStyle: "short" }
const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" }

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function safeFormatter(locale: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(locale, options)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return new Intl.DateTimeFormat(undefined, options)
  }
}

export function createDateTimeFormatter(locale?: string): (value: string | number, now?: number) => string {
  const timeFormatter = safeFormatter(locale, TIME_OPTIONS)
  const dateTimeFormatter = safeFormatter(locale, DATE_TIME_OPTIONS)
  return (value, now = Date.now()) => {
    const date = new Date(value)
    return sameDay(date, new Date(now)) ? timeFormatter.format(date) : dateTimeFormatter.format(date)
  }
}
