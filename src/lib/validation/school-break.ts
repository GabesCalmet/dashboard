import { z } from "zod";

export const schoolBreakFormSchema = z
  .object({
    startDate: z.string().min(1, "Informe a data de início"),
    endDate: z.string().min(1, "Informe a data de volta"),
    label: z.string().optional(),
  })
  .refine((data) => new Date(data.startDate) <= new Date(data.endDate), {
    message: "A data de início deve ser antes (ou igual) à data de volta",
    path: ["endDate"],
  });
