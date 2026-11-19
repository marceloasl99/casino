import { JWT_SECRET } from '../../config/auth';
import { createHash, randomBytes } from 'node:crypto';
import type { User, Wallet } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../../utils/db';

const INITIAL_DEMO_BALANCE = 1000000n; // 10,000.00 MXC (stored in cents)

// Disable the publicly documented seed passwords without changing account records.
const legacySeedLogins = new Set([
  '8f80df0729414c4210c8b077bd116eef6a181c52a1d7aa2ef645b2887e1e9860',
  'a01b31c0b335000cbcb4ed40dbadca36d4f5eec79a65fec3447c0542b2882bec',
  'a61dcc800446db181e9a01c1c1aed62c95f9d5f79c5e85728ba598336773c0ba',
  '0079363043f2fae005f8de3b05e61839afff16aa2e0df3fcf20f4aace9333323',
]);

export interface TokenPayload {
  userId: string;
  username: string;
  role: 'USER' | 'ADMIN';
}

export class AuthService {
  static async register(username: string, password: string): Promise<{ token: string; user: any }> {
    const cleanUsername = username.trim().toLowerCase();
    if (!cleanUsername || cleanUsername.length < 3) {
      throw new Error('Username must be at least 3 characters long');
    }
    if (!password || password.length < 6) {
      throw new Error('Password must be at least 6 characters long');
    }

    const existing = await prisma.user.findUnique({
      where: { username: cleanUsername },
    });
    if (existing) {
      throw new Error('Username already exists in the Matrix');
    }

    const user = await this.createAccount(cleanUsername, password);
    return this.issueSession(user);
  }

  private static async createAccount(username: string, password: string, ethAddress?: string) {
    const passwordHash = await bcrypt.hash(password, 10);

    // Atomic user & wallet & initial grant creation
    return prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          username,
          ethAddress,
          password_hash: passwordHash,
          role: 'USER',
          preferences: {
            theme: 'neon',
            volume: 0.6,
            soundMuted: false,
            reducedMotion: false,
          },
        },
      });

      const wallet = await tx.wallet.create({
        data: {
          userId: newUser.id,
          demoBalance: INITIAL_DEMO_BALANCE,
          realBalance: 0n,
        },
      });

      await tx.creditLedger.create({
        data: {
          userId: newUser.id,
          eventType: 'DEMO_INITIAL_GRANT',
          amountDelta: INITIAL_DEMO_BALANCE,
          balanceBefore: 0n,
          balanceAfter: INITIAL_DEMO_BALANCE,
          mode: 'DEMO',
        },
      });

      return {
        ...newUser,
        wallets: wallet,
      };
    });
  }

  private static issueSession(user: User & { wallets: Wallet | null }) {
    const token = jwt.sign(
      { userId: user.id, username: user.username, role: user.role } as TokenPayload,
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    return {
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        preferences: user.preferences,
        wallets: user.wallets,
      },
    };
  }

  static async login(username: string, password: string): Promise<{ token: string; user: any }> {
    const cleanUsername = username.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { username: cleanUsername },
      include: { wallets: true },
    });

    const credential = createHash('sha256').update(cleanUsername + '\0' + password).digest('hex');
    if (!user || user.ethAddress || legacySeedLogins.has(credential)) {
      throw new Error('Invalid credentials');
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      throw new Error('Invalid credentials');
    }

    return this.issueSession(user);
  }

  static async loginWithVerifiedAddress(ethAddress: string) {
    const findAccount = () => prisma.user.findUnique({
      where: { ethAddress },
      include: { wallets: true },
    });
    let user = await findAccount();
    if (!user) {
      try {
        user = await this.createAccount(
          `wallet_${randomBytes(12).toString('hex')}`,
          randomBytes(32).toString('hex'),
          ethAddress,
        );
      } catch (error) {
        user = await findAccount();
        if (!user) throw error;
      }
    }
    if (user.role !== 'USER') throw new Error('Carteira vinculada a uma conta administrativa.');
    return this.issueSession(user);
  }

  static async getUserProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { wallets: true },
    });
    if (!user) {
      throw new Error('User not found');
    }
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      preferences: user.preferences,
      wallets: user.wallets,
      createdAt: user.createdAt,
    };
  }

  static async updatePreferences(userId: string, preferences: any) {
    const user = await prisma.user.update({
      where: { id: userId },
      data: { preferences },
    });
    return user.preferences;
  }
}
