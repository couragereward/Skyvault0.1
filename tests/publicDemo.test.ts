import { afterEach, describe, expect, it } from 'vitest';

const originalEnv = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe('public demo deployment mode', () => {
  it('serves the seeded workspace and rejects mutations without Supabase', async () => {
    process.env.NODE_ENV = 'production';
    process.env.VERCEL = '1';
    delete process.env.PUBLIC_DEMO_MODE;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;

    const { createServerApp } = await import('../server.ts');
    const app = await createServerApp();
    const server = app.listen(0);

    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const bootstrapResponse = await fetch(`${baseUrl}/api/auth/bootstrap`);
      expect(await bootstrapResponse.json()).toMatchObject({ public_demo_mode: true });

      const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'adaeze.okonkwo@example.com',
          password: 'skyvault-demo',
        }),
      });
      expect(loginResponse.status).toBe(200);
      const login = (await loginResponse.json()) as { session_token: string };
      expect(login.session_token).toBe('skyvault-public-read-only-demo');
      const { workspaceStore } = await import('../server/workspaceStore.ts');
      expect(workspaceStore.verifySession(login.session_token)).not.toBeNull();

      const workspaceResponse = await fetch(`${baseUrl}/api/workspace`, {
        headers: { Authorization: `Bearer ${login.session_token}` },
      });
      expect(workspaceResponse.status).toBe(200);
      expect(await workspaceResponse.json()).toMatchObject({
        public_demo_mode: true,
        demo_notice: 'Public read-only demo. Changes are disabled and are not saved.',
      });

      const registrationResponse = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(registrationResponse.status).toBe(403);

      const billingResponse = await fetch(`${baseUrl}/api/subscriptions/downgrade`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${login.session_token}` },
      });
      expect(billingResponse.status).toBe(403);

      const nonDemoLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'visitor@example.test', password: 'invalid' }),
      });
      expect(nonDemoLogin.status).toBe(401);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  }, 15_000);
});
