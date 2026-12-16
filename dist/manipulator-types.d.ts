export type Vec3 = [number, number, number];
export type Quaternion = [number, number, number, number];
export type Handle = 'move' | 'depth' | 'roll' | 'pitch' | 'yaw' | 'uniform' | 'width' | 'height';

export interface ManipulatorState {
  mode: 'object' | 'decal';
  /** World-space pivot, quaternion (x, y, z, w), and full box dimensions. */
  position: Vec3;
  rotation: Quaternion;
  scale: Vec3;
  meshIndex?: number;
}
export interface SurfaceHit {
  point: Vec3;
  normal: Vec3;
  meshIndex: number;
}
export interface ManipulatorBindings {
  read(): ManipulatorState | null;
  onChange(next: ManipulatorState): void;
  onEnd(): void;
  onStamp(): Promise<void>;
  surfaceAt(clientX: number, clientY: number): SurfaceHit | null;
}
