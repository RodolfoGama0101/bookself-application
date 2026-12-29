export function resolveSafeTopInset(params: {
  insetsTop: number;
  platformOs: string;
  statusBarHeight?: number | null;
}): number {
  if (params.platformOs === 'android') {
    return Math.max(params.insetsTop, params.statusBarHeight ?? 0);
  }
  return Math.max(0, params.insetsTop);
}
