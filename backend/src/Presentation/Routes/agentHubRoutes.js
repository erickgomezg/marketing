import { Router } from 'express';

export function createAgentHubRoutes({ projectController, authenticate, requireAdministrator }) {
  const router = Router();
  router.use(authenticate);

  router.get('/projects', projectController.list);
  router.get('/projects/:projectId', projectController.get);
  router.post('/projects', requireAdministrator, projectController.create);
  router.patch('/projects/:projectId', requireAdministrator, projectController.update);
  router.put('/projects/:projectId/access', requireAdministrator, projectController.setAccess);

  router.use((error, _request, response, _next) => {
    if ([51101, 51102].includes(error.number)) return response.status(403).json({ error: 'Acceso denegado.' });
    if ([51105, 51106].includes(error.number)) return response.status(404).json({ error: 'Proyecto o usuario no encontrado.' });
    if (error.number === 51104) return response.status(409).json({ error: 'La clave del proyecto ya existe.' });
    if (error.number === 51103) return response.status(400).json({ error: 'Datos de proyecto inválidos.' });
    next(error);
  });

  return router;
}
