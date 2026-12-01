/**
 * Markdown 内联 `<text_tag>` 颜色合法性检测。
 *
 * `markdown` / `lark_md` 的 content 是纯字符串，Schema 不会解析其中的内联标签，
 * 所以 `color='grey'` 这类枚举外颜色能通过 validator。客户端对未知色的容错
 * 还不一致：网页 / Electron 回退成蓝色，移动端则不套用标签皮肤（渲染成无底色的
 * 纯文字）。这属于「Schema 合法、真机渲染与意图不符」，放在 linter 而不是 validator。
 *
 * 只校验封闭枚举的 `text_tag.color`：`<font>` / `<number_tag>` 的颜色允许
 * config.style.color 自定义 key 或 rgba()（见 ColorSchema），无法静态判定。
 */

import { MarkdownTextTagColorSchema } from '../schema/markdown/enums.js';
import { isEscaped, maskCodeSpans } from './markdown-scan.js';

export interface MarkdownTagColorIssue {
  /** 标签起始 `<` 在原文中的下标 */
  index: number;
  /** 非法的颜色值 */
  value: string;
  /** 修复建议（值或写法明确时才给） */
  suggestion?: string;
  /** 截取的上下文片段，用于提示 */
  sample: string;
}

const SAMPLE_RADIUS = 12;

/** text_tag 合法颜色（与 Schema 枚举同源） */
export const TEXT_TAG_COLORS: readonly string[] =
  MarkdownTextTagColorSchema.options;
const ALLOWED_SET = new Set(TEXT_TAG_COLORS);

/** 常见误写 → 合法值。`grey` 是 text_tag 最常被误用的颜色（灰标签应写 neutral） */
const SUGGESTIONS: Record<string, string> = {
  grey: 'neutral',
  gray: 'neutral',
  default: 'blue',
};

/** 开标签：`<text_tag ...>`；闭标签 `</text_tag>` 的第二个字符是 /，不会命中 */
const OPEN_TAG = /<text_tag\b([^>]*)>/g;
/** 属性：color='x' / color="x" / color=x */
const COLOR_ATTR =
  /(?:^|\s)color\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/;

function readColor(attrs: string): string | undefined {
  const match = COLOR_ATTR.exec(attrs);
  if (!match) return undefined;
  return (match[1] ?? match[2] ?? match[3] ?? '').trim() || undefined;
}

export function findTextTagColorIssues(text: string): MarkdownTagColorIssue[] {
  const masked = maskCodeSpans(text);
  const issues: MarkdownTagColorIssue[] = [];

  for (const match of masked.matchAll(OPEN_TAG)) {
    if (isEscaped(masked, match.index)) continue;
    const value = readColor(match[1] ?? '');
    if (value === undefined || ALLOWED_SET.has(value)) continue;

    const lower = value.toLowerCase();
    const suggestion = ALLOWED_SET.has(lower) ? lower : SUGGESTIONS[lower];

    // 片段尽量带上闭标签，短标签能一眼看出是哪一处
    const close = text.indexOf('</text_tag>', match.index + match[0].length);
    const tagEnd =
      close !== -1 && close - match.index <= 80
        ? close + '</text_tag>'.length
        : match.index + match[0].length;
    const from = Math.max(0, match.index - SAMPLE_RADIUS);
    const to = Math.min(text.length, tagEnd + SAMPLE_RADIUS);
    issues.push({
      index: match.index,
      value,
      ...(suggestion ? { suggestion } : {}),
      sample: text.slice(from, to).replace(/\r?\n/g, '\\n'),
    });
  }

  return issues;
}
