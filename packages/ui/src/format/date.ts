const asuncionDate = new Intl.DateTimeFormat("es-PY", {
  timeZone: "America/Asuncion",
  numberingSystem: "latn",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const calendarDatePattern = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z)?$/;
const instantPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

function assertCalendarDate(year: number, month: number, day: number): void {
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]!) {
    throw new RangeError("La fecha calendario debe ser válida.");
  }
}

/** Fecha SQL date: YYYY-MM-DD o el ISO de medianoche UTC que emite Prisma para @db.Date. */
export function formatCalendarDate(value: string): string {
  const match = calendarDatePattern.exec(value);
  if (!match) {
    throw new RangeError("La fecha calendario debe ser YYYY-MM-DD o ISO de medianoche UTC.");
  }
  const [, year, month, day] = match;
  assertCalendarDate(Number(year), Number(month), Number(day));
  return `${day}/${month}/${year}`;
}

/** Fecha de un instante (timestamptz), convertida a America/Asuncion. */
export function formatInstantDate(value: Date | string): string {
  if (typeof value === "string") {
    const match = instantPattern.exec(value);
    if (!match) {
      throw new RangeError("El instante debe ser ISO con zona horaria u offset.");
    }
    assertCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
    if (Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59) {
      throw new RangeError("La hora del instante debe ser válida.");
    }
  }

  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    throw new RangeError("El instante debe ser válido.");
  }

  const parts = asuncionDate.formatToParts(date);
  const day = parts.find((part) => part.type === "day")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const year = parts.find((part) => part.type === "year")?.value;
  return `${day}/${month}/${year}`;
}

const asuncionDateTime = new Intl.DateTimeFormat("es-PY", {
  timeZone: "America/Asuncion",
  numberingSystem: "latn",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Fecha y hora de un instante (timestamptz) en America/Asuncion: «dd/mm/aaaa hh:mm». Para vencimientos de reservas. */
export function formatInstantDateTime(value: Date | string): string {
  // Reusa la validación de `formatInstantDate` (instante ISO con zona y fecha real).
  formatInstantDate(value);
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = asuncionDateTime.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value;
  return `${pick("day")}/${pick("month")}/${pick("year")} ${pick("hour")}:${pick("minute")}`;
}

const asuncionWallClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Asuncion",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** La hora de pared de Asunción en `time`, expresada como si fuera UTC (milisegundos). */
function wallClockMs(time: number): number {
  const parts = asuncionWallClock.formatToParts(new Date(time));
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(
    pick("year"),
    pick("month") - 1,
    pick("day"),
    pick("hour"),
    pick("minute"),
    pick("second"),
  );
}

/** El día calendario (YYYY-MM-DD) de un instante en America/Asuncion, como lo pide `<input type="date">`. */
export function asuncionDay(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) throw new RangeError("El instante debe ser válido.");
  return new Date(wallClockMs(date.getTime())).toISOString().slice(0, 10);
}

/** El instante ISO (UTC) de la hora `hour` de un día calendario (YYYY-MM-DD) en America/Asuncion. */
export function asuncionInstant(day: string, hour = 0): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) throw new RangeError("El día debe ser YYYY-MM-DD.");
  const [, year, month, date] = match;
  assertCalendarDate(Number(year), Number(month), Number(date));
  const wall = Date.UTC(Number(year), Number(month) - 1, Number(date), hour);
  // Dos pasadas: el desfase se mide cerca del instante buscado (hubo horario de verano hasta 2024).
  let instant = wall - (wallClockMs(wall) - wall);
  instant = wall - (wallClockMs(instant) - instant);
  return new Date(instant).toISOString();
}
