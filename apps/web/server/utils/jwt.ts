import { SignJWT, jwtVerify } from 'jose';

/**
 * jose, not jsonwebtoken — Web Crypto based, so it runs unchanged on Cloudflare Workers
 * later instead of depending on nodejs_compat the way server/utils/password.ts and
 * server/utils/db.ts do.
 */

export interface AccessTokenPayload {
  sub: string; // user id
  email: string;
  name: string | null;
  workspaceId: string;
  workspaceName: string;
  emailVerified: boolean;
}

let cachedSecret: Uint8Array | null = null;

function secretKey(): Uint8Array {
  if (cachedSecret) return cachedSecret;
  const secret = useRuntimeConfig().jwtSecret;
  if (!secret) {
    throw new Error('JWT_SECRET is not set — see .env.example');
  }
  cachedSecret = new TextEncoder().encode(secret);
  return cachedSecret;
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(secretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, secretKey());
  return payload as unknown as AccessTokenPayload;
}
