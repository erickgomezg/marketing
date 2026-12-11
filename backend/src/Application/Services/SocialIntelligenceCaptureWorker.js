export class SocialIntelligenceCaptureWorker {
  constructor({ repository, provider, intervalMs = 300000, batchSize = 10 }) {
    this.repository=repository; this.provider=provider; this.intervalMs=intervalMs; this.batchSize=batchSize;
    this.timer=null; this.running=false;
  }
  start() {
    if(this.timer) return;
    const tick=()=>this.runOnce().catch(error=>console.error(JSON.stringify({level:'warn',event:'social_intelligence_capture_failed',code:error.code||'CAPTURE_WORKER_ERROR'})));
    this.timer=setInterval(tick,this.intervalMs); this.timer.unref(); tick();
  }
  stop() { if(this.timer) clearInterval(this.timer); this.timer=null; }
  async runOnce() {
    if(this.running) return;
    this.running=true;
    try {
      const pages=await this.repository.getDuePages({limit:this.batchSize});
      for(const page of pages) {
        const snapshot=await this.provider.capture({url:page.canonicalUrl});
        await this.repository.saveSnapshot({pageId:page.pageId,snapshot});
      }
    } finally { this.running=false; }
  }
}
