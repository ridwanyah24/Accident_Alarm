import {
  AssignmentStatus,
  IncidentStatus,
  NotificationChannel,
  DeliveryStatus,
  CreateAssignmentRequest,
  UpdateAssignmentRequest,
  IncidentAssignmentDto,
  UserRole,
  AccountStatus
} from '@accident-alarm/api-contracts';
import { getDbStore } from '../db';
import { AssignmentRecord } from '../db/store.interface';
import { NotFoundError, ValidationError, ForbiddenError } from '../common/errors';
import { Actor, isCoordinator } from '../auth/access';

/** Assignment statuses a responder may set on their own assignment: accept (ACTIVE) or finish. */
const RESPONDER_SETTABLE_ASSIGNMENT_STATUSES: AssignmentStatus[] = [AssignmentStatus.ACTIVE, AssignmentStatus.COMPLETED];

/** A responder may act on an assignment made to them, or to their unit with no named responder. */
function responderOwnsAssignment(actor: Actor, assignment: AssignmentRecord): boolean {
  if (assignment.assignedToUserId) return assignment.assignedToUserId === actor.id;
  return actor.agencyId !== null && assignment.agencyId === actor.agencyId;
}

export class AssignmentsService {
  async assignIncident(
    incidentId: string,
    data: CreateAssignmentRequest,
    assignedByUserId: string
  ): Promise<IncidentAssignmentDto> {
    const store = getDbStore();
    const incident = await store.findIncidentById(incidentId);
    if (!incident) {
      throw new NotFoundError('Incident not found.');
    }

    const agency = await store.findAgencyById(data.agencyId);
    if (!agency) {
      throw new ValidationError('The specified response agency does not exist.');
    }
    if (!agency.isActive) {
      throw new ValidationError('The specified response agency is inactive and cannot receive assignments.');
    }

    let assignedUser = null;
    if (data.assignedToUserId) {
      assignedUser = await store.findUserById(data.assignedToUserId);
      if (!assignedUser) {
        throw new ValidationError('The specified responder does not exist.');
      }
      if (
        assignedUser.role !== UserRole.RESPONDER ||
        assignedUser.accountStatus !== AccountStatus.ACTIVE ||
        assignedUser.agencyId !== data.agencyId
      ) {
        throw new ValidationError('The specified user must be an active responder belonging to the selected agency.');
      }
    }

    const assignment = await store.createAssignment({
      incidentId,
      agencyId: data.agencyId,
      assignedToUserId: data.assignedToUserId || null,
      assignedByUserId,
      status: AssignmentStatus.ACTIVE,
      notes: data.notes || null
    });

    // Automatically advance incident status to ASSIGNED if in prior state
    if ([IncidentStatus.SUBMITTED, IncidentStatus.UNDER_REVIEW, IncidentStatus.ACKNOWLEDGED].includes(incident.status)) {
      await store.updateIncident(incidentId, { status: IncidentStatus.ASSIGNED });
      await store.createStatusEvent({
        incidentId,
        fromStatus: incident.status,
        toStatus: IncidentStatus.ASSIGNED,
        actorUserId: assignedByUserId,
        note: `Assigned to ${agency.name}${assignedUser ? ` (${assignedUser.fullName})` : ''}. Notes: ${data.notes || 'None'}`,
        metadata: JSON.stringify({ agencyId: data.agencyId, responderId: data.assignedToUserId })
      });
    }

    // Queue notification to responder or duty queue
    await store.createNotificationDelivery({
      incidentId,
      recipientUserId: data.assignedToUserId || null,
      channel: NotificationChannel.IN_APP,
      eventType: 'INCIDENT_ASSIGNED',
      providerMessageId: null,
      status: DeliveryStatus.QUEUED,
      lastErrorCode: null
    });

    // Record audit log
    await store.createAuditLog({
      actorUserId: assignedByUserId,
      action: 'INCIDENT_ASSIGNED',
      entityType: 'ASSIGNMENT',
      entityId: assignment.id,
      ipAddress: null,
      metadata: JSON.stringify({
        incidentId,
        agencyName: agency.name,
        assignedToUserId: data.assignedToUserId
      })
    });

    const assigner = await store.findUserById(assignedByUserId);

    return {
      id: assignment.id,
      agencyId: agency.id,
      agencyName: agency.name,
      agencyType: agency.agencyType,
      assignedToUserId: assignment.assignedToUserId,
      assignedToName: assignedUser ? assignedUser.fullName : null,
      assignedByName: assigner ? assigner.fullName || 'Dispatcher' : 'Dispatcher',
      status: assignment.status,
      assignedAt: assignment.assignedAt.toISOString(),
      acceptedAt: null,
      completedAt: null,
      notes: assignment.notes
    };
  }

  async updateAssignment(
    assignmentId: string,
    data: UpdateAssignmentRequest,
    actor: Actor
  ): Promise<IncidentAssignmentDto> {
    const store = getDbStore();
    const actorUserId = actor.id;
    const assignment = await store.findAssignmentById(assignmentId);
    if (!assignment || (!isCoordinator(actor.role) && !responderOwnsAssignment(actor, assignment))) {
      // 404 rather than 403 so responders cannot probe other units' assignments
      throw new NotFoundError('Assignment record not found.');
    }

    if (!isCoordinator(actor.role)) {
      if (assignment.status !== AssignmentStatus.ACTIVE) {
        throw new ForbiddenError(`This assignment is ${assignment.status} and can only be changed by a dispatcher.`);
      }
      if (!RESPONDER_SETTABLE_ASSIGNMENT_STATUSES.includes(data.status)) {
        throw new ForbiddenError(
          `Responders may only set: [${RESPONDER_SETTABLE_ASSIGNMENT_STATUSES.join(', ')}]. '${data.status}' requires a dispatcher.`
        );
      }
    }

    const updates: Partial<typeof assignment> = {
      status: data.status
    };

    if (data.notes) {
      updates.notes = data.notes;
    }

    if (data.status === AssignmentStatus.ACTIVE && !assignment.acceptedAt) {
      updates.acceptedAt = new Date();
    } else if (data.status === AssignmentStatus.COMPLETED) {
      updates.completedAt = new Date();
    }

    const updated = await store.updateAssignment(assignmentId, updates);
    const agency = await store.findAgencyById(updated.agencyId);
    const assignedUser = updated.assignedToUserId ? await store.findUserById(updated.assignedToUserId) : null;
    const assigner = await store.findUserById(updated.assignedByUserId);

    // Record audit log
    await store.createAuditLog({
      actorUserId,
      action: 'ASSIGNMENT_UPDATED',
      entityType: 'ASSIGNMENT',
      entityId: assignmentId,
      ipAddress: null,
      metadata: JSON.stringify({ status: data.status, notes: data.notes })
    });

    return {
      id: updated.id,
      agencyId: updated.agencyId,
      agencyName: agency ? agency.name : 'Unknown Agency',
      agencyType: agency ? agency.agencyType : ('OTHER' as any),
      assignedToUserId: updated.assignedToUserId,
      assignedToName: assignedUser ? assignedUser.fullName : null,
      assignedByName: assigner ? assigner.fullName || 'Dispatcher' : 'Dispatcher',
      status: updated.status,
      assignedAt: updated.assignedAt.toISOString(),
      acceptedAt: updated.acceptedAt ? updated.acceptedAt.toISOString() : null,
      completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
      notes: updated.notes
    };
  }
}

export const assignmentsService = new AssignmentsService();
