import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from './password.js';

describe('Password Hashing Service (Argon2id)', () => {
  it('hashes and correctly verifies valid passwords', async () => {
    const password = 'SuperSecretPassword123!';
    const hash = await hashPassword(password);

    expect(hash).toBeDefined();
    expect(hash.startsWith('$argon2id$')).toBe(true);

    const isValid = await verifyPassword(hash, password);
    expect(isValid).toBe(true);
  });

  it('rejects incorrect passwords', async () => {
    const password = 'CorrectPassword123';
    const hash = await hashPassword(password);

    const isValid = await verifyPassword(hash, 'WrongPassword456');
    expect(isValid).toBe(false);
  });

  it('throws error when password length is below minimum', async () => {
    await expect(hashPassword('12345')).rejects.toThrow('Password must be at least 6 characters long');
  });
});
