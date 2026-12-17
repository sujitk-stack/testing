import crypto from 'node:crypto';

export type ExtensionTokenPurpose = 'job_posting' | 'candidate_capture';

export interface ExtensionTokenClaims {
  sub: string;
  tenantId: string;
  purpose?: ExtensionTokenPurpose;
  jobId: string;
  boardId: string;
  runId: string;
  iat: number;
  exp: number;
  jti: string;
}

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env.EXTENSION_TOKEN_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_DEV_SECRET;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signClaims(claims: ExtensionTokenClaims): { token: string; expiresAt: string } {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', getSigningSecret()).update(`${header}.${payload}`).digest()
  );

  return {
    token: `${header}.${payload}.${signature}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
  };
}

export function issueExtensionToken(params: {
  userEmail: string;
  tenantId: string;
  jobId: string;
  boardId: string;
  runId: string;
  ttlSeconds?: number;
}): { token: string; expiresAt: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 600;
  const claims: ExtensionTokenClaims = {
    sub: params.userEmail,
    tenantId: params.tenantId,
    purpose: 'job_posting',
    jobId: params.jobId,
    boardId: params.boardId,
    runId: params.runId,
    iat: nowSec,
    exp: nowSec + ttl,
    jti: crypto.randomUUID(),
  };

  return signClaims(claims);
}

export function issueCaptureToken(params: {
  userEmail: string;
  tenantId: string;
  ttlSeconds?: number;
}): { token: string; expiresAt: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 900;
  const claims: ExtensionTokenClaims = {
    sub: params.userEmail,
    tenantId: params.tenantId,
    purpose: 'candidate_capture',
    jobId: '*',
    boardId: '*',
    runId: 'capture',
    iat: nowSec,
    exp: nowSec + ttl,
    jti: crypto.randomUUID(),
  };

  return signClaims(claims);
}

export function verifyExtensionToken(
  token: string
): { valid: true; claims: ExtensionTokenClaims } | { valid: false; error: string } {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Missing extension token.' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, error: 'Malformed extension token.' };
  }

  const [header, payload, signature] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getSigningSecret()).update(`${header}.${payload}`).digest()
  );

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, error: 'Invalid token signature.' };
  }

  try {
    const claims = JSON.parse(base64UrlDecode(payload)) as ExtensionTokenClaims;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!claims.exp || claims.exp <= nowSec) {
      return { valid: false, error: 'Extension token has expired.' };
    }
    const purpose: ExtensionTokenPurpose = claims.purpose ?? 'job_posting';
    if (purpose === 'candidate_capture') {
      if (!claims.sub || !claims.tenantId) {
        return { valid: false, error: 'Capture token is missing required identity claims.' };
      }
      return { valid: true, claims: { ...claims, purpose } };
    }
    if (!claims.jobId || !claims.boardId || !claims.runId) {
      return { valid: false, error: 'Token is missing required scope claims.' };
    }
    return { valid: true, claims: { ...claims, purpose } };
  } catch {
    return { valid: false, error: 'Unable to parse extension token payload.' };
  }
}
