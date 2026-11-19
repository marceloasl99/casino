import { AuthService } from './modules/auth/auth.service';
import prisma from './utils/db';

async function seed() {
  const username = process.env.MATRIX_SEED_USERNAME;
  const password = process.env.MATRIX_SEED_PASSWORD;
  if (!username || !password || password.length < 12) {
    throw new Error('Set MATRIX_SEED_USERNAME and MATRIX_SEED_PASSWORD (at least 12 characters).');
  }
  await AuthService.register(username, password);
  console.log('Demo account created.');
}

seed().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
