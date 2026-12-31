-- Migration 0003: Widen users.two_fa_secret to TEXT for v1 AES-256-GCM envelopes
ALTER TABLE users
  ALTER COLUMN two_fa_secret TYPE TEXT;
