---
'larkard': minor
---

linter 新增 `markdown-tag-color` 规则：扫描 markdown / lark_md 内容（含 table 的 markdown 列单元格）里的 `<text_tag color=...>`，枚举外颜色（如 `grey`）告警并给出修正建议（`grey` → `neutral`）。此前这类颜色能通过 Schema 检查；网页 / 桌面端会回退成蓝色，移动端则渲染成无底色的纯文字。
