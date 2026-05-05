import { redirect } from "next/navigation";

export const metadata = { title: "Grade a Clip" };

/**
 * Legacy /app/capture → /app/grade with query string preserved for bookmarks.
 */
export default async function CapturePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      value.forEach((piece) => q.append(key, piece));
    } else {
      q.set(key, value);
    }
  }
  const tail = q.toString();
  redirect(tail.length > 0 ? `/app/grade?${tail}` : "/app/grade");
}
