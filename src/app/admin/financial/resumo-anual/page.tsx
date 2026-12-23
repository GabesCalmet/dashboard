import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MonthNav } from "@/components/financial/month-nav";
import { getFinancialSummary } from "@/server/queries/financial";
import { parseMonthParam } from "@/lib/month-param";
import { formatCurrency } from "@/lib/labels";

// Drill-down for the Financeiro page's own Receita bruta (ano)/Gastos
// (ano)/Lucro (ano) cards — same three figures, broken down month by
// month (January through whichever month is being viewed) instead of
// just the one YTD total each card shows.
export default async function AdminFinancialResumoAnualPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month: monthParamValue } = await searchParams;
  const { year, month } = parseMonthParam(monthParamValue);
  const data = await getFinancialSummary(year, month);

  return (
    <div>
      <Link
        href="/admin/financial"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Voltar para Financeiro
      </Link>

      <PageHeader
        title="Resumo anual"
        description="Receita, gastos e lucro mês a mês, de janeiro até o mês visualizado."
      />

      <div className="mb-4">
        <MonthNav basePath="/admin/financial/resumo-anual" year={year} month={month} />
      </div>

      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader className="bg-secondary">
            <TableRow className="hover:bg-secondary">
              <TableHead className="text-base font-bold text-secondary-foreground">Mês</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Receita</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Gastos</TableHead>
              <TableHead className="text-base font-bold text-secondary-foreground">Lucro</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.yearlyChart.map((m, i) => (
              <TableRow key={i}>
                <TableCell className="capitalize">{m.month}</TableCell>
                <TableCell>{formatCurrency(m.receita)}</TableCell>
                <TableCell>{formatCurrency(m.gasto)}</TableCell>
                <TableCell>{formatCurrency(m.lucro)}</TableCell>
              </TableRow>
            ))}
            {/* Férias and Bônus de parceiros are both annual bills, not
                apportioned into any single month (see the Gastos page's
                own boxes for each) — shown as their own lines here so
                Gastos/Lucro's totals below still reconcile exactly with
                the Gastos (ano)/Lucro (ano) cards that link to this page. */}
            <TableRow>
              <TableCell className="text-muted-foreground">Férias (provisão anual)</TableCell>
              <TableCell>{formatCurrency(0)}</TableCell>
              <TableCell>{formatCurrency(data.feriasAnnualRealizado)}</TableCell>
              <TableCell>{formatCurrency(-data.feriasAnnualRealizado)}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="text-muted-foreground">Bônus de parceiros (anual)</TableCell>
              <TableCell>{formatCurrency(0)}</TableCell>
              <TableCell>{formatCurrency(data.partnerBonusAnnualPaid)}</TableCell>
              <TableCell>{formatCurrency(-data.partnerBonusAnnualPaid)}</TableCell>
            </TableRow>
          </TableBody>
          <TableFooter className="bg-secondary">
            <TableRow className="hover:bg-secondary">
              <TableCell className="text-base font-bold text-secondary-foreground">Total</TableCell>
              <TableCell className="text-base font-bold text-secondary-foreground">
                {formatCurrency(data.ytdGrossRevenue)}
              </TableCell>
              <TableCell className="text-base font-bold text-secondary-foreground">
                {formatCurrency(data.ytdExpenses)}
              </TableCell>
              <TableCell className="text-base font-bold text-secondary-foreground">
                {formatCurrency(data.ytdProfit)}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}
