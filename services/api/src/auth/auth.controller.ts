import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ApiResponse, LoginResponse, UserProfile, isValidPhoneNumber, normalizePhoneNumber } from '@accident-alarm/api-contracts';
import { authService } from './auth.service';
import { authenticate } from './auth.middleware';
import { validateBody, createRateLimiter } from '../common/middleware';
import { config } from '../config';
import { getDbStore } from '../db';
import { NotFoundError } from '../common/errors';

const router = Router();

// Brute-force guard for credential checks (per client IP).
const loginRateLimiter = createRateLimiter({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.maxAuth,
  message: 'Too many sign-in attempts. Please wait before trying again.'
});

const loginSchema = z.object({
  email: z.string().email('A valid email address is required.'),
  password: z.string().min(1, 'Password is required.')
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required.').max(120),
  email: z.string().email('A valid email address is required.'),
  phone: z.string().trim().refine(isValidPhoneNumber, 'Enter a valid phone number in international format, e.g. +2348012345678.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128)
});

// POST /api/v1/auth/register — public self-registration (REPORTER role only).
router.post(
  '/register',
  loginRateLimiter,
  validateBody(registerSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { fullName, email, phone, password } = req.body;
      const result = await authService.register({ fullName, email, phone: normalizePhoneNumber(phone), password });
      const response: ApiResponse<LoginResponse> = { data: result };
      res.status(201).json(response);
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/login',
  loginRateLimiter,
  validateBody(loginSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body;
      const result = await authService.login(email, password);
      
      const response: ApiResponse<LoginResponse> = {
        data: result
      };
      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/v1/auth/logout
// Revokes every session for this account (all devices) by bumping its token version.
router.post(
  '/logout',
  authenticate,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) return;
      const store = getDbStore();
      await store.revokeUserSessions(req.user.id);
      await store.createAuditLog({
        actorUserId: req.user.id,
        action: 'STAFF_LOGGED_OUT',
        entityType: 'USER',
        entityId: req.user.id,
        ipAddress: null,
        metadata: null
      });
      res.status(200).json({ data: { message: 'Logged out successfully.' } });
    } catch (error) {
      next(error);
    }
  }
);

router.get(
  '/me',
  authenticate,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new NotFoundError('User context not found.');
      }

      const store = getDbStore();
      const user = await store.findUserById(req.user.id);
      if (!user) {
        throw new NotFoundError('User profile not found.');
      }

      let agencyName: string | null = null;
      if (user.agencyId) {
        const agency = await store.findAgencyById(user.agencyId);
        if (agency) {
          agencyName = agency.name;
        }
      }

      const userProfile: UserProfile = {
        id: user.id,
        fullName: user.fullName || 'Staff Member',
        email: user.email || '',
        phone: user.phone,
        role: user.role,
        accountStatus: user.accountStatus,
        agencyId: user.agencyId,
        agencyName
      };

      const response: ApiResponse<UserProfile> = {
        data: userProfile
      };
      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }
);

export const authRouter = router;
