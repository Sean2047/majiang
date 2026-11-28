// src/ruleset/riichi/eventDelivery.ts
// TASK-014 CREATES #3 — CallPassed 延迟投递。TASK-057b §1.3：实现下沉 src/families/mahjong/eventDelivery.ts（与规则无关，港式同用），此处再导出。
export { deliverStep, EMPTY_DELIVERY } from '../../families/mahjong/eventDelivery.js';
export type { DeliveryState } from '../../families/mahjong/eventDelivery.js';
