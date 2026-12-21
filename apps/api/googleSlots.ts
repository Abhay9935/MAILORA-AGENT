import { z } from "zod";
export const availability = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start: z.iso.time({ precision: -1 }),
    end: z.iso.time({ precision: -1 }),
  })
  .refine((v) => v.end > v.start);
export type Availability = z.infer<typeof availability>;
export const initialHours: Availability = {
  days: [1, 2, 3, 4, 5],
  start: "09:00",
  end: "17:00",
};
