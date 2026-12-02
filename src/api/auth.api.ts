import { apiClient } from './client';
import type { CanonicalRoleName } from '../types/enterprise';

export interface AuthUser {
  id: string;
  uid: string;
  email: string;
  fullName: string;
  department: string;
  jobTitle: string;
  avatarUrl: string | null;
  authProvider: string;
  isActive: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthOrganization {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
}

export interface AuthRole {
  id: string;
  name: CanonicalRoleName;
  displayName: string;
  hierarchyLevel: number;
}

export interface AuthContextPayload {
  user: AuthUser;
  organization: AuthOrganization;
  role: AuthRole;
  permissions: string[];
  authMethod?: 'jwt' | 'firebase';
}

export interface TokenBundle {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

export interface AuthSessionResponse extends AuthContextPayload {
  tokens: TokenBundle;
}

export interface RoleDefinitionResponse {
  id: string;
  name: CanonicalRoleName;
  displayName: string;
  description: string;
  hierarchyLevel: number;
  permissions: string[];
}

export interface OrganizationMember {
  id: string;
  email: string;
  fullName: string;
  department: string;
  jobTitle: string;
  authProvider: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  role: {
    name: CanonicalRoleName;
    displayName: string;
    hierarchyLevel: number;
  };
}

export interface TeamInvitationItem {
  id: string;
  email: string;
  roleName: CanonicalRoleName;
  department: string;
  jobTitle: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  invitedByName: string;
}

export interface InvitationPreview {
  email: string;
  organizationName: string;
  organizationSlug: string;
  roleName: CanonicalRoleName;
  roleDisplayName: string;
  department: string;
  jobTitle: string;
  expiresAt: string;
}

export async function registerAccountApi(payload: {
  email: string;
  password: string;
  fullName: string;
  organizationName?: string;
  organizationSlug?: string;
  department?: string;
  jobTitle?: string;
  inviteToken?: string;
}): Promise<AuthSessionResponse> {
  const { data } = await apiClient.post<AuthSessionResponse>('/auth/register', payload);
  return data;
}

export async function loginAccountApi(payload: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const { data } = await apiClient.post<AuthSessionResponse>('/auth/login', payload);
  return data;
}

export async function syncFirebaseSessionApi(
  idToken: string,
  payload?: { organizationName?: string; organizationSlug?: string; inviteToken?: string },
): Promise<AuthContextPayload> {
  const { data } = await apiClient.post<AuthContextPayload>('/auth/firebase', payload ?? {}, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  return { ...data, authMethod: 'firebase' };
}

export async function refreshSessionApi(refreshToken: string): Promise<AuthSessionResponse> {
  const { data } = await apiClient.post<AuthSessionResponse>('/auth/refresh', {
    refreshToken,
  });
  return data;
}

export async function logoutAccountApi(): Promise<void> {
  await apiClient.post('/auth/logout');
}

export async function fetchCurrentUserApi(): Promise<AuthContextPayload> {
  const { data } = await apiClient.get<AuthContextPayload>('/auth/me');
  return data;
}

export async function updateProfileApi(payload: {
  fullName?: string;
  department?: string;
  jobTitle?: string;
}): Promise<AuthContextPayload> {
  const { data } = await apiClient.put<AuthContextPayload>('/auth/me', payload);
  return data;
}

export async function changePasswordApi(payload: {
  currentPassword?: string;
  newPassword: string;
}): Promise<{ message: string }> {
  const { data } = await apiClient.post<{ message: string }>('/auth/change-password', payload);
  return data;
}

export async function requestPasswordResetApi(email: string): Promise<{ message: string }> {
  const { data } = await apiClient.post<{ message: string }>('/auth/forgot-password', { email });
  return data;
}

export async function completePasswordResetApi(payload: {
  token: string;
  newPassword: string;
}): Promise<{ message: string }> {
  const { data } = await apiClient.post<{ message: string }>('/auth/reset-password', payload);
  return data;
}

export async function fetchRolesApi(): Promise<RoleDefinitionResponse[]> {
  const { data } = await apiClient.get<{ roles: RoleDefinitionResponse[] }>('/auth/roles');
  return data.roles;
}

export async function fetchOrganizationMembersApi(): Promise<OrganizationMember[]> {
  const { data } = await apiClient.get<{ members: OrganizationMember[] }>(
    '/auth/organization/members',
  );
  return data.members;
}

export async function updateMemberRoleApi(
  userId: string,
  roleName: CanonicalRoleName,
): Promise<AuthContextPayload> {
  const { data } = await apiClient.patch<{ member: AuthContextPayload }>(
    `/auth/organization/members/${userId}/role`,
    { roleName },
  );
  return data.member;
}

export async function previewInvitationApi(token: string): Promise<InvitationPreview> {
  const { data } = await apiClient.get<{ invitation: InvitationPreview }>(
    '/auth/invitations/preview',
    { params: { token } },
  );
  return data.invitation;
}

export async function fetchInvitationsApi(): Promise<TeamInvitationItem[]> {
  const { data } = await apiClient.get<{ invitations: TeamInvitationItem[] }>('/auth/invitations');
  return data.invitations;
}

export async function createInvitationApi(payload: {
  email: string;
  roleName: CanonicalRoleName;
  department?: string;
  jobTitle?: string;
}): Promise<{
  invitation: TeamInvitationItem;
  inviteUrl: string;
  deliveryStatus: 'webhook_sent' | 'link_only';
}> {
  const { data } = await apiClient.post('/auth/invitations', payload);
  return data;
}

export async function revokeInvitationApi(invitationId: string): Promise<void> {
  await apiClient.delete(`/auth/invitations/${invitationId}`);
}
