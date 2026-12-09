import type { Request, Response } from 'express';
import { createServerApp } from '../server.ts';

let appPromise: ReturnType<typeof createServerApp> | undefined;

export default async function handler(req: Request, res: Response): Promise<void> {
  appPromise ??= createServerApp();
  const app = await appPromise;
  app(req, res);
}
