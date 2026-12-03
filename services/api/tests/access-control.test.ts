import request from 'supertest';
import { createApp } from '../src/app';
import { getDbStore, seedDefaultData } from '../src/db';
import { config } from '../src/config';
import { AgencyType, AssignmentStatus, IncidentStatus, UserRole } from '@accident-alarm/api-contracts';

const ADMIN = { email: 'admin@accidentalarm.gov', password: 'AdminPass123!' };
const DISPATCHER = { email: 'dispatcher@accidentalarm.gov', password: 'DispatchPass123!' };
const RESPONDER = { email: 'responder@accidentalarm.gov', password: 'ResponderPass123!' };

describe('Rate limiting, agency management, session revocation and responder scoping', () => {
  const store = getDbStore();
  let app: any;
  let adminToken: string;
  let dispatcherToken: string;
  let responderToken: string;
  let assignedIncidentId: string;   // RA-DEMO01: assigned to the seeded responder's agency
  let unassignedIncidentId: string; // RA-DEMO02: no assignments
  let fireAgencyId: string;

  async function login(credentials: { email: string; password: string }): Promise<string> {
    const res = await request(app).post('/api/v1/auth/login').send(credentials);
    expect(res.status).toBe(200);
    return res.body.data.token;
  }

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    await store.reset();
    await seedDefaultData(store);
    app = createApp();

    adminToken = await login(ADMIN);
    dispatcherToken = await login(DISPATCHER);
    responderToken = await login(RESPONDER);

    const list = await request(app).get('/api/v1/staff/incidents').set(auth(dispatcherToken));
    assignedIncidentId = list.body.data.find((i: any) => i.referenceCode === 'RA-DEMO01').id;
    unassignedIncidentId = list.body.data.find((i: any) => i.referenceCode === 'RA-DEMO02').id;

    const agencies = await request(app).get('/api/v1/staff/agencies').set(auth(adminToken));
    fireAgencyId = agencies.body.data.find((a: any) => a.agencyType === AgencyType.FIRE).id;
  });

  describe('1. Rate limiting', () => {
    it('lets a signed-in dispatcher poll past the public per-IP budget', async () => {
      for (let i = 0; i < config.rateLimit.maxGeneral + 20; i++) {
        const res = await request(app).get('/api/v1/staff/incidents').set(auth(dispatcherToken));
        expect(res.status).toBe(200);
      }
    });

    it('still caps anonymous traffic per IP', async () => {
      const freshApp = createApp();
      for (let i = 0; i < config.rateLimit.maxGeneral; i++) {
        await request(freshApp).get('/health/live');
      }
      const res = await request(freshApp).get('/health/live');
      expect(res.status).toBe(429);
    });

    it('does not let a forged bearer token bypass the public budget', async () => {
      const freshApp = createApp();
      for (let i = 0; i < config.rateLimit.maxGeneral; i++) {
        await request(freshApp).get('/health/live').set('Authorization', 'Bearer not-a-real-token');
      }
      const res = await request(freshApp).get('/health/live').set('Authorization', 'Bearer not-a-real-token');
      expect(res.status).toBe(429);
    });
  });

  describe('2. Agency management', () => {
    let createdAgencyId: string;

    it('lets an admin create an agency', async () => {
      const res = await request(app)
        .post('/api/v1/admin/agencies')
        .set(auth(adminToken))
        .send({
          name: 'State Emergency Management Agency',
          agencyType: AgencyType.DISASTER_MANAGEMENT,
          contactNumber: '+234 800 000 0000',
          serviceAreaDescription: 'Statewide'
        });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        name: 'State Emergency Management Agency',
        agencyType: AgencyType.DISASTER_MANAGEMENT,
        isActive: true,
        contactNumber: '+234 800 000 0000',
        serviceAreaDescription: 'Statewide'
      });
      createdAgencyId = res.body.data.id;

      const list = await request(app).get('/api/v1/staff/agencies').set(auth(dispatcherToken));
      expect(list.body.data.map((a: any) => a.id)).toContain(createdAgencyId);
    });

    it('forbids non-admins from creating agencies', async () => {
      const res = await request(app)
        .post('/api/v1/admin/agencies')
        .set(auth(dispatcherToken))
        .send({ name: 'Rogue Agency', agencyType: AgencyType.OTHER });
      expect(res.status).toBe(403);
    });

    it('validates agency input', async () => {
      const res = await request(app)
        .post('/api/v1/admin/agencies')
        .set(auth(adminToken))
        .send({ name: 'X', agencyType: 'NOT_A_TYPE', contactNumber: 'call me' });
      expect(res.status).toBe(400);
    });

    it('lets an admin deactivate an agency, which then cannot receive assignments', async () => {
      const patch = await request(app)
        .patch(`/api/v1/admin/agencies/${createdAgencyId}`)
        .set(auth(adminToken))
        .send({ isActive: false });
      expect(patch.status).toBe(200);
      expect(patch.body.data.isActive).toBe(false);
      expect(patch.body.data.contactNumber).toBe('+234 800 000 0000');

      const assign = await request(app)
        .post(`/api/v1/staff/incidents/${unassignedIncidentId}/assignments`)
        .set(auth(dispatcherToken))
        .send({ agencyId: createdAgencyId });
      expect(assign.status).toBe(400);
    });

    it('returns 404 when updating an unknown agency', async () => {
      const res = await request(app)
        .patch('/api/v1/admin/agencies/00000000-0000-4000-8000-000000000000')
        .set(auth(adminToken))
        .send({ isActive: true });
      expect(res.status).toBe(404);
    });
  });

  describe('3. Session revocation', () => {
    it('logout revokes the token on the server', async () => {
      const token = await login(DISPATCHER);
      expect((await request(app).get('/api/v1/auth/me').set(auth(token))).status).toBe(200);

      expect((await request(app).post('/api/v1/auth/logout').set(auth(token))).status).toBe(200);
      expect((await request(app).get('/api/v1/auth/me').set(auth(token))).status).toBe(401);

      // Logout ends every session for the account, so re-issue the shared dispatcher token.
      dispatcherToken = await login(DISPATCHER);
    });

    it('suspending an account kills its existing sessions, even after reactivation', async () => {
      const invite = await request(app)
        .post('/api/v1/admin/users/invitations')
        .set(auth(adminToken))
        .send({ email: 'suspend-me@accidentalarm.gov', fullName: 'Suspend Me', role: UserRole.DISPATCHER, temporaryPassword: 'TempPass123!' });
      expect(invite.status).toBe(201);
      const userId = invite.body.data.id;
      const credentials = { email: 'suspend-me@accidentalarm.gov', password: 'TempPass123!' };
      const token = await login(credentials);

      await request(app).patch(`/api/v1/admin/users/${userId}`).set(auth(adminToken)).send({ accountStatus: 'SUSPENDED' });
      expect((await request(app).get('/api/v1/staff/incidents').set(auth(token))).status).toBe(401);

      await request(app).patch(`/api/v1/admin/users/${userId}`).set(auth(adminToken)).send({ accountStatus: 'ACTIVE' });
      expect((await request(app).get('/api/v1/staff/incidents').set(auth(token))).status).toBe(401);

      const freshToken = await login(credentials);
      expect((await request(app).get('/api/v1/staff/incidents').set(auth(freshToken))).status).toBe(200);
    });

    it('applies role changes immediately instead of trusting the token', async () => {
      const invite = await request(app)
        .post('/api/v1/admin/users/invitations')
        .set(auth(adminToken))
        .send({ email: 'demote-me@accidentalarm.gov', fullName: 'Demote Me', role: UserRole.DISPATCHER, agencyId: fireAgencyId, temporaryPassword: 'TempPass123!' });
      const token = await login({ email: 'demote-me@accidentalarm.gov', password: 'TempPass123!' });

      await request(app).patch(`/api/v1/admin/users/${invite.body.data.id}`).set(auth(adminToken)).send({ role: UserRole.RESPONDER });

      const triage = await request(app)
        .patch(`/api/v1/staff/incidents/${unassignedIncidentId}/triage`)
        .set(auth(token))
        .send({ verificationState: 'VERIFIED', operationalPriority: 'HIGH' });
      expect(triage.status).toBe(403);
    });

    it('stops an admin from suspending or demoting themselves', async () => {
      const me = await request(app).get('/api/v1/auth/me').set(auth(adminToken));
      const suspend = await request(app).patch(`/api/v1/admin/users/${me.body.data.id}`).set(auth(adminToken)).send({ accountStatus: 'SUSPENDED' });
      expect(suspend.status).toBe(400);
      const demote = await request(app).patch(`/api/v1/admin/users/${me.body.data.id}`).set(auth(adminToken)).send({ role: UserRole.DISPATCHER });
      expect(demote.status).toBe(400);
    });
  });

  describe('4. Responder scoping', () => {
    let fireResponderToken: string;
    let noAgencyResponderToken: string;

    beforeAll(async () => {
      await request(app)
        .post('/api/v1/admin/users/invitations')
        .set(auth(adminToken))
        .send({ email: 'fire-crew@accidentalarm.gov', fullName: 'Fire Crew', role: UserRole.RESPONDER, agencyId: fireAgencyId, temporaryPassword: 'TempPass123!' });
      fireResponderToken = await login({ email: 'fire-crew@accidentalarm.gov', password: 'TempPass123!' });

      await request(app)
        .post('/api/v1/admin/users/invitations')
        .set(auth(adminToken))
        .send({ email: 'no-agency@accidentalarm.gov', fullName: 'No Agency', role: UserRole.RESPONDER, temporaryPassword: 'TempPass123!' });
      noAgencyResponderToken = await login({ email: 'no-agency@accidentalarm.gov', password: 'TempPass123!' });
    });

    it('lists only incidents assigned to the responder\'s agency', async () => {
      const own = await request(app).get('/api/v1/staff/incidents').set(auth(responderToken));
      expect(own.body.data.map((i: any) => i.id)).toEqual([assignedIncidentId]);

      const other = await request(app).get('/api/v1/staff/incidents').set(auth(fireResponderToken));
      expect(other.body.data).toHaveLength(0);
    });

    it('does not give a responder without an agency an unscoped view', async () => {
      const res = await request(app).get('/api/v1/staff/incidents').set(auth(noAgencyResponderToken));
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(0);
    });

    it('hides out-of-scope incidents from detail, status, notes and public status (404)', async () => {
      const t = auth(fireResponderToken);
      expect((await request(app).get(`/api/v1/staff/incidents/${assignedIncidentId}`).set(t)).status).toBe(404);
      expect((await request(app).post(`/api/v1/staff/incidents/${assignedIncidentId}/status-events`).set(t).send({ toStatus: IncidentStatus.EN_ROUTE })).status).toBe(404);
      expect((await request(app).post(`/api/v1/staff/incidents/${assignedIncidentId}/notes`).set(t).send({ note: 'snooping' })).status).toBe(404);
      expect((await request(app).get(`/api/v1/incidents/${assignedIncidentId}/status`).set(t)).status).toBe(403);
    });

    it('lets dispatchers see every incident', async () => {
      expect((await request(app).get(`/api/v1/staff/incidents/${unassignedIncidentId}`).set(auth(dispatcherToken))).status).toBe(200);
    });

    it('restricts responders to field statuses on their own incidents', async () => {
      const t = auth(responderToken);
      const cancel = await request(app).post(`/api/v1/staff/incidents/${assignedIncidentId}/status-events`).set(t).send({ toStatus: IncidentStatus.CANCELLED });
      expect(cancel.status).toBe(403);

      const enRoute = await request(app).post(`/api/v1/staff/incidents/${assignedIncidentId}/status-events`).set(t).send({ toStatus: IncidentStatus.EN_ROUTE });
      expect(enRoute.status).toBe(200);
      expect(enRoute.body.data.status).toBe(IncidentStatus.EN_ROUTE);
    });

    it('limits assignment updates to the responder\'s own assignments and statuses', async () => {
      const detail = await request(app).get(`/api/v1/staff/incidents/${assignedIncidentId}`).set(auth(dispatcherToken));
      const own = detail.body.data.assignments.find((a: any) => a.assignedToName && a.agencyType === AgencyType.ROAD_SAFETY);
      const otherAgency = detail.body.data.assignments.find((a: any) => a.agencyType === AgencyType.AMBULANCE);

      // Another unit's assignment is invisible
      const foreign = await request(app).patch(`/api/v1/staff/assignments/${otherAgency.id}`).set(auth(responderToken)).send({ status: AssignmentStatus.COMPLETED });
      expect(foreign.status).toBe(404);

      // Own assignment: cannot cancel/reassign, can complete
      const cancel = await request(app).patch(`/api/v1/staff/assignments/${own.id}`).set(auth(responderToken)).send({ status: AssignmentStatus.CANCELLED });
      expect(cancel.status).toBe(403);
      const complete = await request(app).patch(`/api/v1/staff/assignments/${own.id}`).set(auth(responderToken)).send({ status: AssignmentStatus.COMPLETED });
      expect(complete.status).toBe(200);
      expect(complete.body.data.status).toBe(AssignmentStatus.COMPLETED);

      // Once completed, only a dispatcher can change it again
      const reopen = await request(app).patch(`/api/v1/staff/assignments/${own.id}`).set(auth(responderToken)).send({ status: AssignmentStatus.ACTIVE });
      expect(reopen.status).toBe(403);
    });

    it('rejects assigning a responder who does not belong to the chosen agency', async () => {
      const me = await request(app).get('/api/v1/auth/me').set(auth(responderToken));
      const res = await request(app)
        .post(`/api/v1/staff/incidents/${unassignedIncidentId}/assignments`)
        .set(auth(dispatcherToken))
        .send({ agencyId: fireAgencyId, assignedToUserId: me.body.data.id });
      expect(res.status).toBe(400);
    });

    it('grants access once the responder\'s agency is assigned', async () => {
      const assign = await request(app)
        .post(`/api/v1/staff/incidents/${unassignedIncidentId}/assignments`)
        .set(auth(dispatcherToken))
        .send({ agencyId: fireAgencyId });
      expect(assign.status).toBe(201);

      expect((await request(app).get(`/api/v1/staff/incidents/${unassignedIncidentId}`).set(auth(fireResponderToken))).status).toBe(200);
    });
  });

  // Runs last: the login limiter is shared by every app instance in this file.
  describe('1b. Login brute-force limit', () => {
    it('rate-limits repeated failed sign-ins', async () => {
      let status = 0;
      for (let i = 0; i <= config.rateLimit.maxAuth && status !== 429; i++) {
        status = (await request(app).post('/api/v1/auth/login').send({ email: ADMIN.email, password: 'wrong-password' })).status;
      }
      expect(status).toBe(429);
    });
  });
});
