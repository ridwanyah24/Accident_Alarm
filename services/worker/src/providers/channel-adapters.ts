import { NotificationChannel } from '@accident-alarm/api-contracts';

export interface DeliveryResult {
  success: boolean;
  providerMessageId?: string;
  errorCode?: string;
  errorMessage?: string;
  /** True when the provider only accepted the message; final handset delivery is unknown. */
  acceptedOnly?: boolean;
}

export interface NotificationPayload {
  recipientId?: string | null;
  /** Phone number (E.164) or other address for SMS/email channels. */
  toAddress?: string | null;
  incidentId?: string | null;
  eventType: string;
  title: string;
  body: string;
}

export interface INotificationProvider {
  channel: NotificationChannel;
  send(payload: NotificationPayload): Promise<DeliveryResult>;
}

export class SimulatedInAppProvider implements INotificationProvider {
  channel = NotificationChannel.IN_APP;

  async send(payload: NotificationPayload): Promise<DeliveryResult> {
    // Deliver internal operational alert
    console.log(`[Notification: IN_APP] [${payload.eventType}] ${payload.title} - ${payload.body}`);
    return {
      success: true,
      providerMessageId: `inapp-${Date.now()}`
    };
  }
}

export class SimulatedFCMProvider implements INotificationProvider {
  channel = NotificationChannel.FCM;

  async send(payload: NotificationPayload): Promise<DeliveryResult> {
    console.log(`[Notification: FCM (SIMULATED)] Sent push alert to recipient '${payload.recipientId || 'Duty Queue'}': "${payload.title}"`);
    return {
      success: true,
      providerMessageId: `fcm-sim-${Math.random().toString(36).substring(2, 10)}`
    };
  }
}

export class SimulatedSMSProvider implements INotificationProvider {
  channel = NotificationChannel.SMS;

  async send(payload: NotificationPayload): Promise<DeliveryResult> {
    console.log(`[Notification: SMS (SIMULATED)] To ${payload.toAddress || 'duty line'}: "${payload.body}"`);
    return {
      success: true,
      providerMessageId: `sms-sim-${Math.random().toString(36).substring(2, 10)}`
    };
  }
}

export class SimulatedEmailProvider implements INotificationProvider {
  channel = NotificationChannel.EMAIL;

  async send(payload: NotificationPayload): Promise<DeliveryResult> {
    console.log(`[Notification: EMAIL (SIMULATED)] Sent email alert: "${payload.title}"`);
    return {
      success: true,
      providerMessageId: `email-sim-${Math.random().toString(36).substring(2, 10)}`
    };
  }
}

/**
 * Real SMS delivery over HTTPS. Selected with SMS_PROVIDER=twilio or SMS_PROVIDER=africastalking.
 *
 *   twilio:          TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER
 *   africastalking:  AT_USERNAME, AT_API_KEY, optional AT_SENDER_ID
 */
export class HttpSmsProvider implements INotificationProvider {
  channel = NotificationChannel.SMS;

  constructor(
    private readonly provider: 'twilio' | 'africastalking',
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async send(payload: NotificationPayload): Promise<DeliveryResult> {
    if (!payload.toAddress) {
      return { success: false, errorCode: 'NO_RECIPIENT_ADDRESS' };
    }
    try {
      return this.provider === 'twilio' ? await this.sendTwilio(payload.toAddress, payload.body) : await this.sendAfricasTalking(payload.toAddress, payload.body);
    } catch (err: any) {
      return { success: false, errorCode: 'SMS_NETWORK_ERROR', errorMessage: err?.message };
    }
  }

  private async sendTwilio(to: string, body: string): Promise<DeliveryResult> {
    const sid = this.env.TWILIO_ACCOUNT_SID;
    const token = this.env.TWILIO_AUTH_TOKEN;
    const from = this.env.TWILIO_FROM_NUMBER;
    if (!sid || !token || !from) return { success: false, errorCode: 'SMS_PROVIDER_NOT_CONFIGURED' };

    const res = await this.fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ To: to, From: from, Body: body }).toString()
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) return { success: false, errorCode: `TWILIO_${json.code || res.status}`, errorMessage: json.message };
    return { success: true, providerMessageId: json.sid, acceptedOnly: true };
  }

  private async sendAfricasTalking(to: string, body: string): Promise<DeliveryResult> {
    const username = this.env.AT_USERNAME;
    const apiKey = this.env.AT_API_KEY;
    if (!username || !apiKey) return { success: false, errorCode: 'SMS_PROVIDER_NOT_CONFIGURED' };

    const host = username === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
    const params: Record<string, string> = { username, to, message: body };
    if (this.env.AT_SENDER_ID) params.from = this.env.AT_SENDER_ID;
    const res = await this.fetchImpl(`https://${host}/version1/messaging`, {
      method: 'POST',
      headers: { apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString()
    });
    const json: any = await res.json().catch(() => ({}));
    const recipient = json?.SMSMessageData?.Recipients?.[0];
    if (!res.ok || !recipient || !['Success', 'Sent'].includes(recipient.status)) {
      return { success: false, errorCode: `AT_${recipient?.status || res.status}`, errorMessage: json?.SMSMessageData?.Message };
    }
    return { success: true, providerMessageId: recipient.messageId, acceptedOnly: true };
  }
}

/** Picks the SMS provider from SMS_PROVIDER; anything else falls back to the simulated logger. */
export function createSmsProvider(env: NodeJS.ProcessEnv = process.env): INotificationProvider {
  const name = (env.SMS_PROVIDER || '').toLowerCase();
  if (name === 'twilio' || name === 'africastalking') {
    return new HttpSmsProvider(name, env);
  }
  return new SimulatedSMSProvider();
}
