"use client";

import { useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  formatCurrency,
  formatCalendarDate,
  formatCalendarMonthYear,
  bankAccountLabel,
} from "@/lib/labels";
import { PaymentStatusSelect } from "@/components/financial/payment-status-select";
import { stripTeacherWord } from "@/lib/teacher-order";
import type { PaymentStatus, BankAccount } from "@prisma/client";

type Row = {
  id: string;
  studentId: string;
  payerName: string | null;
  amount: number;
  dueDate: Date;
  daysUntilDue: number;
  referenceMonth: Date;
  studentName: string;
  teacherName: string | null;
  bankAccount: BankAccount;
  status: PaymentStatus;
};

export function dueInLabel(days: number) {
  if (days === 0) return "Vence hoje";
  if (days === 1) return "Vence amanhã";
  return `Vence em ${days} dias`;
}

export function UpcomingChargesTable({ payments }: { payments: Row[] }) {
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const filtered = q
    ? payments.filter((p) =>
        [p.studentName, p.teacherName ?? "", formatCalendarMonthYear(p.referenceMonth)]
          .join(" ")
          .toLowerCase()
          .includes(q)
      )
    : payments;
  const emptyMessage =
    payments.length === 0 ? "Nenhuma cobrança vencendo nos próximos 5 dias." : "Nenhum resultado para essa pesquisa.";

  return (
    <div className="space-y-3">
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Pesquisar aluno, professor ou mês..."
        className="max-w-xs"
      />

      {/* Mobile: one card per upcoming charge, instead of a 9-column
          table that needed horizontal scrolling to reach Conta/Status. */}
      <div className="space-y-3 md:hidden">
        {filtered.map((p) => (
          <div key={p.id} className="space-y-2 rounded-xl border p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{p.studentName}</p>
                <p className="text-xs text-muted-foreground">
                  Prof. {p.teacherName ? stripTeacherWord(p.teacherName) : "—"}
                </p>
              </div>
              <p className="shrink-0 font-medium">{formatCurrency(p.amount)}</p>
            </div>
            {p.payerName && <p className="text-xs text-muted-foreground">Pagador: {p.payerName}</p>}
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground capitalize">
              <span>{formatCalendarMonthYear(p.referenceMonth)} · {formatCalendarDate(p.dueDate)}</span>
              <Badge variant="warning">{dueInLabel(p.daysUntilDue)}</Badge>
              <span>{bankAccountLabel[p.bankAccount]}</span>
            </div>
            <PaymentStatusSelect
              studentId={p.studentId}
              payerName={p.payerName}
              status={p.status}
              paidAt={null}
              referenceMonth={p.referenceMonth}
            />
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="py-10 text-center text-muted-foreground">{emptyMessage}</p>
        )}
      </div>

      {/* Desktop/tablet: the full table, unchanged. */}
      <div className="hidden overflow-hidden rounded-xl border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mês de referência</TableHead>
              <TableHead>Aluno</TableHead>
              <TableHead>Professor</TableHead>
              <TableHead>Pagador</TableHead>
              <TableHead>Valor</TableHead>
              <TableHead>Vencimento</TableHead>
              <TableHead>Conta</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="capitalize">{formatCalendarMonthYear(p.referenceMonth)}</TableCell>
                <TableCell>{p.studentName}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {p.teacherName ? stripTeacherWord(p.teacherName) : "—"}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {p.payerName ?? p.studentName}
                </TableCell>
                <TableCell>{formatCurrency(p.amount)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    {formatCalendarDate(p.dueDate)}
                    <Badge variant="warning">{dueInLabel(p.daysUntilDue)}</Badge>
                  </div>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {bankAccountLabel[p.bankAccount]}
                </TableCell>
                <TableCell>
                  <PaymentStatusSelect
                    studentId={p.studentId}
                    payerName={p.payerName}
                    status={p.status}
                    paidAt={null}
                    referenceMonth={p.referenceMonth}
                  />
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
