import type { NextFunction, Request, Response } from 'express';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// Strips NULL bytes and non-printable ASCII control chars while preserving \t, \n, \r
const CONTROL_CHAR_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 16) return value;

  if (typeof value === 'string') {
    return value.replace(CONTROL_CHAR_REGEX, '');
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }

  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      clean[key] = sanitizeValue(val, depth + 1);
    }
    return clean;
  }

  return value;
}

/**
 * Sanitizes incoming JSON/form bodies and query strings against null-byte injection,
 * control character smuggling, and prototype pollution keys.
 */
export function sanitizeRequestInput(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    for (const [key, val] of Object.entries(req.query)) {
      if (DANGEROUS_KEYS.has(key)) {
        delete (req.query as Record<string, unknown>)[key];
        continue;
      }
      (req.query as Record<string, unknown>)[key] = sanitizeValue(val);
    }
  }
  next();
}
