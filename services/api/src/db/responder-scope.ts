import { AssignmentStatus } from '@accident-alarm/api-contracts';
import { AssignmentRecord, ResponderScope } from './store.interface';

/**
 * Assignment statuses that give a responder access to the incident.
 * REASSIGNED / CANCELLED assignments no longer grant access.
 */
export const RESPONDER_VISIBLE_ASSIGNMENT_STATUSES: AssignmentStatus[] = [
  AssignmentStatus.ACTIVE,
  AssignmentStatus.COMPLETED
];

/** Single source of truth for "does this assignment let this responder see the incident". */
export function assignmentGrantsResponderAccess(assignment: AssignmentRecord, scope: ResponderScope): boolean {
  if (!RESPONDER_VISIBLE_ASSIGNMENT_STATUSES.includes(assignment.status)) return false;
  if (assignment.assignedToUserId === scope.userId) return true;
  return scope.agencyId !== null && assignment.agencyId === scope.agencyId;
}
