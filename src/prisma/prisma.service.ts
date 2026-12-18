import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { AppConfiguration } from '../config/configuration.interface';

/** Models that have a `deletedAt` column. Add new soft-deletable models here. */
const SOFT_DELETE_MODELS = new Set<Prisma.ModelName>(['Company', 'User']);

type SoftDeleteDelegate = {
  update(args: object): Promise<unknown>;
  updateMany(args: object): Promise<unknown>;
};

const READ_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
]);

/**
 * Soft delete for the models in SOFT_DELETE_MODELS:
 * - reads and updates skip rows whose `deletedAt` is set;
 * - `delete` / `deleteMany` set `deletedAt` instead of removing the row.
 *
 * Not covered: nested `include` / `select` of relations (e.g. company.users)
 * still return soft-deleted rows, so filter those with `where: { deletedAt: null }`.
 */
function withSoftDelete(base: PrismaClient) {
  return base.$extends({
    name: 'softDelete',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!SOFT_DELETE_MODELS.has(model)) return query(args);

          const a = (args ?? {}) as { where?: Record<string, unknown> };

          if (READ_OPERATIONS.has(operation)) {
            a.where = { ...a.where, deletedAt: null };
            return query(a);
          }

          if (operation === 'delete' || operation === 'deleteMany') {
            // Route through the base (unextended) client as an update.
            const key = model.charAt(0).toLowerCase() + model.slice(1);
            const delegate = (
              base as unknown as Record<string, SoftDeleteDelegate>
            )[key];
            const data = { deletedAt: new Date() };
            return operation === 'delete'
              ? delegate.update({
                  where: { ...a.where, deletedAt: null },
                  data,
                })
              : delegate.updateMany({
                  where: { ...a.where, deletedAt: null },
                  data,
                });
          }

          return query(args);
        },
      },
    },
  });
}

export type ExtendedPrismaClient = ReturnType<typeof withSoftDelete>;

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly base: PrismaClient;

  /** Use this for all queries: it has soft delete applied. */
  readonly client: ExtendedPrismaClient;

  constructor(config: ConfigService<AppConfiguration, true>) {
    const adapter = new PrismaPg({
      connectionString: config.get('database.url', { infer: true }),
    });
    this.base = new PrismaClient({ adapter });
    this.client = withSoftDelete(this.base);
  }

  async onModuleInit() {
    await this.base.$connect();
  }

  async onModuleDestroy() {
    await this.base.$disconnect();
  }
}
