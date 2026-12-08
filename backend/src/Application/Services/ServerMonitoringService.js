export class ServerMonitoringService {
  constructor({ metricsProvider }) {
    this.metricsProvider = metricsProvider;
  }

  async getMetrics() {
    return this.metricsProvider.getMetrics();
  }
}
