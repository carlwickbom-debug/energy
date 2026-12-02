export const NORDIC_BALTIC_COUNTRIES = [
  "Nordic & Baltic",
  "Sweden",
  "Norway",
  "Denmark",
  "Finland",
  "Iceland",
  "Estonia",
  "Latvia",
  "Lithuania",
] as const;

export function isSupportedCountry(value: string): boolean {
  return NORDIC_BALTIC_COUNTRIES.includes(value as (typeof NORDIC_BALTIC_COUNTRIES)[number]);
}
