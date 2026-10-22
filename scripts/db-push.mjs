// On Vercel with DIRECT_URL set, apply the schema before building. A change that would lose data fails the build instead.
import { execSync } from 'node:child_process';
if (process.env.VERCEL && process.env.DIRECT_URL) {
  console.log('db-push: applying');
  execSync('npx prisma db push --skip-generate', { stdio: 'inherit' });
} else console.log('db-push: skipped (not on Vercel or DIRECT_URL unset)');
