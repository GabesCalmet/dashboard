"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { monthParam } from "@/lib/month-param";

// Year-only navigator for a page whose figures are annual, not monthly
// (see /admin/financial/ferias) — same prev/next shape as MonthNav, but
// stepping a whole year at a time. Still encodes the URL as ?month=
// (December of that year, by convention) rather than a new query param,
// so every existing link into that page (the Financeiro/Gastos boxes, the
// per-teacher page's "Voltar") keeps working unchanged — only the year in
// whatever month string they pass is actually read there.
export function YearNav({ basePath, year }: { basePath: string; year: number }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="icon" asChild>
        <Link href={`${basePath}?month=${monthParam(year - 1, 11)}`}>
          <ChevronLeft className="size-4" />
        </Link>
      </Button>
      <span className="min-w-20 text-center text-sm font-medium">{year}</span>
      <Button variant="outline" size="icon" asChild>
        <Link href={`${basePath}?month=${monthParam(year + 1, 11)}`}>
          <ChevronRight className="size-4" />
        </Link>
      </Button>
    </div>
  );
}
