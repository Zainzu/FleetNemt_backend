import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfiguration } from '../config/configuration.interface';
import { ClientType, Notification } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH = 100; // Expo's maximum per request
const TIMEOUT_MS = 10_000;

type PushMessage = Pick<Notification, 'userId' | 'title' | 'body'> &
  Partial<Pick<Notification, 'tripId'>>;

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

/** Sends notifications to the driver app through Expo. Every one is also saved, so none is lost. */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  /** Never rejects: a push that fails must not fail the change it is about. */
  async send(messages: PushMessage[]): Promise<void> {
    if (messages.length === 0) return;
    try {
      const phones = await this.prisma.client.session.findMany({
        where: {
          userId: { in: messages.map(({ userId }) => userId) },
          clientType: ClientType.MOBILE,
          pushToken: { not: null },
          revokedAt: null, // logged out or blocked: this phone must not hear about trips any more
          expiresAt: { gt: new Date() },
        },
        select: { userId: true, pushToken: true },
      });
      const pushes = messages.flatMap(({ userId, title, body, tripId }) =>
        phones
          .filter((phone) => phone.userId === userId)
          .map(({ pushToken }) => ({
            to: pushToken!,
            title,
            body,
            data: { tripId },
            sound: 'default',
            priority: 'high',
            channelId: 'trips',
          })),
      );
      for (let i = 0; i < pushes.length; i += BATCH) {
        await this.sendBatch(pushes.slice(i, i + BATCH));
      }
    } catch (error) {
      this.logger.error('Push notifications failed', error);
    }
  }

  private async sendBatch(pushes: { to: string }[]): Promise<void> {
    const accessToken = this.config.get('push.expoAccessToken', {
      infer: true,
    });
    const res = await fetch(EXPO_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: JSON.stringify(pushes),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Expo replied ${res.status}`);

    const { data } = (await res.json()) as { data: ExpoTicket[] };
    const gone = pushes
      .filter((_, i) => data[i]?.details?.error === 'DeviceNotRegistered')
      .map(({ to }) => to);
    if (gone.length) {
      await this.prisma.client.session.updateMany({
        where: { pushToken: { in: gone } },
        data: { pushToken: null },
      });
    }
    for (const { status, message } of data) {
      if (status === 'error') this.logger.warn(`Push refused: ${message}`);
    }
  }
}
