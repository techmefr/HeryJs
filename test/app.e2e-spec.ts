import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { registerAndLogin } from './../src/devtools/testing/register-and-login';
import { AppModule } from './../src/app.module';
import { createApp } from './../src/create-app';

describe('application (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = (await createApp(AppModule)) as INestApplication<App>;
    await app.init();
  }, 30_000);

  afterAll(async () => {
    await app.close();
  });

  it('serves the banner to an anonymous caller', () => {
    return request(app.getHttpServer()).get('/').expect(200).expect('HeryJs');
  });

  it('refuses a protected route without a session', () => {
    return request(app.getHttpServer()).get('/teams').expect(401);
  });

  it('refuses a token no session matches', () => {
    return request(app.getHttpServer())
      .get('/teams')
      .set('Authorization', 'Bearer not-a-session')
      .expect(401);
  });

  it('refuses a registration that fails validation', () => {
    return request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'not-an-email', password: 'short' })
      .expect(400);
  });

  it('serves a protected route to a caller who registered and logged in', async () => {
    const { token } = await registerAndLogin(app);

    const response = await request(app.getHttpServer())
      .get('/teams')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body).toMatchObject({ data: [] });
  });
});
