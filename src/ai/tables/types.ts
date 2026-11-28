// src/ai/tables/types.ts —— 自举表组生成文件的数据形状（TASK-038 §1.4）；单列一文件，使 tables/index.ts 与 tableSet.ts 不成环
/**
 * 生成文件的内容：T1（agariIndex 布局 360 项）、T2（dangerIndexV1 布局，四个对手状态）、L（按 OppState 下标）、振听因子 f。
 * dangerRd1（TASK-039 §1.2，可选）：readDepth 1 读的 T2 格（非现物三档合并重拟合，同布局）；缺省 ⇒ 各 readDepth 都读 danger。
 */
export interface TableSetData {
  readonly agari: Float32Array;
  readonly danger: Float32Array;
  readonly dangerRd1?: Float32Array;
  readonly loss: readonly number[];
  readonly furitenFactor: number;
}
