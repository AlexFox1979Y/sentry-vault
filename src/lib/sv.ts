import type { SvApi } from './api'

// Bridge к main-процессу (подставляется preload'ом)
export const sv: SvApi = (window as any).sv

export function svReady(): boolean {
  return !!(window as any).sv
}
