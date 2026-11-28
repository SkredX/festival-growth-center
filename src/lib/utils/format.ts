export const inr = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
export const pct = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? "—" : `${(n * 100).toFixed(d)}%`);
export const int = (n: number | null | undefined) => (n === null || n === undefined ? "—" : new Intl.NumberFormat("en-IN").format(Math.round(n)));
export const dateLabel = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const SOURCE_LABEL: Record<string, string> = {
  historical_actual: "Historical actual", planning_assumption: "Planning assumption",
  user_created: "User created", simulated_scenario: "Simulated scenario",
};
