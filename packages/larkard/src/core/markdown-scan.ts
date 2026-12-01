/**
 * Markdown 文本扫描的共用工具：屏蔽代码片段、判断反斜杠转义。
 *
 * linter 的 markdown 规则（加粗空格、内联标签颜色）都按原文下标扫描，
 * 代码块 / 行内代码里的内容是字面量，必须先遮掉再判断。
 */

/** 下标处的字符是否被反斜杠转义（前面连续反斜杠为奇数个） */
export function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) count += 1;
  return count % 2 === 1;
}

/** 用等长空白遮掉行内代码与代码块，避免把代码示例里的语法当成真实语法 */
export function maskCodeSpans(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (m) => ' '.repeat(m.length))
    .replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
}
