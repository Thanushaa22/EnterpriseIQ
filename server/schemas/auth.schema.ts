import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().trim().email('Please provide a valid work email address').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  organizationName: z.string().trim().min(2).max(120).optional(),
  organizationSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Organization code may only contain lowercase letters, numbers, and hyphens')
    .min(2)
    .max(64)
    .optional(),
  department: z.string().trim().min(1).max(80).optional(),
  jobTitle: z.string().trim().min(1).max(80).optional(),
  inviteToken: z.string().trim().min(16).max(200).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16, 'Refresh token is required'),
});

export const firebaseSyncSchema = z.object({
  organizationName: z.string().trim().min(2).max(120).optional(),
  organizationSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/)
    .min(2)
    .max(64)
    .optional(),
  inviteToken: z.string().trim().min(16).max(200).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address'),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(16, 'Reset token is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
  department: z.string().trim().min(1).max(80).optional(),
  jobTitle: z.string().trim().min(1).max(80).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128),
});

export const updateMemberRoleSchema = z.object({
  roleName: z.enum(['super_admin', 'org_admin', 'manager', 'employee']),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().email('Please provide a valid work email address').max(254),
  roleName: z.enum(['super_admin', 'org_admin', 'manager', 'employee']).default('employee'),
  department: z.string().trim().min(1).max(80).optional(),
  jobTitle: z.string().trim().min(1).max(80).optional(),
});
