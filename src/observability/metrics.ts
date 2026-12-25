import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';

export class Metrics {
  readonly registry = new Registry();
  private readonly toolCalls: Counter<'tool' | 'result'>;
  private readonly toolDuration: Histogram<'tool'>;
  private readonly authInvalidCounter: Counter<string>;
  private readonly rateLimited: Counter<'scope'>;
  private readonly artifacts: Counter<'format'>;

  constructor(enabled: boolean) {
    if (enabled) {
      collectDefaultMetrics({ register: this.registry });
    }
    this.toolCalls = new Counter({
      name: 'sculta_tool_calls_total',
      help: 'MCP 工具调用次数',
      labelNames: ['tool', 'result'],
      registers: [this.registry],
    });
    this.toolDuration = new Histogram({
      name: 'sculta_tool_duration_seconds',
      help: 'MCP 工具调用耗时',
      labelNames: ['tool'],
      buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30],
      registers: [this.registry],
    });
    this.authInvalidCounter = new Counter({
      name: 'sculta_auth_invalid_total',
      help: '内部鉴权失败次数',
      registers: [this.registry],
    });
    this.rateLimited = new Counter({
      name: 'sculta_rate_limited_total',
      help: '限流命中次数',
      labelNames: ['scope'],
      registers: [this.registry],
    });
    this.artifacts = new Counter({
      name: 'sculta_artifacts_total',
      help: '产物生成次数',
      labelNames: ['format'],
      registers: [this.registry],
    });
  }

  toolCall(tool: string, result: 'success' | 'error'): void {
    this.toolCalls.inc({ tool, result });
  }

  observeTool(tool: string, seconds: number): void {
    this.toolDuration.observe({ tool }, seconds);
  }

  authInvalid(): void {
    this.authInvalidCounter.inc();
  }

  rateLimit(scope: string): void {
    this.rateLimited.inc({ scope });
  }

  artifact(format: string): void {
    this.artifacts.inc({ format });
  }
}
