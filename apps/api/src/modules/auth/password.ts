/**
 * Password hashing (PLAN.md §14.1). argon2id via prebuilt binaries —
 * no native toolchain needed. Only standard parameters; no hand-rolled crypto.
 */
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";

export async function hashPassword(password: string): Promise<string> {
  return argonHash(password);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argonVerify(hash, password);
  } catch {
    return false;
  }
}
