const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createAgentHubProjectController({ projectService }) {
  return {
    async list(request, response, next) {
      try {
        const status = request.query.status || null;
        if (status !== null && !['Active', 'Archived'].includes(status)) return response.status(400).json({ error: 'Filtro de estado inválido.' });
        response.json(await projectService.listProjects(request.auth.UserId, status));
      } catch (error) { next(error); }
    },

    async get(request, response, next) {
      if (!uuidPattern.test(request.params.projectId)) return response.status(400).json({ error: 'Identificador inválido.' });
      try {
        const project = await projectService.getProject(request.auth.UserId, request.params.projectId);
        project ? response.json(project) : response.status(404).json({ error: 'Proyecto no encontrado.' });
      } catch (error) { next(error); }
    },

    async create(request, response, next) {
      const { projectKey, name, description, status } = request.body || {};
      if (typeof projectKey !== 'string' || projectKey.trim().length < 2 || projectKey.trim().length > 80 ||
          typeof name !== 'string' || !name.trim() || name.trim().length > 160 ||
          (description != null && (typeof description !== 'string' || description.length > 1000)) ||
          (status != null && !['Active', 'Archived'].includes(status))) {
        return response.status(400).json({ error: 'Datos de proyecto inválidos.' });
      }
      try {
        const project = await projectService.createProject(request.auth.UserId, { projectKey, name, description, status });
        response.status(201).json(project);
      } catch (error) { next(error); }
    },

    async update(request, response, next) {
      if (!uuidPattern.test(request.params.projectId)) return response.status(400).json({ error: 'Identificador inválido.' });
      const { name, description, status } = request.body || {};
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 160 ||
          (description != null && (typeof description !== 'string' || description.length > 1000)) ||
          (status != null && !['Active', 'Archived'].includes(status))) {
        return response.status(400).json({ error: 'Datos de proyecto inválidos.' });
      }
      try {
        const project = await projectService.updateProject(request.auth.UserId, request.params.projectId, { name, description, status });
        project ? response.json(project) : response.status(404).json({ error: 'Proyecto no encontrado.' });
      } catch (error) { next(error); }
    },

    async setAccess(request, response, next) {
      const { projectId } = request.params;
      const { userId, isActive } = request.body || {};
      if (!uuidPattern.test(projectId) || !uuidPattern.test(userId || '') || typeof isActive !== 'boolean') {
        return response.status(400).json({ error: 'Asignación de acceso inválida.' });
      }
      try {
        await projectService.setProjectAccess(request.auth.UserId, projectId, userId, isActive);
        response.status(204).end();
      } catch (error) { next(error); }
    },
  };
}
