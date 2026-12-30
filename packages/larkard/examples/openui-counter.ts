import assert from 'node:assert/strict';
import { createEngine } from '@openuidev/channels';
import { checkCard } from '../src/index.js';
import { buildSystemPrompt, decodeInteraction, larkChannel } from '../src/openui/index.js';

const engine = createEngine(larkChannel);
const source = `root = Root([Header("Counter"), label, chart, inc])
$count = 0
label = Text("Count: " + $count)
chart = Chart("bar", ["Count"], [$count])
inc = Button("Increment", Action([@Set($count, $count + 1)]), "primary")`;

assert.ok(buildSystemPrompt().includes('Root'));

const initial = await engine.renderState(source);
const checked = checkCard(initial.output);
if (checked.errors.length > 0) throw new Error(JSON.stringify(checked.errors));

console.log(JSON.stringify(checked.card, null, 2));

const interaction = decodeInteraction({ action: { value: { openui_action: 'inc' } } });
assert.ok(interaction);
const next = await engine.applyInteraction(source, initial.state, interaction);
assert.equal(next.state.$count, 1);
console.log(`after click: count=${next.state.$count}`);
