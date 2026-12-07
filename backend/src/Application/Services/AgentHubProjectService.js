export class AgentHubProjectService {
  constructor({ projectRepository }) {
    this.projectRepository = projectRepository;
  }

  async listProjects(actorUserId, status = null) {
    const result = await this.projectRepository.manage('list', { actorUserId, status });
    return result.recordset || [];
  }

  async getProject(actorUserId, projectId) {
    const result = await this.projectRepository.manage('get', { actorUserId, projectId });
    return result.recordset?.[0] || null;
  }

  async createProject(actorUserId, input) {
    const result = await this.projectRepository.manage('save', {
      actorUserId,
      projectKey: input.projectKey,
      name: input.name,
      description: input.description,
      status: input.status,
    });
    return result.recordset?.[0] || null;
  }

  async updateProject(actorUserId, projectId, input) {
    const result = await this.projectRepository.manage('update', {
      actorUserId, projectId, name: input.name, description: input.description, status: input.status,
    });
    return result.recordset?.[0] || null;
  }

  async setProjectAccess(actorUserId, projectId, targetUserId, isActive) {
    return this.projectRepository.manage(isActive ? 'assign_user' : 'revoke_user', {
      actorUserId, projectId, targetUserId,
    });
  }
}
