import { Router } from 'express';

export function createServerMonitoringRoutes({ authenticate, requireAdministrator, service }) {
  const router = Router();
  router.use(authenticate, requireAdministrator);
  router.get('/metrics', async (_request, response, next) => {
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.getMetrics());
    } catch (error) {
      next(error);
    }
  });
  return router;
}
