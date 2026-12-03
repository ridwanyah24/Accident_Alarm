import { Request, Response, NextFunction } from 'express';
import { AccountStatus, UserRole } from '@accident-alarm/api-contracts';
import { authService } from './auth.service';
import { getDbStore } from '../db';
import { UnauthorizedError, ForbiddenError } from '../common/errors';

type SessionUser = NonNullable<Request['user']>;

function bearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.substring(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Verifies the JWT and re-checks it against the stored account, so that suspension,
 * logout (token version bump) and role/agency changes take effect immediately instead
 * of when the token expires. Role and agency always come from the database, not the token.
 */
async function resolveSessionUser(token: string): Promise<SessionUser> {
  const payload = authService.verifyToken(token);
  const user = await getDbStore().findUserById(payload.userId);

  if (!user || payload.tv !== user.tokenVersion) {
    throw new UnauthorizedError('Your session has ended. Please sign in again.');
  }
  if (user.accountStatus !== AccountStatus.ACTIVE) {
    throw new UnauthorizedError('Your account is not active. Please contact your system administrator.');
  }

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    fullName: user.fullName,
    agencyId: user.agencyId
  };
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = bearerToken(req);
  if (!token) {
    next(new UnauthorizedError('Authentication token is required.'));
    return;
  }

  try {
    req.user = await resolveSessionUser(token);
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required.'));
      return;
    }

    if (!roles.includes(req.user.role as UserRole)) {
      next(new ForbiddenError(`Access restricted to roles: [${roles.join(', ')}]. Your role is ${req.user.role}.`));
      return;
    }

    next();
  };
}

export async function optionalAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = bearerToken(req);
  if (token) {
    try {
      req.user = await resolveSessionUser(token);
    } catch {
      // Invalid, revoked or inactive session: continue as a guest.
    }
  }
  next();
}

/**
 * Signature-only check used to pick a rate-limit bucket before routing. It deliberately
 * skips the database: a revoked token still gets rejected by authenticate() afterwards,
 * it just spends from that user's staff budget rather than the shared IP budget.
 */
export function peekTokenUserId(req: Request): string | null {
  const token = bearerToken(req);
  if (!token) return null;
  try {
    return authService.verifyToken(token).userId;
  } catch {
    return null;
  }
}
