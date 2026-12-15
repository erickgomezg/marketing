export class HybridSocialPageInspector {
  constructor({ staticInspector, dynamicInspector }) {
    this.staticInspector = staticInspector;
    this.dynamicInspector = dynamicInspector;
  }

  async inspect(input) {
    const staticResult = await this.staticInspector.inspect(input);

    // A robots denial, unavailable robots file, network error or other failure
    // must never trigger a second attempt through a different browser engine.
    if (staticResult?.status !== 'captured') return staticResult;

    const metadata = staticResult.metadata || {};
    const hasUsefulMetadata = Boolean(
      metadata.title || metadata.ogTitle || metadata.description
      || metadata.ogType || metadata.ogImage
    );

    if (hasUsefulMetadata) return staticResult;

    const dynamicResult = await this.dynamicInspector.inspect(input);
    return {
      ...dynamicResult,
      captureStrategy: 'playwright_fallback',
      staticAttempt: {
        status: staticResult.status,
        httpStatus: staticResult.httpStatus ?? null,
        htmlBytes: staticResult.htmlBytes ?? null,
      },
    };
  }
}
