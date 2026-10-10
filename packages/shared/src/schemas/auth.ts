import { z } from 'zod';

export const loginRequestSchema = z.object({
  username: z.string().min(1, 'Username is required').max(50),
  password: z.string().min(1, 'Password is required'),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const userProfileSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  fullName: z.string(),
  email: z.string().nullable().optional(),
  isActive: z.boolean(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
});

export type UserProfile = z.infer<typeof userProfileSchema>;

export const loginResponseSchema = z.object({
  success: z.literal(true),
  token: z.string(),
  user: userProfileSchema,
});

export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const unlockRequestSchema = z.object({
  password: z.string().min(1, 'Password is required to unlock'),
});

export type UnlockRequest = z.infer<typeof unlockRequestSchema>;

export const createUserSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, and hyphens'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(1, 'Full name is required').max(150),
  email: z.string().email('Invalid email address').optional().or(z.literal('')),
  roleCodes: z.array(z.string()).min(1, 'At least one role must be assigned'),
});

export type CreateUserRequest = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  fullName: z.string().min(1).max(150).optional(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).optional(),
  roleCodes: z.array(z.string()).min(1).optional(),
});

export type UpdateUserRequest = z.infer<typeof updateUserSchema>;
