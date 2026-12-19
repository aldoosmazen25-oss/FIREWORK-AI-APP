import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { hasConfiguredGeminiKey } from './gemini-service.ts';
import { recordAlert, recordLog } from './ops.ts';

const ADMIN_EMAIL = 'aldoosmazen25@gmail.com';

export function isVerifiedAdminToken(user?: AuthRequest['user']): boolean {
  if (!user) return false;
  if (user.admin === true || user.role === 'admin') return true;
  return (
    typeof user.email === 'string' &&
    user.email.toLowerCase() === ADMIN_EMAIL &&
    user.email_verified === true
  );
}

export type AppRole = 'guest' | 'user' | 'admin';

export type Permission =
  | 'workspace:read'
  | 'projects:write'
  | 'tasks:write'
  | 'messages:write'
  | 'lens:invoke'
  | 'billing:manage'
  | 'admin:read'
  | 'admin:write'
  | 'ops:backup'
  | 'ops:alerts'
  | 'email:send';

const ROLE_PERMISSIONS: Record<AppRole, ReadonlySet<Permission>> = {
  guest: new Set<Permission>([]),
  user: new Set<Permission>([
    'workspace:read',
    'projects:write',
    'tasks:write',
    'messages:write',
    'lens:invoke',
    'billing:manage',
  ]),
  admin: new Set<Permission>([
    'workspace:read',
    'projects:write',
    'tasks:write',
    'messages:write',
    'lens:invoke',
    'billing:manage',
    'admin:read',
    'admin:write',
    'ops:backup',
    'ops:alerts',
    'email:send',
  ]),
};

export function hasPermission(role: AppRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function parsePositiveInt(raw: unknown): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

/**
 * Validates external URLs (attachments, portfolio links, redirects)
 * blocking javascript:, data:, vbscript:, and private/loopback SSRF addresses.
 */
export function sanitizeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    // Block embedded credentials in URLs (e.g., https://user:pass@host)
    if (parsed.username || parsed.password) {
      return null;
    }
    const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !rawHost ||
      rawHost === 'localhost' ||
      rawHost.endsWith('.localhost') ||
      rawHost.endsWith('.local') ||
      rawHost.endsWith('.internal') ||
      rawHost === 'metadata.google.internal' ||
      rawHost === '::' ||
      rawHost === '::1' ||
      rawHost === '0:0:0:0:0:0:0:1' ||
      rawHost.startsWith('fc') ||
      rawHost.startsWith('fd') ||
      rawHost.startsWith('fe8') ||
      rawHost.startsWith('fe9') ||
      rawHost.startsWith('fea') ||
      rawHost.startsWith('feb') ||
      rawHost.startsWith('::ffff:')
    ) {
      return null;
    }
    // Block non-standard numeric IPv4 encodings (decimal, hex, octal, short forms like 127.1)
    if (/^(0x[0-9a-f]+|\d+)$/.test(rawHost) || /^[\d.]+$/.test(rawHost)) {
      const octets = rawHost.split('.');
      if (octets.length !== 4 || octets.some((o) => !/^(0|[1-9]\d*)$/.test(o))) {
        return null;
      }
      const [a, b] = octets.map(Number);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127) ||
        a >= 224
      ) {
        return null;
      }
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Server-side secrets inventory — strictly inspects process.env outside the browser
 * and NEVER returns actual secret values.
 */
export interface SecretStatusItem {
  key: string;
  category: 'ai' | 'database' | 'payments' | 'email' | 'hosting';
  configured: boolean;
  serverOnly: true;
}

function isSecretConfigured(name: string, placeholder?: string): boolean {
  const value = (process.env[name] || '').trim();
  if (!value) return false;
  if (placeholder && value === placeholder) return false;
  return true;
}

export function getServerSecretInventory(): SecretStatusItem[] {
  return [
    { key: 'GEMINI_API_KEY', category: 'ai', configured: hasConfiguredGeminiKey(), serverOnly: true },
    { key: 'SQL_HOST', category: 'database', configured: isSecretConfigured('SQL_HOST'), serverOnly: true },
    { key: 'SQL_USER', category: 'database', configured: isSecretConfigured('SQL_USER'), serverOnly: true },
    { key: 'SQL_PASSWORD', category: 'database', configured: isSecretConfigured('SQL_PASSWORD'), serverOnly: true },
    { key: 'STRIPE_SECRET_KEY', category: 'payments', configured: isSecretConfigured('STRIPE_SECRET_KEY', 'sk_test_...'), serverOnly: true },
    { key: 'STRIPE_WEBHOOK_SECRET', category: 'payments', configured: isSecretConfigured('STRIPE_WEBHOOK_SECRET', 'whsec_...'), serverOnly: true },
    { key: 'RESEND_API_KEY', category: 'email', configured: isSecretConfigured('RESEND_API_KEY', 're_...'), serverOnly: true },
    { key: 'EMAIL_FROM', category: 'email', configured: isSecretConfigured('EMAIL_FROM'), serverOnly: true },
    { key: 'APP_URL', category: 'hosting', configured: isSecretConfigured('APP_URL', 'MY_APP_URL'), serverOnly: true },
  ];
}

/**
 * HTTPS, Domain & Security Headers middleware.
 * Note: Intentionally omits X-Frame-Options so AI Studio preview iframe embedding remains functional.
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  res.setHeader('X-DNS-Prefetch-Control', 'off');

  const forwardedProto = req.headers['x-forwarded-proto'];
  if (req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }

  return next();
}

/**
 * Strict CORS allowlist middleware for /api/* routes (never wildcard '*' on authenticated APIs).
 */
export function apiCorsMiddleware(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (!origin) return next();

  const allowedOrigins = new Set<string>();
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of extraOrigins) {
    allowedOrigins.add(item);
  }

  const rawHostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const host = Array.isArray(rawHostHeader) ? rawHostHeader[0] : rawHostHeader;
  if (typeof host === 'string' && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host)) {
    allowedOrigins.add(`https://${host}`);
    allowedOrigins.add(`http://${host}`);
  }

  if (allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
}

/**
 * Memory-safe tiered rate limiter with standard X-RateLimit-* headers and automatic pruning.
 */
interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets.entries()) {
    if (now > bucket.resetAt) {
      rateBuckets.delete(key);
    }
  }
}, 60_000);
cleanupInterval.unref();

export function createRateLimiter(options: {
  name: string;
  maxRequests: number;
  windowMs: number;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const uid = (req as AuthRequest).user?.uid;
    const ip = req.ip || req.socket.remoteAddress || 'anon';
    const key = `${options.name}:${uid || ip}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);

    if (!bucket || now > bucket.resetAt) {
      if (rateBuckets.size >= 10_000) {
        const oldestKey = rateBuckets.keys().next().value;
        if (oldestKey !== undefined) {
          rateBuckets.delete(oldestKey);
        }
      }
      bucket = { count: 1, resetAt: now + options.windowMs };
      rateBuckets.set(key, bucket);
    } else {
      bucket.count += 1;
    }

    const remaining = Math.max(0, options.maxRequests - bucket.count);
    const resetSec = Math.ceil((bucket.resetAt - now) / 1000);

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, resetSec)));
      recordLog({
        level: 'warn',
        category: 'security',
        message: `Rate limit exceeded on ${options.name}`,
        path: req.path,
        statusCode: 429,
      });
      recordAlert({
        severity: 'warning',
        source: 'rate-limiter',
        title: `Rate limit triggered (${options.name})`,
        detail: `Client hit ${options.maxRequests} req/${Math.round(options.windowMs / 1000)}s cap on ${req.path}.`,
      });
      return res.status(429).json({
        error: 'Request limit reached. Please wait a moment before retrying.',
        retryAfterSeconds: Math.max(1, resetSec),
      });
    }

    return next();
  };
}

/**
 * RBAC permission middleware — verifies authenticated role using verified Firebase Auth claims,
 * aligned with Firestore security rules.
 */
export function requirePermission(permission: Permission) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user?.uid) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const role: AppRole = isVerifiedAdminToken(req.user) ? 'admin' : 'user';
    if (!hasPermission(role, permission)) {
      recordLog({
        level: 'warn',
        category: 'auth',
        message: `Permission denied (${permission}) for role ${role}`,
        path: req.path,
        statusCode: 403,
      });
      return res.status(403).json({
        error: `Insufficient permissions. Required capability: ${permission}.`,
      });
    }
    return next();
  };
}
