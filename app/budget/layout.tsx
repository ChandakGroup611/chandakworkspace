import "./budget.css";
import { NumberGuard } from "./_components/number-guard";

export const metadata = { title: "Budget · Chandak Workspace" };

export default function BudgetLayout({ children }: { children: React.ReactNode }) {
  return <div className="budget-app"><NumberGuard />{children}</div>;
}
