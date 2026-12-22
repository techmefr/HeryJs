import { PrismaPg } from '@prisma/adapter-pg';
import type { Prisma } from '@prisma/client';
import { PrismaClient } from '@prisma/client';
import { env } from '#technical/config/env';
import { blogPostFactory } from '../examples/blog-post/blog-post.factory';

const DEMO_TENANT_ID = 'demo-tenant';
const DEMO_EMAIL = 'demo@heryjs.local';
const DEMO_PASSWORD = 'correct-horse-battery-staple';

function assertLocalEnvironment(): void {
  if (!['development', 'test'].includes(process.env.NODE_ENV ?? '')) {
    throw new Error(
      'The demo seed only runs with NODE_ENV development or test.',
    );
  }
}

async function main() {
  assertLocalEnvironment();
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });

  const { betterAuth } = await import('better-auth');
  const { prismaAdapter } = await import('better-auth/adapters/prisma');

  const auth = betterAuth({
    database: prismaAdapter(prisma, { provider: 'postgresql' }),
    emailAndPassword: { enabled: true },
    advanced: { database: { generateId: false } },
  });

  const existing = await prisma.user.findUnique({
    where: { email: DEMO_EMAIL },
  });

  const owner =
    existing ??
    (
      await auth.api.signUpEmail({
        body: { email: DEMO_EMAIL, password: DEMO_PASSWORD, name: 'Demo user' },
      })
    ).user;

  await prisma.user.update({
    where: { id: owner.id },
    data: { tenantId: DEMO_TENANT_ID },
  });

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${DEMO_TENANT_ID}, true)`;
    await tx.blogPost.createMany({
      data: blogPostFactory(
        { ownerId: owner.id, tenantId: DEMO_TENANT_ID },
        { count: 3 },
      ) as unknown as Prisma.BlogPostCreateManyInput[],
    });
  });

  console.log(
    `Seeded demo user ${DEMO_EMAIL} (password: ${DEMO_PASSWORD}) with 3 blog posts.`,
  );

  await prisma.$disconnect();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
