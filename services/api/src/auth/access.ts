import { Request } from 'express';
import { UserRole } from '@accident-alarm/api-contracts';
import { getDbStore } from '../db';
import { IncidentRecord, ResponderScope } from '../db/store.interface';
import { assignmentGrantsResponderAccess } from '../db/responder-scope';
import { NotFoundError, UnauthorizedError } from '../common/errors';

/** The authenticated staff member performing an operation. */
export interface Actor {
  id: string;
  role: UserRole;
  agencyId: string | null;
}

export function actorFromRequest(req: Request): Actor {
  if (!req.user) throw new UnauthorizedError('Authentication required.');
  return {
    id: req.user.id,
    role: req.user.role as UserRole,
    agencyId: req.user.agencyId ?? null
  };
}

export function isCoordinator(role: UserRole | undefined): boolean {
  return role === UserRole.DISPATCHER || role === UserRole.ADMIN;
}

/** Visibility scope for incident listings, or null when the actor may see every incident. */
export function responderScopeFor(actor: Actor): ResponderScope | null {
  return actor.role === UserRole.RESPONDER ? { agencyId: actor.agencyId, userId: actor.id } : null;
}

/**
 * Whether the actor may see/act on this incident. Dispatchers and admins see everything;
 * responders only see incidents with an ACTIVE/COMPLETED assignment to their agency or to them.
 */
export async function canAccessIncident(actor: Actor, incidentId: string): Promise<boolean> {
  if (isCoordinator(actor.role)) return true;
  const scope = responderScopeFor(actor);
  if (!scope) return false;
  const assignments = await getDbStore().listAssignmentsByIncident(incidentId);
  return assignments.some(a => assignmentGrantsResponderAccess(a, scope));
}

/**
 * Loads an incident the actor is allowed to access. Responds 404 (not 403) for incidents
 * outside a responder's scope so their existence is not disclosed.
 */
export async function loadAccessibleIncident(actor: Actor, incidentId: string): Promise<IncidentRecord> {
  const incident = await getDbStore().findIncidentById(incidentId);
  if (!incident || !(await canAccessIncident(actor, incidentId))) {
    throw new NotFoundError('Incident not found.');
  }
  return incident;
}
