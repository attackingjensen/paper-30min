export type SentenceInfo = {
  unitId: string;
  length: number;
  /** 文本片段逻辑边界（atom 位置无条目，端点落入时整位纳入）。 */
  textParts: Array<{ start: number; end: number }>;
};
type BlockInfo = { blockId: string; sentenceIds: string[] };

export interface SelectionIndex {
  sentences: Map<string, SentenceInfo>;
  blocks: Map<string, BlockInfo>;
  order: Map<string, number>;
}
