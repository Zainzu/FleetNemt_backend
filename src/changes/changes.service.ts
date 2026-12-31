import { Injectable } from '@nestjs/common';
import { Notification, UserRole, UserStatus } from '../generated/prisma/client';
import { PushService } from '../notifications/push.service';
import { lockCompany } from '../prisma/lock-company';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';

export type Message = Pick<Notification, 'type' | 'title' | 'body'> &
  Partial<Pick<Notification, 'tripId' | 'vehicleId'>>;

export interface Notify {
  user(userId: string, message: Message): Promise<void>;
  /** Every active admin of the company. */
  admins(message: Message): Promise<void>;
}

/**
 * Changes to a company's trips and vehicles. They run one at a time per company, and people hear
 * about a change only once it is saved.
 */
@Injectable()
export class ChangesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  async run<T>(
    companyId: string,
    work: (tx: PrismaTx, notify: Notify) => Promise<T>,
  ): Promise<T> {
    const sent: (Message & { userId: string })[] = [];
    const result = await this.prisma.client.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      const save = async (userIds: string[], message: Message) => {
        const rows = userIds.map((userId) => ({ userId, ...message }));
        await tx.notification.createMany({ data: rows });
        sent.push(...rows);
      };
      return work(tx, {
        user: (userId, message) => save([userId], message),
        admins: async (message) => {
          const admins = await tx.user.findMany({
            where: {
              companyId,
              role: UserRole.COMPANY_ADMIN,
              status: UserStatus.ACTIVE,
            },
            select: { id: true },
          });
          await save(
            admins.map(({ id }) => id),
            message,
          );
        },
      });
    });

    void this.push.send(sent); // never rejects; nobody has to wait for it
    return result;
  }
}
