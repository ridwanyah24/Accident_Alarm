-- Session revocation: JWTs carry the user's token version and are rejected once it changes.
ALTER TABLE "users" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 0;
