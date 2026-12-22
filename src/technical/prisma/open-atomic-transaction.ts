import { Logger } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { AmbientTransactionStorage } from './transaction-context';
import type { AfterCommitCallback } from './transaction-context';

const logger = new Logger('AtomicTransaction');
const ATOMIC_TRANSACTION_TIMEOUT_MS = 30_000;
const ATOMIC_TRANSACTION_MAX_WAIT_MS = 10_000;

export async function openAtomicTransaction<T>(
  client: PrismaClient,
  tenantId: string | null,
  callback: () => Promise<T>,
): Promise<T> {
  if (AmbientTransactionStorage.current()) {
    return callback();
  }

  const afterCommit: AfterCommitCallback[] = [];
  const result = await client.$transaction(
    async (tx) => {
      if (tenantId !== null) {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      }

      return AmbientTransactionStorage.run({ tx, afterCommit }, callback);
    },
    {
      timeout: ATOMIC_TRANSACTION_TIMEOUT_MS,
      maxWait: ATOMIC_TRANSACTION_MAX_WAIT_MS,
    },
  );

  for (const callbackAfterCommit of afterCommit) {
    try {
      await callbackAfterCommit();
    } catch (error) {
      logger.warn(
        `a side effect queued for after commit failed: ${(error as Error).message}`,
      );
    }
  }

  return result;
}
