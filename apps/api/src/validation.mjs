import { z } from 'zod';

export const weight = z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,3})?$/, 'Use exact grams with at most 3 decimals');
export const purity = z.string().regex(/^(?:[1-9][0-9]{0,2}|1000)(?:\.[0-9])?$/, 'Use purity per mille, e.g. 916.0 or 999.9')
  .refine(v => toTenths(v) <= 10000n, 'Purity cannot exceed 1000.0');

export function toMillis(input) {
  if (!/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,3})?$/.test(input)) throw new Error('Invalid exact weight');
  const [whole, fraction=''] = input.split('.');
  return BigInt(whole)*1000n + BigInt((fraction+'000').slice(0,3));
}
export function toTenths(input) {
  if (!/^[0-9]{1,4}(?:\.[0-9])?$/.test(input)) throw new Error('Invalid purity');
  const [whole, fraction=''] = input.split('.');
  return BigInt(whole)*10n + BigInt((fraction+'0').slice(0,1));
}
export function validateWeights(data) {
  const gross = toMillis(data.grossWeightG);
  const deduction = toMillis(data.deductionWeightG);
  if (gross <= 0n || deduction > gross) throw new Error('Gross weight must be positive and at least the deduction weight');
  if (toTenths(data.purityPermille) === 0n || toTenths(data.purityPermille) > 10000n) throw new Error('Invalid purity');
}
export const receiveSchema = z.strictObject({
  tagCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._\/-]{1,63}$/),
  description: z.string().trim().min(2).max(200),
  category: z.string().trim().min(2).max(64),
  metal: z.enum(['GOLD','SILVER','PLATINUM']),
  purityPermille: purity,
  grossWeightG: weight,
  deductionWeightG: weight,
  location: z.string().trim().min(2).max(120)
});
export const relocateSchema = z.strictObject({
  expectedVersion: z.number().int().positive(),
  location: z.string().trim().min(2).max(120),
  note: z.string().trim().min(4).max(300)
});
export const loginSchema = z.strictObject({
  email: z.email().max(254).transform(v => v.trim().toLowerCase()),
  password: z.string().min(1).max(1024),
  // A user with multiple current memberships MUST select the business
  // explicitly. Never silently choose the first organisation.
  organisationId: z.uuid().optional()
});

export const voidSchema = z.strictObject({
  expectedVersion:z.number().int().positive(),
  reason:z.string().trim().min(12).max(300)
});
