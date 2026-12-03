import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  ApiResponse,
  EmergencyContactDto,
  UserProfile,
  isValidPhoneNumber,
  normalizePhoneNumber
} from '@accident-alarm/api-contracts';
import { authenticate } from '../auth/auth.middleware';
import { validateBody } from '../common/middleware';
import { getDbStore } from '../db';
import { EmergencyContactRecord } from '../db/store.interface';
import { NotFoundError, UnauthorizedError, ValidationError } from '../common/errors';

/** Upper bound on contacts per user, to keep SMS fan-out (and cost) bounded. */
export const MAX_EMERGENCY_CONTACTS = 5;

const router = Router();

const phoneField = z
  .string()
  .trim()
  .refine(isValidPhoneNumber, 'Enter a valid phone number in international format, e.g. +2348012345678.');

const createContactSchema = z.object({
  name: z.string().trim().min(1, 'Contact name is required.').max(120),
  phone: phoneField,
  relationship: z.string().trim().max(60).nullish(),
  notifySms: z.boolean().optional()
});

const updateContactSchema = createContactSchema.partial();

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: phoneField.optional()
});

function toDto(c: EmergencyContactRecord): EmergencyContactDto {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    relationship: c.relationship,
    notifySms: c.notifySms,
    createdAt: c.createdAt.toISOString()
  };
}

function userId(req: Request): string {
  if (!req.user) throw new UnauthorizedError('Authentication required.');
  return req.user.id;
}

/** Loads a contact owned by the caller; 404 for anyone else's contact. */
async function loadOwnContact(req: Request): Promise<EmergencyContactRecord> {
  const contact = await getDbStore().findContactById(req.params.id);
  if (!contact || contact.userId !== userId(req)) {
    throw new NotFoundError('Emergency contact not found.');
  }
  return contact;
}

// GET /api/v1/me/contacts
router.get('/contacts', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const contacts = await getDbStore().listContactsByUser(userId(req));
    const response: ApiResponse<EmergencyContactDto[]> = { data: contacts.map(toDto) };
    res.json(response);
  } catch (error) {
    next(error);
  }
});

// POST /api/v1/me/contacts
router.post('/contacts', authenticate, validateBody(createContactSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const store = getDbStore();
    const owner = userId(req);
    const existing = await store.listContactsByUser(owner);
    if (existing.length >= MAX_EMERGENCY_CONTACTS) {
      throw new ValidationError(`You can register at most ${MAX_EMERGENCY_CONTACTS} emergency contacts.`);
    }
    const contact = await store.createContact({
      userId: owner,
      name: req.body.name,
      phone: normalizePhoneNumber(req.body.phone),
      relationship: req.body.relationship ?? null,
      notifySms: req.body.notifySms ?? true
    });
    res.status(201).json({ data: toDto(contact) });
  } catch (error) {
    next(error);
  }
});

// PATCH /api/v1/me/contacts/:id
router.patch('/contacts/:id', authenticate, validateBody(updateContactSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const contact = await loadOwnContact(req);
    const updates: Partial<EmergencyContactRecord> = {};
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (req.body.phone !== undefined) updates.phone = normalizePhoneNumber(req.body.phone);
    if (req.body.relationship !== undefined) updates.relationship = req.body.relationship ?? null;
    if (req.body.notifySms !== undefined) updates.notifySms = req.body.notifySms;
    const updated = await getDbStore().updateContact(contact.id, updates);
    res.json({ data: toDto(updated) });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/v1/me/contacts/:id
router.delete('/contacts/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const contact = await loadOwnContact(req);
    await getDbStore().deleteContact(contact.id);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// PATCH /api/v1/me/profile
router.patch('/profile', authenticate, validateBody(updateProfileSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const store = getDbStore();
    const updates: { fullName?: string; phone?: string } = {};
    if (req.body.fullName !== undefined) updates.fullName = req.body.fullName;
    if (req.body.phone !== undefined) updates.phone = normalizePhoneNumber(req.body.phone);
    const user = await store.updateUser(userId(req), updates);
    const profile: UserProfile = {
      id: user.id,
      fullName: user.fullName || '',
      email: user.email || '',
      phone: user.phone,
      role: user.role,
      accountStatus: user.accountStatus,
      agencyId: user.agencyId
    };
    res.json({ data: profile });
  } catch (error) {
    next(error);
  }
});

export const meRouter = router;
