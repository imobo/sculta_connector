import type { InspectInput, InspectResult } from '../contracts/types.js';
import type { GatewayCallOptions, InspectServicePort, ScultaGateway } from './ports.js';

/** inspect 深模块：把平台可发现的语言规范查询收敛为只读的 topic 取数。 */
export class InspectService implements InspectServicePort {
  constructor(private readonly gateway: ScultaGateway) {}

  async inspect(input: InspectInput, options?: GatewayCallOptions): Promise<InspectResult> {
    const spec = await this.gateway.spec(input.topic, options);
    return { topic: input.topic ?? null, spec };
  }
}
