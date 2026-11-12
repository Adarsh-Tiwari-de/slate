import type { PublicHealthData, SystemHealthData } from "@slate/contracts";

export interface ProbeResult {
  status: "healthy" | "unhealthy";
  latencyMs: number | null;
}

export interface HealthProbe {
  checkPostgres(): Promise<ProbeResult>;
  checkRedis(): Promise<ProbeResult>;
}

export class HealthService {
  private readonly startedAtMs = Date.now();

  constructor(private readonly probe: HealthProbe) {}

  async getPublicHealth(): Promise<PublicHealthData> {
    const [postgres, redis] = await Promise.all([
      this.probe.checkPostgres(),
      this.probe.checkRedis(),
    ]);
    const ok = postgres.status === "healthy" && redis.status === "healthy";
    return {
      status: ok ? "ok" : "degraded",
    };
  }

  async getAdminSystemHealth(): Promise<SystemHealthData> {
    const [postgres, redis] = await Promise.all([
      this.probe.checkPostgres(),
      this.probe.checkRedis(),
    ]);
    const ok = postgres.status === "healthy" && redis.status === "healthy";
    return {
      status: ok ? "ok" : "degraded",
      checkedAt: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - this.startedAtMs) / 1000),
      services: {
        postgres,
        redis,
      },
    };
  }
}
