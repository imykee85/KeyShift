// On Vercel with DIRECT_URL set, apply the schema, then the extra SQL (audit log trigger). A change that would lose data fails the build instead.
import { execSync } from 'node:child_process';
if (process.env.VERCEL && process.env.DIRECT_URL) {
  console.log('db-push: applying');
  execSync('npx prisma db push --skip-generate', { stdio: 'inherit' });
  execSync('npx prisma db execute --file scripts/db-extra.sql --schema prisma/schema.prisma', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: process.env.DIRECT_URL } });
  console.log('db-push: audit trigger applied');
} else console.log('db-push: skipped (not on Vercel or DIRECT_URL unset)');
