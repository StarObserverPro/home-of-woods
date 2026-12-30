import {transportLocation,carryMethod} from './transport-location.ts';
import {validateHarvest} from './harvest.ts';
import {validateAttachedItems} from './item-attachment-contract.ts';
import type { AttachmentRegistry } from './item-attachment-contract.ts';
import { assertItemJson, withoutFields } from './item-data.ts';
import type { ExtensibleRecord } from './item-data.ts';
import { canonicalJson } from './save-digest.ts';
export const INVENTORY_SCHEMA_VERSION = 6 as const;
import {canonicalInstances} from './owned-items.ts';
import type {OwnedItem} from './owned-items.ts';
import { ITEM_CATALOG, isStableId } from './item-catalog.ts';
import type { ItemCatalog } from './item-catalog.ts';
import { WEATHER_RULES } from '../content/weather.ts';
import { isWeatherWood, readWoodCondition, validateWoodCondition } from './wood-condition.ts';
import type { WoodCondition } from './wood-condition.ts';

export type WoodSpec = ExtensibleRecord & { lengthMm: number; thicknessMm: number; straightness: 'straight' | 'curved' | 'crooked' };
export type WoodBatch = ExtensibleRecord & { spec: WoodSpec | null; measureId: 'piece'; amountPerPiece: number; reserved: boolean };
export type StackIdentity = ExtensibleRecord & { itemId: string; qualityId: string; wood?: WoodBatch; woodCondition?: WoodCondition };
function checkWood(raw: unknown): asserts raw is WoodBatch {
  if (!isRecord(raw)) throw new Error('Invalid wood batch');
  if (raw.measureId !== 'piece' || raw.amountPerPiece !== 1 || typeof raw.reserved !== 'boolean') throw new Error('Invalid wood measurement');
  if (raw.spec !== null) {
    if (!isRecord(raw.spec)) throw new Error('Invalid wood spec');
    const v = raw.spec;
    if (![v.lengthMm, v.thicknessMm].every(n => Number.isSafeInteger(n) && (n as number) > 0) || !['straight', 'curved', 'crooked'].includes(v.straightness as string)) throw new Error('Invalid wood dimensions');
  }
}
export function validateWood(raw: unknown): WoodBatch {
  assertItemJson(raw);
  checkWood(raw);
  return structuredClone(raw);
}
export const woodBatch = (spec: WoodSpec | null): WoodBatch => ({ spec, measureId: 'piece', amountPerPiece: 1, reserved: false });
export function woodSpecSnapshot(stack: StackIdentity): WoodSpec | undefined {
  const spec = stack.wood?.spec;
  if (spec) return { lengthMm: spec.lengthMm, thicknessMm: spec.thicknessMm, straightness: spec.straightness };
}
export type InventoryStack = StackIdentity & { quantity: number };
export type InventoryState = ExtensibleRecord & { schemaVersion: typeof INVENTORY_SCHEMA_VERSION; revision: number; stacks: InventoryStack[]; instances?: OwnedItem[] };
export type InventoryDelta = StackIdentity & { delta: number };
/** Dynamic humidity, quantity and command delta do not change the stable batch identity. */
function identityFields(stack: StackIdentity): StackIdentity {
  const identity = withoutFields(stack, ['quantity', 'delta', 'woodCondition']);
  if (Object.hasOwn(stack, 'wood')) checkWood(stack.wood);
  transportLocation(identity);
  if (Object.hasOwn(identity, 'harvest')) validateHarvest(identity.harvest);
  return identity as StackIdentity;
}
export function stackIdentity(stack: StackIdentity): StackIdentity {
  assertItemJson(stack);
  return structuredClone(identityFields(stack));
}
export function stackKey(stack: StackIdentity): string {
  assertItemJson(stack);
  return canonicalJson(identityFields(stack));
}
export const createInventory = (): InventoryState => ({ schemaVersion: INVENTORY_SCHEMA_VERSION, revision: 0, stacks: [] });
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) throw new Error('Unknown or missing inventory fields');
}
/** Input has passed assertItemJson. Keep the keys local to this operation, never on mutable items. */
function indexStacks(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Invalid inventory stacks');
  const stacks = new Map<string, InventoryStack>();
  let total = 0;
  for (const raw of value) {
    if (!isRecord(raw)) throw new Error('Invalid inventory stack');
    if (Object.hasOwn(raw, 'delta')) throw new Error('Transaction delta is not stored item data');
    if (!isStableId(raw.itemId) || !isStableId(raw.qualityId) || !Number.isSafeInteger(raw.quantity) || (raw.quantity as number) < 0) throw new Error('Invalid inventory identity or quantity');
    const condition = Object.hasOwn(raw, 'woodCondition') ? validateWoodCondition(raw.woodCondition) : undefined;
    const identity = identityFields(raw as StackIdentity), key = canonicalJson(identity);
    if (stacks.has(key)) throw new Error('Duplicate inventory stack identity');
    const quantity = raw.quantity as number;
    stacks.set(key, { ...identity, quantity, ...(condition ? { woodCondition: condition } : {}) });
    total += quantity;
    if (!Number.isSafeInteger(total)) throw new Error('Inventory total overflow');
  }
  return stacks;
}
function orderedStacks(index: Map<string, InventoryStack>) {
  return [...index.keys()].sort().map(key => index.get(key)!).filter(stack => stack.quantity > 0);
}
/** Structural validation never consults the live catalog or discards unknown IDs. */
export function canonicalStacks(value: unknown): InventoryStack[] {
  assertItemJson(value);
  return structuredClone(orderedStacks(indexStacks(value)));
}
function indexInventory(state: InventoryState, registry?: AttachmentRegistry) {
  if (!isRecord(state)) throw new Error('Invalid inventory state');
  assertItemJson(state);
  carryMethod(state.carryMode);
  if (state.schemaVersion !== INVENTORY_SCHEMA_VERSION || !Number.isSafeInteger(state.revision) || state.revision < 0) throw new Error('Unsupported inventory state');
  const instances = Object.hasOwn(state, 'instances') ? canonicalInstances(state.instances) : undefined;
  if (instances) validateAttachedItems(instances, registry);
  return { stacks: indexStacks(state.stacks), instances };
}
function snapshot(state: InventoryState, { stacks, instances }: ReturnType<typeof indexInventory>): InventoryState {
  const { instances: _original, ...rest } = state;
  const copy = structuredClone({ ...rest, stacks: orderedStacks(stacks) });
  return instances ? { ...copy, instances } : copy;
}
export function canonicalInventory(state: InventoryState, registry?: AttachmentRegistry) {
  return snapshot(state, indexInventory(state, registry));
}
export function validateInventory(state: InventoryState) {
  return canonicalInventory(state).stacks;
}
export function inventoryCount(state: InventoryState, itemId: string, qualityId?: string) {
  return state.stacks.reduce((sum, stack) => sum + (stack.itemId === itemId && (qualityId === undefined || stack.qualityId === qualityId) ? stack.quantity : 0), 0);
}
export function inventoryTypeCount(state: InventoryState, typeId: string, catalog: ItemCatalog = ITEM_CATALOG) {
  return state.stacks.reduce((sum, stack) => sum + (catalog.items.get(stack.itemId)?.typeId === typeId ? stack.quantity : 0), 0);
}
export const recognizedStack = (stack: StackIdentity, catalog: ItemCatalog = ITEM_CATALOG) =>
  catalog.items.has(stack.itemId) && catalog.qualities.has(stack.qualityId);

/** Build the complete result first. A failed line cannot debit any other line. */
export function inventoryTransaction(state: InventoryState, deltas: readonly InventoryDelta[], catalog: ItemCatalog = ITEM_CATALOG, expectedRevision = state.revision): InventoryState {
  const index = indexInventory(state), next = index.stacks;
  if (state.revision !== expectedRevision || !Number.isSafeInteger(state.revision + 1)) throw new Error('Stale or exhausted inventory revision');
  const debits = new Map<string, number>();
  const credits = [];
  for (const line of deltas) {
    assertItemJson(line);
    if (!isStableId(line.itemId) || !isStableId(line.qualityId) || !Number.isSafeInteger(line.delta) || !recognizedStack(line, catalog)) throw new Error('Unrecognized inventory transaction');
    if (line.wood && catalog.items.get(line.itemId)?.category!=='wood')throw new Error('Wood metadata on non-wood item');
    if (line.delta > 0 && catalog.items.get(line.itemId)!.status !== 'active') throw new Error('Inactive item cannot be awarded');
    if (Object.hasOwn(line, 'woodCondition')) validateWoodCondition(line.woodCondition);
    const identity = identityFields(line), key = canonicalJson(identity);
    if (line.delta > 0) credits.push({ line, identity, key });
    if (line.delta < 0) {
      const debit = (debits.get(key) ?? 0) - line.delta;
      if (!Number.isSafeInteger(debit)) throw new Error('Inventory debit overflow');
      debits.set(key, debit);
    }
  }
  for (const [key, debit] of debits) if ((next.get(key)?.quantity ?? 0) < debit) throw new Error('Insufficient inventory inputs');
  for (const [key, debit] of debits) {
    const stack = next.get(key)!;
    next.set(key, { ...stack, quantity: stack.quantity - debit });
  }
  let nextLot = 1;
  for (const credit of credits) {
    const { line } = credit;
    let { identity, key } = credit;
    let existing = next.get(key);
    const condition = isWeatherWood(line) && (line.woodCondition || existing?.woodCondition) ? readWoodCondition(line) : undefined;
    if (condition && existing?.quantity && Math.abs(readWoodCondition(existing).moisture - condition.moisture) > WEATHER_RULES.distinctBatchDifference) {
      // A newly returned wet piece stays separate from an existing dry pile.
      do {
        identity = { ...credit.identity, woodLot: `weather-${state.revision + 1}-${nextLot++}` };
        key = canonicalJson(identity);
      } while (next.has(key));
      existing = undefined;
    }
    const priorQuantity = existing?.quantity ?? 0, quantity = priorQuantity + line.delta;
    if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Insufficient or invalid inventory quantity');
    const prior = existing ? readWoodCondition(existing) : condition;
    const woodCondition = condition && prior ? {
      moisture: (prior.moisture * priorQuantity + condition.moisture * line.delta) / quantity,
      snow: (prior.snow * priorQuantity + condition.snow * line.delta) / quantity,
    } : undefined;
    next.set(key, { ...identity, quantity, ...(woodCondition ? { woodCondition } : {}) });
  }
  const result = snapshot(state, index);
  result.revision++;
  if (!Number.isSafeInteger(result.stacks.reduce((sum, stack) => sum + stack.quantity, 0))) throw new Error('Inventory total overflow');
  // Separate legal lines can still exceed the complete save's JSON depth or size budget.
  assertItemJson(result);
  return result;
}
export function inventoryCandidate(state: InventoryState, itemId: string, delta: number, qualityId: string, catalog: ItemCatalog = ITEM_CATALOG) {
  return inventoryTransaction(state, [{ itemId, qualityId, delta }], catalog);
}

