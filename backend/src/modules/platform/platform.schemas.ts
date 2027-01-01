import { z } from 'zod';
import { emailSchema, passwordSchema } from '../auth/auth.schemas.js';

export const platformLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const createBusinessSchema = z.object({
  code: z.string().trim().toLowerCase().min(2).max(40).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, digits and hyphens'),
  name: z.string().trim().min(1).max(160),
  ownerName: z.string().trim().min(1).max(120),
  ownerEmail: emailSchema,
  ownerPassword: passwordSchema,
});

export const businessStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

export const businessIdParamSchema = z.uuid();
