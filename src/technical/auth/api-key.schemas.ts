import { z } from 'zod';

export const createApiKeySchema = z.object({
  name: z.string().min(1),
  expiresInDays: z.number().int().min(1).max(3650).optional(),
});

export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;
