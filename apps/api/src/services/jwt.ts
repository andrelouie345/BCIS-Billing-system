import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface JwtTokenPayload {
  userId: string;
  username: string;
  sessionId: string;
}

export function signJwtToken(payload: JwtTokenPayload, expiresInSeconds = 28800): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: expiresInSeconds,
  });
}

export function verifyJwtToken(token: string): JwtTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtTokenPayload;
    return decoded;
  } catch (err) {
    return null;
  }
}
