import { executeFunction } from '../Database/Connection/postgres.js';

export class PostgresSocialIntelligenceRepository {
  async listPages({ userId, businessId }) {
    const result = await executeFunction('usp_social_intelligence_page_manage', [
      'list', userId, businessId, null, JSON.stringify({}),
    ]);
    return result.recordset;
  }

  async registerPage({ userId, businessId, page }) {
    const result = await executeFunction('usp_social_intelligence_page_manage', [
      'register', userId, businessId, null, JSON.stringify(page),
    ]);
    return result.recordset[0] || { status: 'rejected', code: 'EMPTY_DATABASE_RESPONSE' };
  }
}
