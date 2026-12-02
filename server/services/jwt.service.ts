import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

export interface AccessTokenPayload {
  sub: string;
  uid: string;
  orgId: string;
  role: string;
  email: string;
  typ: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  orgId: string;
  jti: string;
  typ: 'refresh';
}

// Ephemeral in-memory fallback secrets when env vars are not explicitly provided.
// Never hardcoded and never persisted to local files.
const EPHEMERAL_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');

function getAccessSecret(): string {
  return process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET
    : EPHEMERAL_ACCESS_SECRET;
}

function getRefreshSecret(): string {
  return process.env.JWT_REFRESH_SECRET && process.env.JWT_REFRESH_SECRET.trim().length >= 16
    ? process.env.JWT_REFRESH_SECRET
    : EPHEMERAL_REFRESH_SECRET;
}

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export function signAccessToken(input: {
  userId: string;
  uid: string;
  organizationId: string;
  roleName: string;
  email: string;
}): string {
  const payload: AccessTokenPayload = {
    sub: input.userId,
    uid: input.uid,
    orgId: input.organizationId,
    role: input.roleName,
    email: input.email,
    typ: 'access',
  };

  return jwt.sign(payload, getAccessSecret(), {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'enterprise-iq',
  });
}

export function signRefreshToken(input: { userId: string; organizationId: string }): string {
  const payload: RefreshTokenPayload = {
    sub: input.userId,
    orgId: input.organizationId,
    jti: crypto.randomUUID(),
    typ: 'refresh',
  };

  return jwt.sign(payload, getRefreshSecret(), {
    algorithm: 'HS256',
    expiresIn: REFRESH_TOKEN_TTL_SECONDS,
    issuer: 'enterprise-iq',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getAccessSecret(), {
      algorithms: ['HS256'],
      issuer: 'enterprise-iq',
    }) as Partial<AccessTokenPayload>;

    if (
      decoded.typ !== 'access' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.orgId !== 'string' ||
      typeof decoded.role !== 'string'
    ) {
      return null;
    }

    return decoded as AccessTokenPayload;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): RefreshTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getRefreshSecret(), {
      algorithms: ['HS256'],
      issuer: 'enterprise-iq',
    }) as Partial<RefreshTokenPayload>;

    if (
      decoded.typ !== 'refresh' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.orgId !== 'string' ||
      typeof decoded.jti !== 'string'
    ) {
      return null;
    }

    return decoded as RefreshTokenPayload;
  } catch {
    return null;
  }
}
