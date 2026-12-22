import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '#app.module';
import { registerAndLogin } from '#devtools/testing/register-and-login';
import type { TestUser } from '#devtools/testing/register-and-login';
import * as auditLog from '#technical/audit/audit-log';
import { authPrismaClient } from '#technical/auth/better-auth.instance';
import { createTenantScopedPrismaClient } from '#technical/prisma/prisma.client';
import { TenantContextStorage } from '#technical/tenancy/tenant-context';

interface ApiKeyResponse {
  data: { id: string; key: string };
}

describe('security reproductions', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const createKey = (user: TestUser, idempotencyKey?: string) => {
    const call = request(app.getHttpServer())
      .post('/api-keys')
      .set('Authorization', `Bearer ${user.token}`);

    if (idempotencyKey) {
      call.set('Idempotency-Key', idempotencyKey);
    }

    return call.send({ name: 'ci' });
  };

  it('never replays one user response to another user of the default tenant', async () => {
    const first = await registerAndLogin(app);
    const second = await registerAndLogin(app);
    const idempotencyKey = randomUUID();

    const mine = await createKey(first, idempotencyKey).expect(201);
    const theirs = await createKey(second, idempotencyKey);

    expect((theirs.body as Partial<ApiKeyResponse>).data?.key).not.toBe(
      (mine.body as ApiKeyResponse).data.key,
    );
  });

  it('runs a DELETE on a second id sent with the same idempotency key', async () => {
    const user = await registerAndLogin(app);
    const first = (await createKey(user).expect(201)).body as ApiKeyResponse;
    const second = (await createKey(user).expect(201)).body as ApiKeyResponse;
    const idempotencyKey = randomUUID();
    const revoke = (id: string) =>
      request(app.getHttpServer())
        .delete(`/api-keys/${id}`)
        .set('Authorization', `Bearer ${user.token}`)
        .set('Idempotency-Key', idempotencyKey);

    await revoke(first.data.id);
    const response = await revoke(second.data.id);
    const stored = await authPrismaClient.apiKey.findUniqueOrThrow({
      where: { id: second.data.id },
    });

    expect(response.status === 422 || stored.revokedAt !== null).toBe(true);
  });

  it('refuses the API key of a banned account', async () => {
    const user = await registerAndLogin(app);
    const { data } = (await createKey(user).expect(201)).body as ApiKeyResponse;
    const callWithKey = () =>
      request(app.getHttpServer())
        .get('/teams')
        .set('Authorization', `Bearer ${data.key}`);

    await callWithKey().expect(200);
    await authPrismaClient.user.update({
      where: { id: user.id },
      data: { banned: true },
    });

    await callWithKey().expect(401);
  });

  it('rolls back a write on a non tenant model when $atomic throws', async () => {
    const client = createTenantScopedPrismaClient();
    const email = `${randomUUID()}@example.test`;

    await expect(
      TenantContextStorage.run({ tenantId: randomUUID() }, () =>
        client.$atomic(async () => {
          await client.user.create({ data: { email } });
          throw new Error('abort');
        }),
      ),
    ).rejects.toThrow('abort');
    const survivors = await authPrismaClient.user.count({ where: { email } });
    await client.$disconnect();

    expect(survivors).toBe(0);
  });

  it('refuses an expired API key', async () => {
    const user = await registerAndLogin(app);
    const { data } = (await createKey(user).expect(201)).body as ApiKeyResponse;
    await authPrismaClient.apiKey.update({
      where: { id: data.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await request(app.getHttpServer())
      .get('/teams')
      .set('Authorization', `Bearer ${data.key}`)
      .expect(401);
  });

  it('rolls back an audited write when its audit entry fails', async () => {
    const client = createTenantScopedPrismaClient();
    const tenantId = randomUUID();
    const user = await authPrismaClient.user.create({
      data: { email: `${randomUUID()}@example.test` },
    });
    const failure = jest
      .spyOn(auditLog, 'writeAuditLogInTransaction')
      .mockRejectedValue(new Error('audit unavailable'));
    const standalone = jest
      .spyOn(auditLog, 'writeAuditLog')
      .mockRejectedValue(new Error('audit unavailable'));

    await expect(
      TenantContextStorage.run(
        { tenantId },
        async () =>
          await client.blogPost.create({
            data: {
              title: 'unaudited',
              ownerId: user.id,
            } as Prisma.BlogPostUncheckedCreateInput,
          }),
      ),
    ).rejects.toThrow('audit unavailable');
    failure.mockRestore();
    standalone.mockRestore();
    const survivors = await TenantContextStorage.run(
      { tenantId },
      async () => await client.blogPost.count(),
    );
    await client.$disconnect();

    expect(survivors).toBe(0);
  });
});
