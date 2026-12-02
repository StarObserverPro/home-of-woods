export type WarmupPhase =
  | 'world' | 'campModels' | 'wildlifeModels' | 'terrain' | 'valley'
  | 'forest' | 'camp' | 'lighting' | 'spawn' | 'reflectionShaders' | 'sceneShaders' | 'frame';

export interface EntryWarmup {
  readonly signal: AbortSignal;
  stage(phase: WarmupPhase): Promise<void>;
  progress(fraction: number): void;
  paint(): Promise<void>;
}
