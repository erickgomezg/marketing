export class HttpServerMetricsProvider {
  constructor({ baseUrl = process.env.SERVER_MONITOR_URL || 'http://server-monitor:3200', timeoutMs = 5000 } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
  }

  async getMetrics() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/metrics`, { signal: controller.signal, headers: { accept: 'application/json' } });
      if (!response.ok) throw Object.assign(new Error('Server metrics unavailable'), { status: 503 });
      return await response.json();
    } catch {
      throw Object.assign(new Error('Server metrics unavailable'), { status: 503 });
    } finally {
      clearTimeout(timeout);
    }
  }
}
