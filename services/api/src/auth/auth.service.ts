import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { UserRole, AccountStatus, UserProfile } from '@accident-alarm/api-contracts';
import { config } from '../config';
import { getDbStore } from '../db';
import { UnauthorizedError, ForbiddenError, ConflictError } from '../common/errors';
import { UserRecord } from '../db/store.interface';

export interface TokenPayload {
  userId: string;
  email: string | null;
  role: UserRole;
  fullName: string | null;
  agencyId: string | null;
  /** Must equal the user's current tokenVersion; see revokeUserSessions(). */
  tv: number;
}

export class AuthService {
  async login(email: string, password: string): Promise<{ token: string; user: UserProfile }> {
    const store = getDbStore();
    const user = await store.findUserByEmail(email);

    if (!user || !user.passwordHash) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    if (user.accountStatus === AccountStatus.SUSPENDED) {
      throw new ForbiddenError('Your account has been suspended. Please contact your system administrator.');
    }

    if (user.accountStatus === AccountStatus.DISABLED) {
      throw new ForbiddenError('Your account has been disabled.');
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    // Update last login timestamp
    await store.updateUser(user.id, { lastLoginAt: new Date() });

    return this.issueSession(user);
  }

  /**
   * Self-service registration for members of the public. Always creates a REPORTER
   * account; staff roles can only be granted through the admin invitation flow.
   */
  async register(input: { fullName: string; email: string; phone: string; password: string }): Promise<{ token: string; user: UserProfile }> {
    const store = getDbStore();
    const email = input.email.toLowerCase().trim();
    if (await store.findUserByEmail(email)) {
      throw new ConflictError('An account with this email address already exists.');
    }

    const user = await store.createUser({
      fullName: input.fullName.trim(),
      email,
      phone: input.phone,
      passwordHash: await this.hashPassword(input.password),
      role: UserRole.REPORTER,
      accountStatus: AccountStatus.ACTIVE,
      agencyId: null
    });

    await store.createAuditLog({
      actorUserId: user.id,
      action: 'REPORTER_REGISTERED',
      entityType: 'USER',
      entityId: user.id,
      ipAddress: null,
      metadata: null
    });

    return this.issueSession(await store.updateUser(user.id, { lastLoginAt: new Date() }));
  }

  private async issueSession(user: UserRecord): Promise<{ token: string; user: UserProfile }> {
    const store = getDbStore();
    // Fetch agency name if assigned
    let agencyName: string | null = null;
    if (user.agencyId) {
      const agency = await store.findAgencyById(user.agencyId);
      if (agency) {
        agencyName = agency.name;
      }
    }

    const payload: TokenPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      agencyId: user.agencyId,
      tv: user.tokenVersion
    };

    const token = jwt.sign(payload, config.authSecret, {
      algorithm: 'HS256',
      expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn']
    });

    const userProfile: UserProfile = {
      id: user.id,
      fullName: user.fullName || 'Anonymous User',
      email: user.email || '',
      phone: user.phone,
      role: user.role,
      accountStatus: user.accountStatus,
      agencyId: user.agencyId,
      agencyName
    };

    return { token, user: userProfile };
  }

  verifyToken(token: string): TokenPayload {
    try {
      return jwt.verify(token, config.authSecret, { algorithms: ['HS256'] }) as TokenPayload;
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token.');
    }
  }

  async hashPassword(password: string): Promise<string> {
    const salt = await bcrypt.genSalt(10);
    return bcrypt.hash(password, salt);
  }

  hashGuestToken(token: string): string {
    return crypto.createHash('sha256').update(token + config.guestTokenSecret).digest('hex');
  }

  generateGuestToken(): string {
    return crypto.randomBytes(24).toString('hex');
  }

  generateReferenceCode(): string {
    // Generates non-sequential uppercase alphanumeric code, e.g. "RA-7K4M2P"
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // exclude easily confused chars: 0, 1, I, O
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += chars[bytes[i] % chars.length];
    }
    return `RA-${code}`;
  }
}

export const authService = new AuthService();
