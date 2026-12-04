export async function api<T = unknown>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method,
    headers:
      body instanceof FormData
        ? undefined
        : { "Content-Type": "application/json" },
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      value.error || `Request failed (${response.status}). Please try again.`,
    );
  return value as T;
}
export function date(value: string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}
export function percent(value: number) {
  return `${Math.round(value > 1 ? value : value * 100)}%`;
}
export function incoming(direction: string) {
  return ["incoming", "in", "credit"].includes(direction.toLowerCase());
}
export function exportUrl(
  type: string,
  format: string,
  options: Record<string, string> = {},
) {
  return `/api/export?${new URLSearchParams({ type, format, ...options })}`;
}
export async function download(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Download failed.");
  }
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  const disposition = response.headers.get("content-disposition") || "";
  const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  link.download = encodedName
    ? decodeURIComponent(encodedName)
    : disposition.match(/filename="?([^";]+)/)?.[1] || "finsight-export";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 500);
}
