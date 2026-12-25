/** 将上游错误文本压成单行并截断，避免控制字符或超大内容进入日志与对外响应。 */
export function sanitizeSingleLine(text: string): string {
  let result = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    result += code < 0x20 || code === 0x7f ? ' ' : char;
  }
  return result.trim();
}

export function truncateText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}
