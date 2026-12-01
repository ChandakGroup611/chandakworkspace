import "./budget.css";

export const metadata = { title: "Budget · Chandak Workspace" };

export default function BudgetLayout({ children }: { children: React.ReactNode }) {
  return <div className="budget-app">{children}</div>;
}
