import { executeFunction } from '../Database/Connection/postgres.js';

export class PostgresSocialIntelligenceRepository {
  async listCommerces({ userId, businessId }) {
    const result = await executeFunction('usp_social_intelligence_commerce_manage', [
      'list', userId, null, businessId, JSON.stringify({}),
    ]);
    return result.recordset;
  }

  async createCommerce({ userId, businessId, commerce }) {
    const result = await executeFunction('usp_social_intelligence_commerce_manage', [
      'create', userId, null, businessId, JSON.stringify(commerce),
    ]);
    return result.recordset[0] || null;
  }

  async updateCommerce({ userId, commerceId, commerce }) {
    const result = await executeFunction('usp_social_intelligence_commerce_manage', [
      'update', userId, commerceId, null, JSON.stringify(commerce),
    ]);
    return result.recordset[0] || null;
  }

  async deactivateCommerce({ userId, commerceId }) {
    const result = await executeFunction('usp_social_intelligence_commerce_manage', [
      'deactivate', userId, commerceId, null, JSON.stringify({}),
    ]);
    return result.recordset[0] || null;
  }

  async listCommercePages({ userId, commerceId }) {
    const result = await executeFunction('usp_social_intelligence_commerce_page_manage', [
      'list', userId, commerceId, null, JSON.stringify({}),
    ]);
    return result.recordset;
  }

  async registerCommercePage({ userId, commerceId, page }) {
    const result = await executeFunction('usp_social_intelligence_commerce_page_manage', [
      'register', userId, commerceId, null, JSON.stringify(page),
    ]);
    return result.recordset[0] || null;
  }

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

  async getDuePages({ limit = 10 }) {
    const result = await executeFunction('usp_social_intelligence_capture_manage', [
      'due', null, null, JSON.stringify({ limit }),
    ]);
    return result.recordset;
  }

  async saveSnapshot({ pageId, snapshot }) {
    const result = await executeFunction('usp_social_intelligence_capture_manage', [
      'save', null, pageId, JSON.stringify(snapshot),
    ]);
    return result.recordset[0] || null;
  }

  async getHistory({ userId, pageId }) {
    const result = await executeFunction('usp_social_intelligence_capture_manage', [
      'history', userId, pageId, JSON.stringify({}),
    ]);
    return result.recordset;
  }
}
