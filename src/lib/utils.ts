import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
export function decimals(currency: string) {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}
export function money(amount: number, currency = "EUR") {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(
    amount / 10 ** decimals(currency),
  );
}
export function toMinor(value: string | number, currency = "EUR") {
  const text = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(text))
    throw new Error(
      "Invalid amount; use a decimal point without thousands separators.",
    );
  const places = decimals(currency);
  if ((text.split(".")[1]?.length ?? 0) > places)
    throw new Error("Amount has too many decimal places for this currency.");
  const result = Math.round(Number(text) * 10 ** places);
  if (!Number.isSafeInteger(result) || Math.abs(result) > 2_000_000_000)
    throw new Error("Amount is outside the supported range.");
  return result;
}
