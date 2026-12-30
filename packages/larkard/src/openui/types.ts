export type LarkElement = { tag: string; [key: string]: unknown };

/** OpenUI 渲染输出：飞书卡片 JSON 2.0，可直接交给 larkard checkCard 校验。 */
export type LarkCard = {
  schema: '2.0';
  config: { update_multi: true };
  header?: { title: { tag: 'plain_text'; content: string } };
  body: { elements: LarkElement[] };
};
