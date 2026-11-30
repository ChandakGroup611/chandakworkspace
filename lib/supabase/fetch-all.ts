// The Supabase API returns at most 1,000 rows per request. Reads that need every row
// (registers, matrices, trackers) page through with .range() so nothing is silently cut off.
const PAGE_SIZE = 1000;
const MAX_ROWS = 100_000;

type RangeQuery<T> = {
  range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>;
};

/**
 * Runs the query page by page and returns every row. Pass a function that builds a fresh
 * query each time, for example `() => supabaseAdmin.from("x").select("*").order("id")`.
 * Order by a unique column so pages don't overlap.
 */
export async function fetchAllRows<T = any>(build: () => RangeQuery<T>): Promise<{ data: T[]; error: any }> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data, error } = await build().range(from, from + PAGE_SIZE - 1);
    if (error) return { data: rows, error };
    const page = data || [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return { data: rows, error: null };
}
