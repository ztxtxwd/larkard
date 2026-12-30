import type { Interaction, Snapshot } from '@openuidev/channels';

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function decodeInteraction(payload: unknown): Interaction | undefined {
  if (!object(payload)) return undefined;
  const event = object(payload.event) ? payload.event : payload;
  if (!object(event.action) || !object(event.action.value)) return undefined;
  const action = event.action;
  const actionId = (action.value as Record<string, unknown>).openui_action;
  if (typeof actionId !== 'string' || !actionId) return undefined;
  if (object(action.form_value)) {
    const patch: Snapshot = {};
    for (const [name, value] of Object.entries(action.form_value)) {
      if (!/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
      if (
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        typeof value === 'number' ||
        (Array.isArray(value) && value.every((item) => typeof item === 'string'))
      ) {
        patch[name] = value;
      }
    }
    return { actionId, patch };
  }
  if (typeof action.option === 'string') return { actionId, value: action.option };
  if (Array.isArray(action.options) && action.options.every((value) => typeof value === 'string'))
    return { actionId, value: action.options };
  if (typeof action.input_value === 'string') return { actionId, value: action.input_value };
  if (typeof action.checked === 'boolean') return { actionId, value: action.checked };
  return { actionId };
}
