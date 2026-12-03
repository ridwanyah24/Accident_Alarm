/**
 * Road Accident Detection, Reporting and Emergency Response System
 * API Contracts, Enums, DTOs, and Type Definitions
 */

// ==========================================
// 1. Enums
// ==========================================

export enum UserRole {
  REPORTER = 'REPORTER',
  RESPONDER = 'RESPONDER',
  DISPATCHER = 'DISPATCHER',
  ADMIN = 'ADMIN'
}

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  INVITED = 'INVITED',
  SUSPENDED = 'SUSPENDED',
  DISABLED = 'DISABLED'
}

export enum AgencyType {
  AMBULANCE = 'AMBULANCE',
  POLICE = 'POLICE',
  FIRE = 'FIRE',
  ROAD_SAFETY = 'ROAD_SAFETY',
  DISASTER_MANAGEMENT = 'DISASTER_MANAGEMENT',
  OTHER = 'OTHER'
}

export enum IncidentCategory {
  COLLISION = 'COLLISION',
  VEHICLE_ROLLOVER = 'VEHICLE_ROLLOVER',
  PEDESTRIAN_STRUCK = 'PEDESTRIAN_STRUCK',
  MOTORCYCLE_INCIDENT = 'MOTORCYCLE_INCIDENT',
  VEHICLE_FIRE = 'VEHICLE_FIRE',
  OBSTRUCTION_OR_OTHER = 'OBSTRUCTION_OR_OTHER'
}

export enum ReporterSeverity {
  MINOR = 'MINOR',
  SERIOUS = 'SERIOUS',
  CRITICAL = 'CRITICAL',
  UNSURE = 'UNSURE'
}

export enum OperationalPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL'
}

export enum LocationSource {
  GPS = 'GPS',
  MAP_PIN = 'MAP_PIN',
  MANUAL = 'MANUAL'
}

export enum ReportSource {
  MANUAL = 'MANUAL',
  AUTO_DETECTED = 'AUTO_DETECTED'
}

export enum VerificationState {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  UNVERIFIED = 'UNVERIFIED',
  DUPLICATE = 'DUPLICATE',
  FALSE_REPORT_SUSPECTED = 'FALSE_REPORT_SUSPECTED'
}

export enum IncidentStatus {
  SUBMITTED = 'SUBMITTED',
  UNDER_REVIEW = 'UNDER_REVIEW',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  ASSIGNED = 'ASSIGNED',
  EN_ROUTE = 'EN_ROUTE',
  ON_SCENE = 'ON_SCENE',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
  UNVERIFIED = 'UNVERIFIED',
  DUPLICATE = 'DUPLICATE',
  CANCELLED = 'CANCELLED',
  FALSE_ALARM = 'FALSE_ALARM'
}

export enum AssignmentStatus {
  ACTIVE = 'ACTIVE',
  REASSIGNED = 'REASSIGNED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED'
}

export enum NotificationChannel {
  FCM = 'FCM',
  SMS = 'SMS',
  EMAIL = 'EMAIL',
  IN_APP = 'IN_APP'
}

export enum DeliveryStatus {
  QUEUED = 'QUEUED',
  SENT = 'SENT',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
  UNKNOWN = 'UNKNOWN'
}

// ==========================================
// 2. Standard API Response Shapes
// ==========================================

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  };
}

export interface ApiResponse<T> {
  data: T;
  meta?: {
    total?: number;
    page?: number;
    limit?: number;
    requestId?: string;
    [key: string]: unknown;
  };
}

// ==========================================
// 3. Location Contract
// ==========================================

export interface IncidentLocationDto {
  latitude: number;
  longitude: number;
  accuracyMetres?: number | null;
  source: LocationSource;
  landmarkOrAddress?: string | null;
}

// ==========================================
// 4. Incident Request & Response DTOs
// ==========================================

export interface CreateIncidentRequest {
  category: IncidentCategory;
  reporterSeverity: ReporterSeverity;
  description?: string | null;
  vehicleCount?: number | null;
  injuredPersonCount?: number | null;
  fireSuspected?: boolean | null;
  trappedPersonsSuspected?: boolean | null;
  roadBlockageSuspected?: boolean | null;
  occurredAtDevice?: string | null;
  location: IncidentLocationDto;
  contactMethod?: string | null;
  reportSource?: ReportSource;
  detectionData?: DetectionDataDto | null;
}

/** Sensor readings captured by the phone when it detected a possible crash. */
export interface DetectionDataDto {
  peakG?: number | null;
  peakRotationRadS?: number | null;
  speedBeforeKmh?: number | null;
  speedAfterKmh?: number | null;
  countdownSeconds?: number | null;
  triggerReason?: string | null;
  /** True when the phone already texted the emergency contacts itself (works without data). */
  deviceSmsSent?: boolean | null;
}

/** One emergency-contact alert recorded for an incident. */
export interface ContactAlertDto {
  contactName?: string | null;
  phone?: string | null;
  sentBy: 'DEVICE' | 'SERVER';
  status: DeliveryStatus;
  createdAt: string;
}

/** Sent when the user cancels the crash countdown (a false alarm). */
export interface FalseAlarmRequest {
  occurredAtDevice?: string | null;
  location?: IncidentLocationDto | null;
  detectionData?: DetectionDataDto | null;
}

export interface IncidentCreationResult {
  id: string;
  referenceCode: string;
  status: IncidentStatus;
  receivedAt: string;
  guestAccessToken?: string; // Only returned on creation for guests so they can check status
  message: string;
}

export interface IncidentPublicResponse {
  id: string;
  referenceCode: string;
  category: IncidentCategory;
  reporterSeverity: ReporterSeverity;
  status: IncidentStatus;
  statusDisplay: string;
  reportSource: ReportSource;
  receivedAt: string;
  location: {
    source: LocationSource;
    landmarkOrAddress?: string | null;
    approximateLatitude?: number;
    approximateLongitude?: number;
  };
  hasMedia: boolean;
}

export interface IncidentStatusEventDto {
  id: string;
  fromStatus?: IncidentStatus | null;
  toStatus: IncidentStatus;
  actorRole?: UserRole | 'SYSTEM';
  actorName?: string;
  note?: string | null;
  createdAt: string;
}

export interface IncidentAssignmentDto {
  id: string;
  agencyId: string;
  agencyName: string;
  agencyType: AgencyType;
  assignedToUserId?: string | null;
  assignedToName?: string | null;
  assignedByName: string;
  status: AssignmentStatus;
  assignedAt: string;
  acceptedAt?: string | null;
  completedAt?: string | null;
  notes?: string | null;
}

export interface IncidentMediaDto {
  id: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  viewUrl: string;
  createdAt: string;
  reviewStatus: string;
}

export interface IncidentStaffDetailResponse {
  id: string;
  referenceCode: string;
  createdByUserId?: string | null;
  category: IncidentCategory;
  reporterSeverity: ReporterSeverity;
  operationalPriority?: OperationalPriority | null;
  description?: string | null;
  vehicleCount?: number | null;
  injuredPersonCount?: number | null;
  fireSuspected?: boolean | null;
  trappedPersonsSuspected?: boolean | null;
  roadBlockageSuspected?: boolean | null;
  occurredAtDevice?: string | null;
  receivedAt: string;
  location: IncidentLocationDto;
  status: IncidentStatus;
  reportSource: ReportSource;
  detectionData?: DetectionDataDto | null;
  reporterName?: string | null;
  reporterPhone?: string | null;
  contactAlerts: ContactAlertDto[];
  verificationState: VerificationState;
  duplicateOfIncidentId?: string | null;
  closedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  assignments: IncidentAssignmentDto[];
  statusEvents: IncidentStatusEventDto[];
  media: IncidentMediaDto[];
  internalNotes: string[];
}

export interface IncidentFilterQuery {
  status?: IncidentStatus;
  severity?: ReporterSeverity;
  priority?: OperationalPriority;
  category?: IncidentCategory;
  verificationState?: VerificationState;
  reportSource?: ReportSource;
  agencyId?: string;
  assignedToUserId?: string;
  unassignedOnly?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}

export interface TriageIncidentRequest {
  verificationState: VerificationState;
  operationalPriority: OperationalPriority;
  duplicateOfIncidentId?: string | null;
  notes?: string | null;
}

export interface CreateAssignmentRequest {
  agencyId: string;
  assignedToUserId?: string | null;
  notes?: string | null;
}

export interface UpdateAssignmentRequest {
  status: AssignmentStatus;
  notes?: string | null;
}

export interface UpdateStatusRequest {
  toStatus: IncidentStatus;
  note?: string | null;
}

export interface AddInternalNoteRequest {
  note: string;
}

// ==========================================
// 5. Auth & User DTOs
// ==========================================

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  agencyId?: string | null;
  agencyName?: string | null;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}

export interface UpdateProfileRequest {
  fullName?: string;
  phone?: string;
}

export interface EmergencyContactDto {
  id: string;
  name: string;
  phone: string;
  relationship?: string | null;
  notifySms: boolean;
  createdAt: string;
}

export interface UpsertEmergencyContactRequest {
  name: string;
  phone: string;
  relationship?: string | null;
  notifySms?: boolean;
}

/** Staff-facing summary of a registered reporter. */
export interface ReporterSummaryDto {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  accountStatus: AccountStatus;
  contactCount: number;
  incidentCount: number;
  createdAt: string;
}

export interface LoginResponse {
  token: string;
  user: UserProfile;
}

export interface StaffInviteRequest {
  email: string;
  fullName: string;
  role: UserRole;
  agencyId?: string | null;
}

export interface UpdateStaffRequest {
  role?: UserRole;
  accountStatus?: AccountStatus;
  agencyId?: string | null;
}

// ==========================================
// 6. Agency DTOs
// ==========================================

export interface AgencyDto {
  id: string;
  name: string;
  agencyType: AgencyType;
  isActive: boolean;
  contactNumber?: string | null;
  serviceAreaDescription?: string | null;
}

export interface CreateAgencyRequest {
  name: string;
  agencyType: AgencyType;
  contactNumber?: string | null;
  serviceAreaDescription?: string | null;
  isActive?: boolean;
}

export interface UpdateAgencyRequest {
  name?: string;
  agencyType?: AgencyType;
  contactNumber?: string | null;
  serviceAreaDescription?: string | null;
  isActive?: boolean;
}

// ==========================================
// 7. Notification & Audit DTOs
// ==========================================

export interface NotificationDeliveryDto {
  id: string;
  incidentId?: string | null;
  incidentReferenceCode?: string | null;
  recipientContactName?: string | null;
  recipientAddress?: string | null;
  channel: NotificationChannel;
  eventType: string;
  status: DeliveryStatus;
  attemptCount: number;
  lastErrorCode?: string | null;
  createdAt: string;
  sentAt?: string | null;
  deliveredAt?: string | null;
}

export interface AuditLogDto {
  id: string;
  actorUserId?: string | null;
  actorName?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  metadata?: Record<string, unknown> | null;
}

// ==========================================
// 8. Public Configuration DTO
// ==========================================

export interface PublicEmergencyConfig {
  helplines: {
    primary: string;
    police: string;
    ambulance: string;
    fire: string;
  };
  countryCode: string;
  disclaimer: string;
  incidentCategories: IncidentCategory[];
  reporterSeverities: ReporterSeverity[];
}

// ==========================================
// 9. Status Mapping & Validation Utilities
// ==========================================

export function mapInternalToPublicStatus(status: IncidentStatus): string {
  switch (status) {
    case IncidentStatus.SUBMITTED:
      return 'Report Received';
    case IncidentStatus.UNDER_REVIEW:
      return 'Under Review';
    case IncidentStatus.ACKNOWLEDGED:
      return 'Acknowledged by Dispatch';
    case IncidentStatus.ASSIGNED:
      return 'Response Assigned';
    case IncidentStatus.EN_ROUTE:
      return 'Responder En Route';
    case IncidentStatus.ON_SCENE:
      return 'Responders On Scene';
    case IncidentStatus.RESOLVED:
      return 'Incident Resolved';
    case IncidentStatus.CLOSED:
      return 'Report Closed';
    case IncidentStatus.UNVERIFIED:
      return 'Unable to Verify';
    case IncidentStatus.DUPLICATE:
      return 'Marked as Duplicate Report';
    case IncidentStatus.CANCELLED:
      return 'Report Cancelled';
    case IncidentStatus.FALSE_ALARM:
      return 'False Alarm (Cancelled by User)';
    default:
      return 'Report Processing';
  }
}

export function isValidLatitude(lat: number): boolean {
  return typeof lat === 'number' && !isNaN(lat) && lat >= -90 && lat <= 90;
}

export function isValidLongitude(lng: number): boolean {
  return typeof lng === 'number' && !isNaN(lng) && lng >= -180 && lng <= 180;
}

export const VALID_STATUS_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  [IncidentStatus.SUBMITTED]: [IncidentStatus.UNDER_REVIEW, IncidentStatus.ACKNOWLEDGED, IncidentStatus.UNVERIFIED, IncidentStatus.DUPLICATE, IncidentStatus.CANCELLED],
  [IncidentStatus.UNDER_REVIEW]: [IncidentStatus.ACKNOWLEDGED, IncidentStatus.ASSIGNED, IncidentStatus.UNVERIFIED, IncidentStatus.DUPLICATE, IncidentStatus.CANCELLED],
  [IncidentStatus.ACKNOWLEDGED]: [IncidentStatus.ASSIGNED, IncidentStatus.EN_ROUTE, IncidentStatus.CLOSED, IncidentStatus.CANCELLED],
  [IncidentStatus.ASSIGNED]: [IncidentStatus.EN_ROUTE, IncidentStatus.ON_SCENE, IncidentStatus.ACKNOWLEDGED, IncidentStatus.CANCELLED],
  [IncidentStatus.EN_ROUTE]: [IncidentStatus.ON_SCENE, IncidentStatus.ASSIGNED, IncidentStatus.CANCELLED],
  [IncidentStatus.ON_SCENE]: [IncidentStatus.RESOLVED, IncidentStatus.CLOSED],
  [IncidentStatus.RESOLVED]: [IncidentStatus.CLOSED, IncidentStatus.ON_SCENE],
  [IncidentStatus.CLOSED]: [],
  [IncidentStatus.UNVERIFIED]: [IncidentStatus.UNDER_REVIEW, IncidentStatus.CLOSED],
  [IncidentStatus.DUPLICATE]: [IncidentStatus.CLOSED],
  [IncidentStatus.CANCELLED]: [IncidentStatus.CLOSED],
  [IncidentStatus.FALSE_ALARM]: [IncidentStatus.CLOSED]
};

/** Statuses that mean the incident no longer needs operational attention. */
export const INACTIVE_STATUSES: IncidentStatus[] = [
  IncidentStatus.RESOLVED,
  IncidentStatus.CLOSED,
  IncidentStatus.CANCELLED,
  IncidentStatus.DUPLICATE,
  IncidentStatus.FALSE_ALARM
];

/** Basic E.164-style phone check: optional +, 7-15 digits. */
export function isValidPhoneNumber(phone: string): boolean {
  return typeof phone === 'string' && /^\+?[1-9]\d{6,14}$/.test(phone.replace(/[\s-]/g, ''));
}

export function normalizePhoneNumber(phone: string): string {
  return phone.replace(/[\s-]/g, '');
}

/** Builds the SMS body sent to emergency contacts for an automatically detected accident. */
export function buildAccidentAlertMessage(params: {
  reporterName?: string | null;
  occurredAt: string;
  latitude: number;
  longitude: number;
  referenceCode: string;
}): string {
  const who = params.reporterName?.trim() || 'A registered AccidentAlarm user';
  const lat = params.latitude.toFixed(6);
  const lng = params.longitude.toFixed(6);
  return `ACCIDENT ALERT: ${who} may have been in a road accident at ${params.occurredAt}. ` +
    `Location: https://maps.google.com/?q=${lat},${lng} . Ref ${params.referenceCode}. ` +
    `Sent automatically by AccidentAlarm.`;
}

/**
 * Field statuses a RESPONDER may set on an incident their unit is assigned to.
 * Every other transition (acknowledge, assign, close, cancel, duplicate...) is reserved
 * for DISPATCHER and ADMIN roles.
 */
export const RESPONDER_SETTABLE_STATUSES: IncidentStatus[] = [
  IncidentStatus.EN_ROUTE,
  IncidentStatus.ON_SCENE,
  IncidentStatus.RESOLVED
];
