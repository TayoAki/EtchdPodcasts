export const control = "/api/podcasts/control";
export async function api<T>(input: Record<string, unknown> | string): Promise<T> {
  const response = await fetch(typeof input === "string" ? control + input : control,
    typeof input === "string" ? { cache: "no-store" } : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
    });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || "Something went wrong. Please try again.");
  return result as T;
}
export const problem = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";
