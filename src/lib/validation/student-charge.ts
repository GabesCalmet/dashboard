import { z } from "zod";

// An optional override amount — "" (an untouched-but-rendered input) and
// undefined (field absent, e.g. frequency is ONE_TIME so it's not even
// rendered) both mean "no override, use the normal amount." 0 IS a valid
// override here (unlike the plain `amount` field below) — it's how an
// "isento" month (e.g. free January after a full-price December) is
// expressed, so it must survive as 0, not get treated as blank.
const optionalAmount = z.preprocess(
  (v) => (v === "" || v === undefined ? undefined : v),
  z.coerce.number().min(0, "Valor inválido").optional()
);

// Mirrors expenseFormSchema — see src/lib/validation/expense.ts. The one
// addition is payerName, since one student cadastro can have several
// concurrent charges (the student's own, a group member's, a third
// party's), told apart by who they're billed to. decemberAmount/
// januaryAmount are RECURRING-only per-month overrides (e.g. a half-price
// December/January promo) — see getChargeSlotsForMonth.
export const studentChargeFormSchema = z
  .object({
    studentId: z.string().min(1),
    payerName: z.string().optional(),
    description: z.string().optional(),
    amount: z.coerce.number().min(0.01, "Valor inválido"),
    frequency: z.enum(["ONE_TIME", "RECURRING"]),
    date: z.string().min(1, "Informe a data"),
    dueDay: z.coerce.number().int().min(1).max(31).optional(),
    endDate: z.string().optional(),
    decemberAmount: optionalAmount,
    januaryAmount: optionalAmount,
    bankAccount: z.enum(["GABES", "JOE", "ASAAS"]).default("JOE"),
    // Purely a classification tag — no selection is a valid "uncategorized"
    // state, so an empty string (nothing picked) is treated the same as
    // the field being absent.
    category: z.preprocess(
      (v) => (v === "" || v === "NONE" ? undefined : v),
      z.enum(["STANDARD", "BRONZE", "SILVER", "GOLD", "PREMIUM"]).optional()
    ),
  })
  .refine((data) => data.frequency !== "RECURRING" || data.dueDay, {
    message: "Informe o dia de vencimento para cobranças recorrentes",
    path: ["dueDay"],
  });

export type StudentChargeFormValues = z.infer<typeof studentChargeFormSchema>;
