import { z } from "zod";

export const affiliateFormSchema = z.object({
  name: z.string().min(2, "Informe o nome completo"),
  // Contact-only fields — afiliados have no portal login.
  email: z.string().email("Email inválido").optional().or(z.literal("")),
  phone: z.string().optional(),
  pixKey: z.string().optional(),
  // The commission model isn't decided yet — left optional so an
  // affiliate can be cadastrado (and already have students linked) before
  // a percentage is settled. z.coerce.number().optional() would turn a
  // blank field into 0 (Number("") === 0), not "unset" — transformed by
  // hand instead so leaving it blank actually stores null.
  commissionPercent: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? Number(v) : undefined))
    .refine((v) => v === undefined || (v >= 0 && v <= 100), "Comissão deve estar entre 0 e 100"),
  notes: z.string().optional(),
});

export type AffiliateFormValues = z.infer<typeof affiliateFormSchema>;
