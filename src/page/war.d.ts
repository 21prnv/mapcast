export type LonLat = [number, number];
export type Project = (p: LonLat) => [number, number] | null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WarEvent = { type: string; in?: number; dur?: number; out?: number; [key: string]: any };

export const WAR_TYPES: string[];
export const JET_VARIANTS: string[];
export const UNIT_VARIANTS: string[];
export const WAR_DOC: Record<string, string>;
export function expandWar(events: WarEvent[]): WarEvent[];
export function warCamera(events: WarEvent[], t: number, W: number, H: number): { dx: number; dy: number; flash: number; siren: number };
export function drawWar(ctx: CanvasRenderingContext2D, events: WarEvent[], t: number, W: number, H: number, project: Project): void;
export function drawWarScreen(ctx: CanvasRenderingContext2D, fx: { flash: number; siren: number }, W: number, H: number): void;
export function drawHud(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, o?: { title?: string; subtitle?: string; color?: string; coords?: string; right?: string; scanlines?: boolean }): void;
export function drawWarGrade(ctx: CanvasRenderingContext2D, W: number, H: number, mode: string, strength?: number): void;
