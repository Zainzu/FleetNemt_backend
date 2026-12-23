import { Injectable } from '@nestjs/common';
import { paginate } from '../common/responses/paginated.result';
import { PACKAGE_STATE_SELECT } from '../company-packages/package-state';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { accessOf, accessWhere } from './user-access';

const USER_LIST_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  createdAt: true,
  company: {
    select: {
      id: true,
      name: true,
      status: true,
      companyPackages: {
        where: { isCurrent: true },
        select: PACKAGE_STATE_SELECT,
      },
    },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every user of every company, newest first, each with whether they can log in. */
  async findAll({ page, limit, search, role, access }: ListUsersQueryDto) {
    const where: Prisma.UserWhereInput = { role };
    if (access) where.AND = accessWhere(access);
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [
        { firstName: contains },
        { lastName: contains },
        { email: contains },
        { phone: contains },
        { company: { is: { name: contains } } },
      ];
    }

    const [users, total] = await Promise.all([
      this.prisma.client.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: USER_LIST_SELECT,
      }),
      this.prisma.client.user.count({ where }),
    ]);
    const items = users.map(
      ({ status, emailVerifiedAt, company, ...user }) => ({
        ...user,
        company: company && {
          id: company.id,
          name: company.name,
          status: company.status,
        },
        access: accessOf({ role: user.role, status, emailVerifiedAt, company }),
      }),
    );
    return paginate(items, total, { page, limit });
  }
}
