import type { ChannelLibrary, RenderFn } from '@openuidev/channels';
import { defineBlockComponent } from '@openuidev/channels';
import type { ElementNode, ToolSpec } from '@openuidev/lang-core';
import { createLibrary, markReactive } from '@openuidev/lang-core';
import * as z from 'zod';
import type { LarkCard, LarkElement } from './types.js';

const def = (name: string, props: any, description: string, render: RenderFn) =>
  defineBlockComponent({ name, props, description, render });
const data = (name: string, props: any, description: string) =>
  def(name, props, description, () => []);
const reactive = (schema: any) => {
  markReactive(schema);
  return schema;
};
const text = (value: unknown) => (value == null ? '' : String(value));
const plain = (value: unknown) => ({ tag: 'plain_text', content: text(value) });
const isElement = (value: any): value is ElementNode => value?.type === 'element';
const callback = (actionId: string) => [{ type: 'callback', value: { openui_action: actionId } }];

const Header = def(
  'Header',
  z.object({ text: z.string() }),
  'The card title. Use at most one Header, directly inside Root.',
  ({ props }) => [{ tag: 'openui_header', title: plain(props.text) }],
);
const Text = def(
  'Text',
  z.object({ text: z.string() }),
  'A paragraph supporting Feishu card markdown.',
  ({ props }) => [{ tag: 'markdown', content: text(props.text) }],
);
const Markdown = def(
  'Markdown',
  z.object({ text: z.string() }),
  'Multiline Feishu card markdown.',
  ({ props }) => [{ tag: 'markdown', content: text(props.text) }],
);
const Divider = def('Divider', z.object({}), 'A horizontal divider.', () => [{ tag: 'hr' }]);
const chartTypes = new Set(['bar', 'line', 'pie', 'area']);
const Chart = def(
  'Chart',
  z.object({
    type: z.string(),
    labels: z.array(z.string()),
    values: z.array(z.number()),
    title: z.string().optional(),
    series: z.string().optional(),
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
  }),
  'A chart rendered natively by Feishu/Lark with VChart. type is "bar", "line", "pie", or "area". labels and values are parallel arrays. Optional: title, series (legend name for cartesian charts), xLabel and yLabel (axis titles). e.g. Chart("bar", ["Todo","Doing","Done"], [5,3,8], "Issues by state").',
  ({ props }) => {
    const requested = text(props.type).toLowerCase();
    const type = chartTypes.has(requested) ? requested : 'bar';
    const rawLabels = Array.isArray(props.labels) ? props.labels : [];
    const rawValues = Array.isArray(props.values) ? props.values : [];
    const rows: Array<Record<string, unknown>> = [];
    const count = Math.min(rawLabels.length, rawValues.length);
    for (let i = 0; i < count; i++) {
      const value = Number(rawValues[i]);
      if (!Number.isFinite(value)) continue;
      if (type === 'pie' && value <= 0) continue;
      rows.push({ label: text(rawLabels[i]), value });
    }
    if (!rows.length) return [];

    const title = props.title != null ? text(props.title) : '';
    const series = props.series != null ? text(props.series) : '';
    const xLabel = props.xLabel != null ? text(props.xLabel) : '';
    const yLabel = props.yLabel != null ? text(props.yLabel) : '';

    const spec: Record<string, unknown> = {
      type,
      data: [{ id: 'data', values: rows }],
    };
    if (type === 'pie') {
      spec.categoryField = 'label';
      spec.valueField = 'value';
    } else {
      spec.xField = 'label';
      spec.yField = 'value';
      if (series) {
        for (const row of rows) row.series = series;
        spec.seriesField = 'series';
        spec.legends = { visible: true, orient: 'bottom' };
      }
      if (xLabel || yLabel) {
        spec.axes = [
          {
            orient: 'bottom',
            type: 'band',
            ...(xLabel ? { title: { visible: true, text: xLabel } } : {}),
          },
          {
            orient: 'left',
            type: 'linear',
            ...(yLabel ? { title: { visible: true, text: yLabel } } : {}),
          },
        ];
      }
    }
    if (title) spec.title = { visible: true, text: title };
    return [{ tag: 'chart', chart_spec: spec }];
  },
);
const Button = def(
  'Button',
  z.object({
    label: z.string(),
    action: z.any().optional(),
    style: z.enum(['default', 'primary', 'danger']).optional(),
  }),
  'A callback button. Optional action: Action([@Set(...), @Run(...)]).',
  ({ props, node, ctx }) => {
    const id = ctx.idFor(node);
    if (props.action?.steps) ctx.registerAction(id, { kind: 'action', plan: props.action });
    return [
      {
        tag: 'button',
        text: plain(text(props.label).slice(0, 100)),
        type: props.style ?? 'default',
        behaviors: callback(id),
      },
    ];
  },
);
const LinkButton = def(
  'LinkButton',
  z.object({ label: z.string(), url: z.string().url() }),
  'A button opening a known URL; does not change card state.',
  ({ props }) => [
    {
      tag: 'button',
      text: plain(text(props.label).slice(0, 100)),
      behaviors: [{ type: 'open_url', default_url: props.url }],
    },
  ],
);
const Actions = def(
  'Actions',
  z.object({ items: z.array(z.union([Button.ref, LinkButton.ref])) }),
  'A row of buttons, rendered as equal-width columns.',
  ({ props, ctx }) => {
    const columns = (props.items ?? [])
      .map((item: unknown) => ({
        tag: 'column',
        width: 'weighted',
        weight: 1,
        elements: ctx.walk(item).map((element: any) => ({ ...element, width: 'fill' })),
      }))
      .filter((column: any) => column.elements.length);
    return columns.length ? [{ tag: 'column_set', flex_mode: 'none', columns }] : [];
  },
);
const Option = data(
  'Option',
  z.object({ value: z.string(), label: z.string() }),
  'One option for Select or MultiSelect.',
);
const selectProps = (multiple: boolean) =>
  z.object({
    label: z.string(),
    value: reactive(multiple ? z.array(z.string()) : z.string()),
    options: z.array(Option.ref),
  });
const selectRender =
  (multiple: boolean): RenderFn =>
  ({ props, node, ctx }) => {
    const target = ctx.bindTarget(props.value);
    if (!target) return [];
    const id = ctx.idFor(node);
    ctx.registerAction(id, { kind: 'input', target });
    const options = (props.options ?? []).filter(isElement).map((option: any) => ({
      text: plain(option.props.label),
      value: text(option.props.value),
    }));
    if (!options.length) return [];
    const values = options.map((option: any) => option.value);
    const current = ctx.state[target];
    return [
      {
        tag: multiple ? 'multi_select_static' : 'select_static',
        name: target,
        placeholder: plain(props.label),
        options,
        behaviors: callback(id),
        ...(multiple
          ? {
              selected_values: Array.isArray(current)
                ? current.filter((value) => values.includes(value))
                : [],
            }
          : values.includes(current)
            ? { initial_option: current }
            : {}),
      },
    ];
  };
const Select = def(
  'Select',
  selectProps(false),
  'A single-choice dropdown bound to a $variable: Select("Status", $status, [Option("open", "Open")]).',
  selectRender(false),
);
const MultiSelect = def(
  'MultiSelect',
  selectProps(true),
  'A multiple-choice dropdown bound to an array $variable. Only use inside Form.',
  selectRender(true),
);
const inputRender =
  (multiline: boolean): RenderFn =>
  ({ props, node, ctx }) => {
    const target = ctx.bindTarget(props.value);
    if (!target) return [];
    const id = ctx.idFor(node);
    ctx.registerAction(id, { kind: 'input', target });
    return [
      {
        tag: 'input',
        name: target,
        label: plain(props.label),
        input_type: multiline ? 'multiline_text' : 'text',
        default_value: text(ctx.state[target]),
        behaviors: callback(id),
      },
    ];
  };
const inputProps = () => z.object({ label: z.string(), value: reactive(z.string()) });
const TextInput = def(
  'TextInput',
  inputProps(),
  'A text input bound to a string $variable.',
  inputRender(false),
);
const TextArea = def(
  'TextArea',
  inputProps(),
  'A multiline input bound to a string $variable.',
  inputRender(true),
);
const Column = data(
  'Column',
  z.object({
    children: z.array(
      z.union([
        Text.ref,
        Markdown.ref,
        Divider.ref,
        Chart.ref,
        Button.ref,
        LinkButton.ref,
        Actions.ref,
        Select.ref,
        TextInput.ref,
        TextArea.ref,
      ]),
    ),
  }),
  'A column inside Columns; no Header, MultiSelect or Form.',
);
const Columns = def(
  'Columns',
  z.object({ items: z.array(Column.ref).min(1) }),
  'Equal-width columns containing content or buttons.',
  ({ props, ctx }) => [
    {
      tag: 'column_set',
      flex_mode: 'none',
      columns: (props.items ?? []).filter(isElement).map((column: any) => ({
        tag: 'column',
        width: 'weighted',
        weight: 1,
        elements: ctx.walk(column.props.children),
      })),
    },
  ],
);
const Form = def(
  'Form',
  z.object({
    submit: z.string(),
    children: z.array(z.union([TextInput.ref, TextArea.ref, Select.ref, MultiSelect.ref])),
    action: z.any().optional(),
  }),
  'An inline form. Form(submitLabel, fields, action). Submission updates bound variables before running the action. Do not nest forms.',
  ({ props, node, ctx }) => {
    const id = ctx.idFor(node);
    if (props.action?.steps) ctx.registerAction(id, { kind: 'action', plan: props.action });
    const fields = ctx.walk(props.children).map((element: any) => {
      const field = { ...element };
      delete field.behaviors;
      return field;
    });
    const names = fields.map((field) => field.name);
    if (new Set(names).size !== names.length)
      throw new Error('Form fields must bind to distinct variables');
    return [
      {
        tag: 'form',
        name: id,
        elements: [
          ...fields,
          {
            tag: 'button',
            name: `${id}_submit`,
            text: plain(text(props.submit).slice(0, 100)),
            form_action_type: 'submit',
            behaviors: callback(id),
          },
        ],
      },
    ];
  },
);
const Root = def(
  'Root',
  z.object({
    children: z.array(
      z.union([
        Header.ref,
        Text.ref,
        Markdown.ref,
        Divider.ref,
        Chart.ref,
        Columns.ref,
        Button.ref,
        LinkButton.ref,
        Actions.ref,
        Select.ref,
        TextInput.ref,
        TextArea.ref,
        Form.ref,
      ]),
    ),
  }),
  'The root of one Feishu/Lark Card JSON 2.0 message: root = Root([...]).',
  ({ props, ctx }) => ctx.walk(props.children),
);

export const library = createLibrary({
  root: 'Root',
  components: [
    Header,
    Text,
    Markdown,
    Divider,
    Chart,
    Column,
    Columns,
    Button,
    LinkButton,
    Actions,
    Option,
    Select,
    MultiSelect,
    TextInput,
    TextArea,
    Form,
    Root,
  ],
});

export const larkChannel: ChannelLibrary<LarkCard> = {
  library: library as any,
  finalize(items) {
    const elements = items as LarkElement[];
    const header = elements.find((element) => element.tag === 'openui_header');
    const body = elements.filter((element) => element.tag !== 'openui_header');
    return {
      output: {
        schema: '2.0',
        config: { update_multi: true },
        ...(header
          ? {
              header: {
                title: header.title as NonNullable<LarkCard['header']>['title'],
              },
            }
          : {}),
        body: { elements: body.length ? body : [{ tag: 'markdown', content: 'OpenUI message' }] },
      } as LarkCard,
      text:
        text((header?.title as any)?.content) ||
        text(body.find((element) => element.tag === 'markdown')?.content) ||
        'OpenUI message',
    };
  },
  errorMessage() {
    return {
      output: {
        schema: '2.0',
        config: { update_multi: true },
        body: { elements: [{ tag: 'markdown', content: 'Could not render UI' }] },
      } as LarkCard,
      text: 'Could not render UI',
    };
  },
};

export function buildSystemPrompt(tools?: ToolSpec[], extraRules: string[] = []): string {
  return library.prompt({
    bindings: true,
    toolCalls: !!tools?.length,
    tools,
    additionalRules: [
      'Write each assignment on its own top-level line; arrays contain references or inline components, never assignments.',
      'Define root = Root([...]). Use one Header directly in Root, never in columns or forms.',
      'Cards use shared per-message state. Inputs bind to $variables; forms submit all their fields before running their action.',
      'Query and Mutation must be top-level statements. Use exact fields from tool output signatures.',
      'Use Chart for data visuals; it renders as a native Feishu VChart component. Images, nested forms and streaming are not supported.',
      ...extraRules,
    ],
  });
}
export const systemPrompt = buildSystemPrompt();
