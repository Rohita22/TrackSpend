import type { IsoInstant } from "../shared/types";

/** Wall-clock time in a zone -> UTC, following daylight saving. In the repeated autumn hour the first one is used. */
export function zonedToUtc(date: string, time: string, zone: string): IsoInstant {
  const wall = Date.parse(`${date}T${time}Z`);
  if (Number.isNaN(wall)) throw new Error(`Not a time: ${date} ${time}`);
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  });
  const offsetAt = (instant: number) => {
    const p = Object.fromEntries(format.formatToParts(instant).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - instant;
  };
  // The offsets half a day either side cover any clock change near this time.
  const candidates = [offsetAt(wall - 43_200_000), offsetAt(wall + 43_200_000)].map((o) => wall - o);
  const exact = candidates.find((c) => c + offsetAt(c) === wall);
  return new Date(exact ?? candidates[0]!).toISOString().replace(".000Z", "Z");
}
