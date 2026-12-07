import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentHubProjectService } from '../src/Application/Services/AgentHubProjectService.js';

test('listProjects forwards the authenticated actor and status filter to the repository', async () => {
  let call;
  const service = new AgentHubProjectService({
    projectRepository: { async manage(action, values) { call = { action, values }; return { recordset: [{ ProjectKey: 'AI_MARKETING_MANAGER' }] }; } },
  });

  const projects = await service.listProjects('actor-uuid', 'Active');

  assert.deepEqual(call, { action: 'list', values: { actorUserId: 'actor-uuid', status: 'Active' } });
  assert.equal(projects.length, 1);
  assert.equal(projects[0].ProjectKey, 'AI_MARKETING_MANAGER');
});

test('getProject returns null when the repository returns no authorized project', async () => {
  const service = new AgentHubProjectService({
    projectRepository: { async manage() { return { recordset: [] }; } },
  });

  assert.equal(await service.getProject('viewer-uuid', 'project-uuid'), null);
});

test('setProjectAccess selects assign or revoke action without bypassing repository authorization', async () => {
  const calls = [];
  const service = new AgentHubProjectService({
    projectRepository: { async manage(action, values) { calls.push({ action, values }); return {}; } },
  });

  await service.setProjectAccess('admin-uuid', 'project-uuid', 'viewer-uuid', true);
  await service.setProjectAccess('admin-uuid', 'project-uuid', 'viewer-uuid', false);

  assert.deepEqual(calls.map(({ action }) => action), ['assign_user', 'revoke_user']);
  assert.equal(calls[0].values.actorUserId, 'admin-uuid');
});
