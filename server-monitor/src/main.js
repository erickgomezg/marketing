import os from 'node:os';
import fs from 'node:fs/promises';
import http from 'node:http';
import { readPhotobookStorage } from './photobook-storage.js';

const PORT = Number(process.env.PORT || 3200);
const PROC = '/host/proc';
const ROOT = '/host/root';
const DOCKER_API_URL = (process.env.DOCKER_API_URL || 'http://docker-socket-proxy:2375').replace(/\/$/, '');
let previousCpu = null;
let previousNetwork = null;
let hostSample = { cpuPercent: null, network: null, sampledAt: null };

function parseCpu(content) {
  const line = content.split('\n').find((item) => item.startsWith('cpu '));
  if (!line) return null;
  const values = line.trim().split(/\s+/).slice(1).map(Number);
  const idle = values[3] + (values[4] || 0);
  return { total: values.reduce((sum, value) => sum + value, 0), idle };
}

function parseNetwork(content) {
  const result = {};
  for (const line of content.split('\n').slice(2)) {
    const match = line.trim().match(/^([^:]+):\s+(.*)$/);
    if (!match) continue;
    const name = match[1].trim();
    if (name === 'lo') continue;
    const values = match[2].trim().split(/\s+/).map(Number);
    if (values.length >= 9) result[name] = { rxBytes: values[0], txBytes: values[8] };
  }
  return result;
}

async function sampleHost() {
  const [cpuText, networkText] = await Promise.all([
    fs.readFile(`${PROC}/stat`, 'utf8'),
    fs.readFile(`${PROC}/net/dev`, 'utf8'),
  ]);
  const cpu = parseCpu(cpuText);
  const network = parseNetwork(networkText);
  let cpuPercent = null;
  let rxBytesPerSecond = null;
  let txBytesPerSecond = null;
  const now = Date.now();
  if (cpu && previousCpu) {
    const totalDelta = cpu.total - previousCpu.total;
    const idleDelta = cpu.idle - previousCpu.idle;
    if (totalDelta > 0) cpuPercent = Math.max(0, Math.min(100, ((totalDelta - idleDelta) / totalDelta) * 100));
  }
  if (previousNetwork && hostSample.sampledAt) {
    const elapsed = Math.max(1, (now - hostSample.sampledAt) / 1000);
    let rx = 0; let tx = 0;
    for (const [name, counters] of Object.entries(network)) {
      rx += Math.max(0, counters.rxBytes - (previousNetwork[name]?.rxBytes || counters.rxBytes));
      tx += Math.max(0, counters.txBytes - (previousNetwork[name]?.txBytes || counters.txBytes));
    }
    rxBytesPerSecond = rx / elapsed;
    txBytesPerSecond = tx / elapsed;
  }
  previousCpu = cpu;
  previousNetwork = network;
  hostSample = { cpuPercent, network: { rxBytesPerSecond, txBytesPerSecond }, sampledAt: now };
}

async function dockerRequest(path) {
  const response = await fetch(`${DOCKER_API_URL}${path}`, { signal: AbortSignal.timeout(3500) });
  if (!response.ok) throw new Error(`Docker API returned ${response.status}`);
  return response.json();
}

function containerCpu(stats) {
  const current = stats?.cpu_stats?.cpu_usage?.total_usage;
  const previous = stats?.precpu_stats?.cpu_usage?.total_usage;
  const currentSystem = stats?.cpu_stats?.system_cpu_usage;
  const previousSystem = stats?.precpu_stats?.system_cpu_usage;
  if (![current, previous, currentSystem, previousSystem].every(Number.isFinite)) return null;
  const cpuDelta = current - previous;
  const systemDelta = currentSystem - previousSystem;
  const cores = stats.cpu_stats.online_cpus || stats.cpu_stats.cpu_usage?.percpu_usage?.length || 1;
  return systemDelta > 0 && cpuDelta >= 0 ? Math.round((cpuDelta / systemDelta) * cores * 1000) / 10 : null;
}

async function getContainers() {
  const list = await dockerRequest('/containers/json?all=1');
  return Promise.all((list || []).slice(0, 80).map(async (container) => {
    let cpuPercent = null; let memory = null;
    if (container.State === 'running') {
      try {
        const stats = await dockerRequest(`/containers/${encodeURIComponent(container.Id)}/stats?stream=false`);
        cpuPercent = containerCpu(stats);
        const usage = Number(stats?.memory_stats?.usage || 0);
        const cache = Number(stats?.memory_stats?.stats?.inactive_file || stats?.memory_stats?.stats?.cache || 0);
        const used = Math.max(0, usage - cache);
        const limit = Number(stats?.memory_stats?.limit || 0);
        memory = { usedBytes: used, limitBytes: limit, percent: limit > 0 ? Math.round((used / limit) * 1000) / 10 : null };
      } catch { /* A container can stop between listing and stats. */ }
    }
    return {
      id: container.Id?.slice(0, 12),
      name: (container.Names?.[0] || '').replace(/^\//, ''),
      image: container.Image,
      state: container.State,
      status: container.Status,
      cpuPercent,
      memory,
    };
  }));
}

async function getMetrics() {
  await sampleHost();
  const [memText, uptimeText, disk, photobookStorage, containers, info] = await Promise.all([
    fs.readFile(`${PROC}/meminfo`, 'utf8'),
    fs.readFile(`${PROC}/uptime`, 'utf8'),
    fs.statfs(ROOT).catch(() => null),
    readPhotobookStorage(),
    getContainers().catch(() => null),
    dockerRequest('/info').catch(() => null),
  ]);
  const mem = Object.fromEntries([...memText.matchAll(/^(MemTotal|MemAvailable|MemFree|Buffers|Cached):\s+(\d+)\s+kB/gm)].map((match) => [match[1], Number(match[2]) * 1024]));
  const totalMemory = mem.MemTotal || 0;
  const availableMemory = mem.MemAvailable ?? (mem.MemFree || 0) + (mem.Buffers || 0) + (mem.Cached || 0);
  const usedMemory = Math.max(0, totalMemory - availableMemory);
  const diskTotal = disk ? Number(disk.blocks) * Number(disk.bsize) : null;
  const diskFree = disk ? Number(disk.bavail) * Number(disk.bsize) : null;
  const uptimeSeconds = Number(uptimeText.trim().split(/\s+/)[0]) || os.uptime();
  return {
    host: {
      hostname: info?.Name || os.hostname(),
      platform: info?.OperatingSystem || os.platform(),
      architecture: info?.Architecture || os.arch(),
      cpuCount: info?.NCPU || os.cpus().length,
      cpuPercent: hostSample.cpuPercent,
      memory: { totalBytes: totalMemory, usedBytes: usedMemory, availableBytes: availableMemory, percent: totalMemory ? Math.round((usedMemory / totalMemory) * 1000) / 10 : null },
      disk: { totalBytes: diskTotal, freeBytes: diskFree, usedBytes: diskTotal !== null && diskFree !== null ? diskTotal - diskFree : null, percent: diskTotal ? Math.round(((diskTotal - diskFree) / diskTotal) * 1000) / 10 : null },
      photobookStorage,
      network: hostSample.network,
      uptimeSeconds: Math.floor(uptimeSeconds),
    },
    docker: { available: Array.isArray(containers), containers: containers || [], version: info?.ServerVersion || null },
    sampledAt: new Date().toISOString(),
  };
}

const server = http.createServer(async (request, response) => {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET') { response.writeHead(405).end(JSON.stringify({ error: 'Method not allowed' })); return; }
  if (request.url === '/health') { response.writeHead(200).end(JSON.stringify({ status: 'ok' })); return; }
  if (request.url !== '/metrics') { response.writeHead(404).end(JSON.stringify({ error: 'Not found' })); return; }
  try {
    const metrics = await getMetrics();
    response.writeHead(200).end(JSON.stringify(metrics));
  } catch {
    response.writeHead(503).end(JSON.stringify({ error: 'Server metrics unavailable' }));
  }
});
server.listen(PORT, '0.0.0.0');
const sampleTimer = setInterval(() => sampleHost().catch(() => {}), 5000);
sampleTimer.unref();
function shutdown() { clearInterval(sampleTimer); server.close(() => process.exit(0)); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
