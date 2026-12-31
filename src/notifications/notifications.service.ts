import { Injectable } from '@nestjs/common';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { paginate } from '../common/responses/paginated.result';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  tripId: true,
  vehicleId: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

/** A user's own notifications. They are written by ChangesService. */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string, { page, limit }: PaginationQueryDto) {
    const [items, total] = await Promise.all([
      this.prisma.client.notification.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: NOTIFICATION_SELECT,
      }),
      this.prisma.client.notification.count({ where: { userId } }),
    ]);
    return paginate(items, total, { page, limit });
  }

  async unread(userId: string) {
    return {
      count: await this.prisma.client.notification.count({
        where: { userId, readAt: null },
      }),
    };
  }

  async markRead(userId: string, id?: string): Promise<void> {
    await this.prisma.client.notification.updateMany({
      where: { userId, id, readAt: null },
      data: { readAt: new Date() },
    });
  }

  /** A phone belongs to its latest login only: the driver before must not get this one's trips. */
  async setPushToken(sessionId: string, pushToken: string): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.session.updateMany({
        where: { pushToken, id: { not: sessionId } },
        data: { pushToken: null },
      });
      await tx.session.update({
        where: { id: sessionId },
        data: { pushToken },
      });
    });
  }
}
