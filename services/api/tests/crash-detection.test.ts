import request from 'supertest';
import { createApp } from '../src/app';
import { getDbStore, seedDefaultData } from '../src/db';
import {
  IncidentCategory,
  ReporterSeverity,
  LocationSource,
  IncidentStatus,
  NotificationChannel,
  DeliveryStatus,
  ReportSource,
  VALID_STATUS_TRANSITIONS,
  isValidPhoneNumber
} from '@accident-alarm/api-contracts';
import { NotificationWorker } from '../../worker/src/worker';
import { HttpSmsProvider, createSmsProvider, SimulatedSMSProvider } from '../../worker/src/providers/channel-adapters';

const location = {
  latitude: 6.5244,
  longitude: 3.3792,
  accuracyMetres: 8,
  source: LocationSource.GPS
};

const detectionData = {
  peakG: 6.2,
  peakRotationRadS: 4.1,
  speedBeforeKmh: 62,
  speedAfterKmh: 0,
  countdownSeconds: 30,
  triggerReason: 'IMPACT_ROTATION_STILLNESS'
};

describe('Reporter accounts, emergency contacts and crash detection', () => {
  let app: any;
  const store = getDbStore();
  let reporterToken: string;
  let otherReporterToken: string;
  let dispatcherToken: string;

  async function register(email: string, phone = '+2348012345678') {
    return request(app).post('/api/v1/auth/register').send({
      fullName: 'Ada Driver',
      email,
      phone,
      password: 'SafeDrive123'
    });
  }

  beforeAll(async () => {
    await store.reset();
    await seedDefaultData(store);
    app = createApp();

    const res = await register('ada@example.com');
    expect(res.status).toBe(201);
    reporterToken = res.body.data.token;

    otherReporterToken = (await register('other@example.com', '+2348099999999')).body.data.token;

    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'dispatcher@accidentalarm.gov',
      password: 'DispatchPass123!'
    });
    dispatcherToken = login.body.data.token;
  });

  describe('Registration', () => {
    it('creates a REPORTER account and returns a session', async () => {
      const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${reporterToken}`);
      expect(me.status).toBe(200);
      expect(me.body.data.role).toBe('REPORTER');
      expect(me.body.data.phone).toBe('+2348012345678');
    });

    it('rejects a duplicate email', async () => {
      const res = await register('ada@example.com');
      expect(res.status).toBe(409);
    });

    it('rejects an invalid phone number', async () => {
      const res = await register('bad-phone@example.com', '12');
      expect(res.status).toBe(400);
    });

    it('does not let a reporter reach staff endpoints', async () => {
      const res = await request(app).get('/api/v1/staff/incidents').set('Authorization', `Bearer ${reporterToken}`);
      expect(res.status).toBe(403);
    });

    it('lets a reporter update their profile', async () => {
      const res = await request(app)
        .patch('/api/v1/me/profile')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ fullName: 'Ada Lovelace' });
      expect(res.status).toBe(200);
      expect(res.body.data.fullName).toBe('Ada Lovelace');
    });
  });

  describe('Emergency contacts', () => {
    let contactId: string;

    it('adds, lists and updates contacts', async () => {
      const add = await request(app)
        .post('/api/v1/me/contacts')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ name: 'Mum', phone: '+234 801 111 2222', relationship: 'Mother' });
      expect(add.status).toBe(201);
      expect(add.body.data.phone).toBe('+2348011112222');
      contactId = add.body.data.id;

      await request(app)
        .post('/api/v1/me/contacts')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ name: 'Brother', phone: '+2348033334444' });

      const list = await request(app).get('/api/v1/me/contacts').set('Authorization', `Bearer ${reporterToken}`);
      expect(list.body.data).toHaveLength(2);

      const upd = await request(app)
        .patch(`/api/v1/me/contacts/${contactId}`)
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ relationship: 'Mum' });
      expect(upd.status).toBe(200);
      expect(upd.body.data.relationship).toBe('Mum');
    });

    it("hides one user's contacts from another user", async () => {
      const list = await request(app).get('/api/v1/me/contacts').set('Authorization', `Bearer ${otherReporterToken}`);
      expect(list.body.data).toHaveLength(0);

      const del = await request(app)
        .delete(`/api/v1/me/contacts/${contactId}`)
        .set('Authorization', `Bearer ${otherReporterToken}`);
      expect(del.status).toBe(404);
    });

    it('rejects an invalid contact phone', async () => {
      const res = await request(app)
        .post('/api/v1/me/contacts')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ name: 'Nobody', phone: 'call me' });
      expect(res.status).toBe(400);
    });

    it('requires authentication', async () => {
      const res = await request(app).get('/api/v1/me/contacts');
      expect(res.status).toBe(401);
    });
  });

  describe('Automatic accident alerts', () => {
    it('queues one SMS per opted-in contact with time and map location', async () => {
      const res = await request(app)
        .post('/api/v1/incidents')
        .set('Authorization', `Bearer ${reporterToken}`)
        .set('Idempotency-Key', 'auto-1')
        .send({
          category: IncidentCategory.COLLISION,
          reporterSeverity: ReporterSeverity.UNSURE,
          occurredAtDevice: '2026-12-03T10:15:00.000Z',
          location,
          reportSource: ReportSource.AUTO_DETECTED,
          detectionData
        });
      expect(res.status).toBe(201);

      const deliveries = await store.listNotificationDeliveriesByIncident(res.body.data.id);
      const sms = deliveries.filter(d => d.channel === NotificationChannel.SMS);
      expect(sms).toHaveLength(2);
      expect(sms.every(d => d.status === DeliveryStatus.QUEUED)).toBe(true);
      expect(sms[0].messageBody).toContain('https://maps.google.com/?q=6.524400,3.379200');
      expect(sms[0].messageBody).toContain('2026-12-03T10:15:00.000Z');
      expect(sms[0].messageBody).toContain('Ada Lovelace');

      const detail = await request(app)
        .get(`/api/v1/staff/incidents/${res.body.data.id}`)
        .set('Authorization', `Bearer ${dispatcherToken}`);
      expect(detail.body.data.reportSource).toBe(ReportSource.AUTO_DETECTED);
      expect(detail.body.data.detectionData.peakG).toBe(6.2);
      expect(detail.body.data.contactAlerts).toHaveLength(2);
      expect(detail.body.data.reporterName).toBe('Ada Lovelace');
    });

    it('records device-sent SMS as SENT without re-sending', async () => {
      const res = await request(app)
        .post('/api/v1/incidents')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({
          category: IncidentCategory.COLLISION,
          reporterSeverity: ReporterSeverity.UNSURE,
          location,
          reportSource: ReportSource.AUTO_DETECTED,
          detectionData: { ...detectionData, deviceSmsSent: true }
        });
      const sms = (await store.listNotificationDeliveriesByIncident(res.body.data.id))
        .filter(d => d.channel === NotificationChannel.SMS);
      expect(sms).toHaveLength(2);
      expect(sms.every(d => d.status === DeliveryStatus.SENT)).toBe(true);
    });

    it('refuses automatic alerts from guests', async () => {
      const res = await request(app)
        .post('/api/v1/incidents')
        .send({
          category: IncidentCategory.COLLISION,
          reporterSeverity: ReporterSeverity.UNSURE,
          location,
          reportSource: ReportSource.AUTO_DETECTED
        });
      expect(res.status).toBe(400);
    });

    it('manual reports do not text emergency contacts', async () => {
      const res = await request(app)
        .post('/api/v1/incidents')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ category: IncidentCategory.COLLISION, reporterSeverity: ReporterSeverity.MINOR, location });
      const sms = (await store.listNotificationDeliveriesByIncident(res.body.data.id))
        .filter(d => d.channel === NotificationChannel.SMS);
      expect(sms).toHaveLength(0);
    });

    it('worker sends queued contact SMS with the stored message body and number', async () => {
      const sent: any[] = [];
      const worker = new NotificationWorker();
      worker.registerProvider({
        channel: NotificationChannel.SMS,
        send: async (p: any) => {
          sent.push(p);
          return { success: true, providerMessageId: 'x', acceptedOnly: true };
        }
      });
      // Drain everything queued so far
      while ((await worker.processPendingOutbox()) > 0) { /* keep draining */ }
      const smsSent = sent.filter(p => p.eventType === 'ACCIDENT_ALERT');
      expect(smsSent.length).toBeGreaterThanOrEqual(2);
      expect(smsSent.map(p => p.toAddress)).toEqual(expect.arrayContaining(['+2348011112222', '+2348033334444']));
      expect(smsSent[0].body).toContain('ACCIDENT ALERT');
    });
  });

  describe('False alarms', () => {
    it('stores a FALSE_ALARM record and notifies nobody', async () => {
      const res = await request(app)
        .post('/api/v1/incidents/false-alarms')
        .set('Authorization', `Bearer ${reporterToken}`)
        .send({ occurredAtDevice: '2026-12-03T11:00:00.000Z', location, detectionData });
      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe(IncidentStatus.FALSE_ALARM);

      const deliveries = await store.listNotificationDeliveriesByIncident(res.body.data.id);
      expect(deliveries).toHaveLength(0);

      const list = await request(app)
        .get('/api/v1/staff/incidents')
        .query({ status: IncidentStatus.FALSE_ALARM })
        .set('Authorization', `Bearer ${dispatcherToken}`);
      expect(list.body.data.some((i: any) => i.id === res.body.data.id)).toBe(true);

      const mine = await request(app).get('/api/v1/incidents/mine').set('Authorization', `Bearer ${reporterToken}`);
      const fa = mine.body.data.find((i: any) => i.id === res.body.data.id);
      expect(fa.statusDisplay).toContain('False Alarm');
      expect(fa.reportSource).toBe(ReportSource.AUTO_DETECTED);
    });

    it('requires authentication', async () => {
      const res = await request(app).post('/api/v1/incidents/false-alarms').send({ detectionData });
      expect(res.status).toBe(401);
    });

    it('can only be closed by a dispatcher', () => {
      expect(VALID_STATUS_TRANSITIONS[IncidentStatus.FALSE_ALARM]).toEqual([IncidentStatus.CLOSED]);
    });

    it('filters staff list by report source', async () => {
      const list = await request(app)
        .get('/api/v1/staff/incidents')
        .query({ reportSource: ReportSource.AUTO_DETECTED })
        .set('Authorization', `Bearer ${dispatcherToken}`);
      expect(list.body.data.length).toBeGreaterThan(0);
      expect(list.body.data.every((i: any) => i.reportSource === ReportSource.AUTO_DETECTED)).toBe(true);
    });
  });

  describe('Staff reporter list', () => {
    it('shows reporters with contact counts to dispatchers', async () => {
      const res = await request(app).get('/api/v1/staff/reporters').set('Authorization', `Bearer ${dispatcherToken}`);
      expect(res.status).toBe(200);
      const ada = res.body.data.find((r: any) => r.email === 'ada@example.com');
      expect(ada.contactCount).toBe(2);
      expect(ada.incidentCount).toBeGreaterThanOrEqual(3);
    });
  });

  describe('Staff account list', () => {
    it('does not include self-registered reporters', async () => {
      const login = await request(app).post('/api/v1/auth/login').send({ email: 'admin@accidentalarm.gov', password: 'AdminPass123!' });
      expect(login.status).toBe(200);
      const res = await request(app).get('/api/v1/admin/users').set('Authorization', `Bearer ${login.body.data.token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((u: any) => u.role === 'REPORTER')).toBe(false);
    });
  });

  describe('SMS providers', () => {
    it('falls back to the simulated provider when none is configured', () => {
      expect(createSmsProvider({})).toBeInstanceOf(SimulatedSMSProvider);
      expect(createSmsProvider({ SMS_PROVIDER: 'twilio' })).toBeInstanceOf(HttpSmsProvider);
    });

    it('reports missing credentials instead of throwing', async () => {
      const p = new HttpSmsProvider('twilio', {}, (async () => { throw new Error('should not be called'); }) as any);
      const r = await p.send({ toAddress: '+2348011112222', eventType: 'X', title: 't', body: 'b' });
      expect(r).toEqual({ success: false, errorCode: 'SMS_PROVIDER_NOT_CONFIGURED' });
    });

    it("parses an Africa's Talking success response", async () => {
      const fakeFetch = (async () => ({
        ok: true,
        status: 201,
        json: async () => ({ SMSMessageData: { Recipients: [{ status: 'Success', messageId: 'ATX1' }] } })
      })) as any;
      const p = new HttpSmsProvider('africastalking', { AT_USERNAME: 'sandbox', AT_API_KEY: 'k' }, fakeFetch);
      const r = await p.send({ toAddress: '+2348011112222', eventType: 'X', title: 't', body: 'b' });
      expect(r).toEqual({ success: true, providerMessageId: 'ATX1', acceptedOnly: true });
    });

    it('validates phone numbers', () => {
      expect(isValidPhoneNumber('+2348012345678')).toBe(true);
      expect(isValidPhoneNumber('08012345678')).toBe(false);
      expect(isValidPhoneNumber('abc')).toBe(false);
    });
  });
});
