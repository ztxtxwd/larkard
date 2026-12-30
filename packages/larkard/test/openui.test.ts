import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createEngine } from '@openuidev/channels';
import { checkCard } from '../src/index.js';
import { buildSystemPrompt, decodeInteraction, larkChannel } from '../src/openui/index.js';

const engine = createEngine(larkChannel);
const counter = `root = Root([Header("Counter"), label, inc])
$count = 0
label = Text("Count: " + $count)
inc = Button("Increment", Action([@Set($count, $count + 1)]), "primary")`;
const form = `root = Root([editor, result])
$title = "001"
$tags = ["a"]
$saved = ""
editor = Form("Save", [TextInput("Title", $title), MultiSelect("Tags", $tags, [Option("a", "A"), Option("b", "B")])], Action([@Set($saved, $title)]))
result = Text($saved)`;
const event = (id: string, fields: Record<string, unknown> = {}) => ({
  event: { action: { value: { openui_action: id }, ...fields } },
});

describe('larkard/openui', () => {
  it('renders a Card 2.0 envelope and native callback button', async () => {
    const result = await engine.renderState(counter);
    assert.equal(result.output.schema, '2.0');
    assert.deepEqual(result.output.config, { update_multi: true });
    assert.equal(result.output.header?.title.content, 'Counter');
    assert.equal(result.text, 'Counter');
    assert.deepEqual(result.output.body.elements[1], {
      tag: 'button',
      text: { tag: 'plain_text', content: 'Increment' },
      type: 'primary',
      behaviors: [{ type: 'callback', value: { openui_action: 'inc' } }],
    });
    const next = await engine.applyInteraction(
      counter,
      result.state,
      decodeInteraction(event('inc')),
    );
    assert.equal(next.state.$count, 1);
    assert.equal(next.output.body.elements[0].content, 'Count: 1');
  });

  it('preserves string input values and re-renders selected state', async () => {
    const source = `root = Root([choice, input])
$status = "a"
$title = "001"
choice = Select("Status", $status, [Option("a", "A"), Option("b", "B")])
input = TextInput("Title", $title)`;
    const initial = await engine.renderState(source);
    const selected = await engine.applyInteraction(
      source,
      initial.state,
      decodeInteraction(event('choice', { option: 'b' })),
    );
    assert.equal(selected.state.$status, 'b');
    assert.equal(selected.output.body.elements[0].initial_option, 'b');
    const edited = await engine.applyInteraction(
      source,
      selected.state,
      decodeInteraction(event('input', { input_value: '002' })),
    );
    assert.equal(edited.state.$title, '002');
    assert.equal(edited.output.body.elements[1].default_value, '002');
  });

  it('patches form fields before executing the submit action', async () => {
    const initial = await engine.renderState(form);
    const container = initial.output.body.elements[0];
    assert.equal(container.tag, 'form');
    const fields = container.elements as Record<string, any>[];
    assert.equal(fields[0].name, '$title');
    assert.equal(fields[0].behaviors, undefined);
    assert.deepEqual(fields[1].selected_values, ['a']);
    assert.equal(fields[2].form_action_type, 'submit');
    const next = await engine.applyInteraction(
      form,
      initial.state,
      decodeInteraction(
        event('editor', {
          form_value: { $title: '003', $tags: ['b'], ignored: 'not state' },
        }),
      ),
    );
    assert.equal(next.state.$title, '003');
    assert.equal(next.state.$saved, '003');
    assert.deepEqual(next.state.$tags, ['b']);
    assert.equal(next.state.ignored, undefined);
  });

  it('renders columns and action rows as native column_set', async () => {
    const result = await engine.renderState(
      'root = Root([Columns([Column([Text("Left")]), Column([Text("Right")])]), Actions([Button("OK"), LinkButton("Docs", "https://open.feishu.cn")])])',
    );
    assert.equal(result.output.body.elements[0].tag, 'column_set');
    const columns = result.output.body.elements[1].columns as Record<string, any>[];
    assert.equal(columns[0].elements[0].width, 'fill');
    assert.equal(columns[1].elements[0].behaviors[0].type, 'open_url');
  });

  it('rejects unrelated payloads and filters unsafe patch keys', () => {
    for (const value of [null, [], {}, { action: {} }, event('')])
      assert.equal(decodeInteraction(value), undefined);
    assert.deepEqual(
      decodeInteraction({ action: { value: { openui_action: 'x' }, checked: false } }),
      { actionId: 'x', value: false },
    );
    assert.deepEqual(decodeInteraction(event('x', { options: [] })), { actionId: 'x', value: [] });
    assert.deepEqual(
      decodeInteraction(
        event('x', {
          form_value: JSON.parse('{"__proto__":{},"$x":"001","$invalid-key":"x","$nested":{}}'),
        }),
      ),
      { actionId: 'x', patch: { $x: '001' } },
    );
  });

  it('renders an error card for invalid source and a fallback for empty cards', async () => {
    const invalid = await engine.renderState('not a program');
    assert.equal(invalid.output.schema, '2.0');
    assert.equal(invalid.text, 'Could not render UI');
    const empty = await engine.renderState('root = Root([])');
    assert.equal(empty.output.body.elements.length, 1);
  });

  it('refreshes queries and runs submit mutations only on interaction', async () => {
    const calls: string[] = [];
    const live = createEngine(larkChannel, {
      toolProvider: {
        async callTool(name) {
          calls.push(name);
          return name === 'count'
            ? { total: calls.filter((call) => call === 'save').length }
            : { ok: true };
        },
      },
    });
    const source = `root = Root([Text("Saved: " + count.total), submit])
$title = ""
count = Query("count", {}, {total: 0})
save = Mutation("save", {title: $title})
submit = Form("Save", [TextInput("Title", $title)], Action([@Run(save)]))`;
    const initial = await live.renderState(source);
    assert.deepEqual(calls, ['count']);
    const next = await live.applyInteraction(
      source,
      initial.state,
      decodeInteraction(event('submit', { form_value: { $title: 'Issue' } })),
    );
    assert.equal(calls.filter((call) => call === 'save').length, 1);
    assert.equal(next.output.body.elements[0].content, 'Saved: 1');
  });

  it('matches the complete Card 2.0 form contract', async () => {
    const { output } = await engine.renderState(form);
    assert.deepEqual(output, {
      schema: '2.0',
      config: { update_multi: true },
      body: {
        elements: [
          {
            tag: 'form',
            name: 'editor',
            elements: [
              {
                tag: 'input',
                name: '$title',
                label: { tag: 'plain_text', content: 'Title' },
                input_type: 'text',
                default_value: '001',
              },
              {
                tag: 'multi_select_static',
                name: '$tags',
                placeholder: { tag: 'plain_text', content: 'Tags' },
                options: [
                  { text: { tag: 'plain_text', content: 'A' }, value: 'a' },
                  { text: { tag: 'plain_text', content: 'B' }, value: 'b' },
                ],
                selected_values: ['a'],
              },
              {
                tag: 'button',
                name: 'editor_submit',
                text: { tag: 'plain_text', content: 'Save' },
                form_action_type: 'submit',
                behaviors: [{ type: 'callback', value: { openui_action: 'editor' } }],
              },
            ],
          },
          { tag: 'markdown', content: '' },
        ],
      },
    });
  });

  it('avoids invalid elements for empty actions and empty options', async () => {
    const result = await engine.renderState(
      'root = Root([Actions([]), Select("Empty", $choice, [])])\n$choice = ""',
    );
    assert.deepEqual(result.output.body.elements, [{ tag: 'markdown', content: 'OpenUI message' }]);
  });

  it('omits stale selection values without changing state', async () => {
    const source = `root = Root([Select("Choice", $choice, [Option("a", "A")]), editor])
$choice = "removed"
$tags = ["a", "removed"]
editor = Form("Save", [MultiSelect("Tags", $tags, [Option("a", "A")])])`;
    const result = await engine.renderState(source);
    assert.equal(result.output.body.elements[0].initial_option, undefined);
    assert.deepEqual((result.output.body.elements[1].elements as any[])[0].selected_values, ['a']);
    assert.equal(result.state.$choice, 'removed');
    assert.deepEqual(result.state.$tags, ['a', 'removed']);
  });

  it('preserves empty strings and arrays when clearing form values', async () => {
    const initial = await engine.renderState(form);
    const result = await engine.applyInteraction(
      form,
      initial.state,
      decodeInteraction(event('editor', { form_value: { $title: '', $tags: [] } })),
    );
    assert.equal(result.state.$title, '');
    assert.equal(result.state.$saved, '');
    assert.deepEqual(result.state.$tags, []);
  });

  it('rejects duplicate form bindings', async () => {
    await assert.rejects(
      engine.renderState(
        'root = Root([Form("Save", [TextInput("One", $title), TextInput("Two", $title)])])\n$title = ""',
      ),
      /distinct variables/,
    );
  });

  it('clips callback, link and submit labels to the platform limit', async () => {
    const label = 'x'.repeat(101);
    const result = await engine.renderState(
      `root = Root([Button("${label}"), LinkButton("${label}", "https://open.feishu.cn"), Form("${label}", [])])`,
    );
    assert.equal((result.output.body.elements[0].text as any).content.length, 100);
    assert.equal((result.output.body.elements[1].text as any).content.length, 100);
    assert.equal((result.output.body.elements[2].elements as any[])[0].text.content.length, 100);
  });

  it('renders Chart as a native Feishu VChart spec', async () => {
    const source =
      'root = Root([Header("Issues"), Chart("bar", ["Todo", "Doing", "Done"], [5, 3, 8], "Issues by state", "Issues", "Status", "Count")])';
    const result = await engine.renderState(source);
    assert.equal(result.output.body.elements.length, 1);
    assert.deepEqual(result.output.body.elements[0], {
      tag: 'chart',
      chart_spec: {
        type: 'bar',
        data: [
          {
            id: 'data',
            values: [
              { label: 'Todo', value: 5, series: 'Issues' },
              { label: 'Doing', value: 3, series: 'Issues' },
              { label: 'Done', value: 8, series: 'Issues' },
            ],
          },
        ],
        xField: 'label',
        yField: 'value',
        seriesField: 'series',
        legends: { visible: true, orient: 'bottom' },
        axes: [
          { orient: 'bottom', type: 'band', title: { visible: true, text: 'Status' } },
          { orient: 'left', type: 'linear', title: { visible: true, text: 'Count' } },
        ],
        title: { visible: true, text: 'Issues by state' },
      },
    });
    assert.deepEqual(checkCard(result.output).errors, []);
  });

  it('maps pie, line and area charts with their own VChart fields', async () => {
    const pie = await engine.renderState(
      'root = Root([Chart("pie", ["A", "B", "C"], [1, 2, 0], "Share", "Series")])',
    );
    assert.deepEqual((pie.output.body.elements[0] as any).chart_spec, {
      type: 'pie',
      data: [
        {
          id: 'data',
          values: [
            { label: 'A', value: 1 },
            { label: 'B', value: 2 },
          ],
        },
      ],
      categoryField: 'label',
      valueField: 'value',
      title: { visible: true, text: 'Share' },
    });
    const line = await engine.renderState(
      'root = Root([Chart("line", ["Mon", "Tue"], [1, 2])])',
    );
    assert.deepEqual((line.output.body.elements[0] as any).chart_spec, {
      type: 'line',
      data: [
        {
          id: 'data',
          values: [
            { label: 'Mon', value: 1 },
            { label: 'Tue', value: 2 },
          ],
        },
      ],
      xField: 'label',
      yField: 'value',
    });
    const area = await engine.renderState(
      'root = Root([Chart("area", ["A"], [3], "Trend", undefined, "Time", "Value")])',
    );
    assert.deepEqual((area.output.body.elements[0] as any).chart_spec, {
      type: 'area',
      data: [{ id: 'data', values: [{ label: 'A', value: 3 }] }],
      xField: 'label',
      yField: 'value',
      axes: [
        { orient: 'bottom', type: 'band', title: { visible: true, text: 'Time' } },
        { orient: 'left', type: 'linear', title: { visible: true, text: 'Value' } },
      ],
      title: { visible: true, text: 'Trend' },
    });
  });

  it('handles chart edge cases without producing invalid elements', async () => {
    const short = await engine.renderState(
      'root = Root([Chart("bar", ["A"], [1, 2]), Chart("radar", ["B"], [3]), Chart("bar", ["C"], [])])',
    );
    const elements = short.output.body.elements as any[];
    assert.equal(elements.length, 2);
    assert.equal(elements[0].chart_spec.data[0].values.length, 1);
    assert.equal(elements[1].chart_spec.type, 'bar');

    const empty = await engine.renderState('root = Root([Chart("bar", ["C"], [])])');
    assert.deepEqual(empty.output.body.elements, [
      { tag: 'markdown', content: 'OpenUI message' },
    ]);
  });

  it('allows Chart inside Columns and re-renders it after a state change', async () => {
    const columns = await engine.renderState(
      'root = Root([Columns([Column([Chart("bar", ["A"], [1])])])])',
    );
    assert.equal((columns.output.body.elements[0] as any).columns[0].elements[0].tag, 'chart');
    assert.deepEqual(checkCard(columns.output).errors, []);

    const source = `root = Root([Chart("bar", ["Count"], [$count]), inc])
$count = 1
inc = Button("Increment", Action([@Set($count, $count + 1)]))`;
    const initial = await engine.renderState(source);
    assert.equal(
      (initial.output.body.elements[0] as any).chart_spec.data[0].values[0].value,
      1,
    );
    const next = await engine.applyInteraction(
      source,
      initial.state,
      decodeInteraction(event('inc')),
    );
    assert.equal(
      (next.output.body.elements[0] as any).chart_spec.data[0].values[0].value,
      2,
    );
  });

  it('enables tools in the prompt only when provided', () => {
    const prompt = buildSystemPrompt();
    assert.ok(prompt.includes('Form'));
    assert.ok(prompt.includes('Chart'));
    assert.ok(!prompt.includes('Images, charts'));
    assert.ok(buildSystemPrompt(undefined, ['Use concise labels.']).includes('Use concise labels.'));
  });

  it('renders cards that pass larkard checkCard', async () => {
    for (const source of [counter, form]) {
      const { output } = await engine.renderState(source);
      const checked = checkCard(output);
      assert.deepEqual(checked.errors, []);
    }
  });
});
