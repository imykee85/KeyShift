// On Vercel, apply the schema, then the extra SQL (audit log trigger). A change that would lose data fails the build instead.
// Vercel's Neon integration names the direct connection DATABASE_URL_UNPOOLED (or POSTGRES_URL_NON_POOLING); DIRECT_URL also works.
import { execSync } from 'node:child_process';
const direct = process.env.DIRECT_URL || process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING;
if (process.env.VERCEL && direct) {
  const env = { ...process.env, DIRECT_URL: direct, DATABASE_URL: process.env.DATABASE_URL || direct };
  console.log('db-push: applying');
  execSync('npx prisma db push --skip-generate', { stdio: 'inherit', env });
  execSync('npx prisma db execute --file scripts/db-extra.sql --schema prisma/schema.prisma', { stdio: 'inherit', env: { ...env, DATABASE_URL: direct } });
  console.log('db-push: audit trigger applied');
} else console.log('db-push: skipped (not on Vercel or no direct database address)');
