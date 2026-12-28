export const FRAMES: { raw?: string; panels?: string[]; out: string; caption: string }[];
export const DEVICES: Record<
  string,
  { w: number; h: number; band: number; frame: number; font: number; radius: number; panels: number[] }
>;
