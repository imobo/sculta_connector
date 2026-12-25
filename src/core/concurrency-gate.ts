import { ScultaConnectorError } from '../contracts/errors.js';

export interface ConcurrencyGateOptions {
  perUserMax: number;
  globalMax: number;
}

/**
 * 单副本进程内的并发闸：限制每用户与全局同时执行的 sculta-server 计算任务。
 * JS 单线程下检查与占位同步完成，释放放在 finally，确保异常时计数不泄漏。
 */
export class ConcurrencyGate {
  private readonly activeByUser = new Map<string, number>();
  private activeTotal = 0;

  constructor(private readonly options: ConcurrencyGateOptions) {}

  async run<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const userActive = this.activeByUser.get(userId) ?? 0;
    if (userActive >= this.options.perUserMax) {
      throw new ScultaConnectorError('RATE_LIMITED', '当前用户并发调用过多，请稍后重试', {
        details: { scope: 'user', limit: this.options.perUserMax },
      });
    }
    if (this.activeTotal >= this.options.globalMax) {
      throw new ScultaConnectorError('RATE_LIMITED', '服务繁忙，请稍后重试', {
        details: { scope: 'global', limit: this.options.globalMax },
      });
    }

    this.activeByUser.set(userId, userActive + 1);
    this.activeTotal += 1;
    try {
      return await operation();
    } finally {
      const remaining = (this.activeByUser.get(userId) ?? 1) - 1;
      if (remaining <= 0) {
        this.activeByUser.delete(userId);
      } else {
        this.activeByUser.set(userId, remaining);
      }
      this.activeTotal -= 1;
    }
  }
}
