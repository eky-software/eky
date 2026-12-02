const timestampFormat = new Intl.DateTimeFormat('fi-FI', { dateStyle: 'short', timeStyle: 'short' });
const calendarFormat = new Intl.DateTimeFormat('fi-FI', { dateStyle: 'short', timeZone: 'UTC' });

export function WorkReportTime({ value, calendarDate = false }: {
  value: string;
  calendarDate?: boolean;
}): React.JSX.Element {
  const formatter = calendarDate ? calendarFormat : timestampFormat;
  return <time dateTime={value}>{formatter.format(new Date(value))}</time>;
}
