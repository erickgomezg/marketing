export class ServerMetricsProvider {
  async getMetrics() {
    throw new Error('ServerMetricsProvider.getMetrics must be implemented');
  }
}
