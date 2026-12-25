/** MCP 工具成功结果的报文：content.text 与 structuredContent 各持一份同一份 payload。 */
export type McpToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
};

/** 构造 MCP 工具成功结果；响应预算按该报文计量。 */
export function mcpToolResult(payload: Record<string, unknown>): McpToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

/** 计算最终报文的 UTF-8 字节数，作为 256KB 响应预算的唯一计量口径。 */
export function wireBytes(payload: unknown): number {
  return Buffer.byteLength(JSON.stringify(payload), 'utf8');
}
