import type { DataRecord } from '@/lib/types'

/**
 * All segment labels that appear in the active dataset for this segment type (leaf + hierarchy levels).
 * Used to hide picker options that exist only in Value but not Volume (or vice versa).
 */
export function collectAllowedSegmentLabelsForType(
  matrix: DataRecord[],
  segmentType: string
): Set<string> {
  const allowed = new Set<string>()
  for (const r of matrix) {
    if (r.segment_type !== segmentType) continue
    const seg = r.segment?.trim()
    if (seg) allowed.add(seg)
    const h = r.segment_hierarchy
    if (h) {
      for (const k of [h.level_1, h.level_2, h.level_3, h.level_4, h.level_5] as const) {
        const v = k?.trim()
        if (v) allowed.add(v)
      }
    }
  }
  return allowed
}

export function pruneEmptyHierarchyKeys(hierarchy: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [key, children] of Object.entries(hierarchy)) {
    if (Array.isArray(children) && children.length > 0) {
      out[key] = children
    }
  }
  return out
}

/**
 * Keep only hierarchy edges whose child label exists in `allowed` (from the active matrix).
 */
export function filterHierarchyByAllowedLabels(
  hierarchy: Record<string, string[]>,
  allowed: Set<string>
): Record<string, string[]> {
  const filtered: Record<string, string[]> = {}
  for (const [key, children] of Object.entries(hierarchy)) {
    if (!Array.isArray(children)) continue
    const next = children.filter((c) => allowed.has(c))
    if (next.length > 0) {
      filtered[key] = next
    }
  }
  return pruneEmptyHierarchyKeys(filtered)
}

/**
 * Returns a pruned hierarchy, or the original if pruning would remove everything (fail-safe).
 */
export function pruneHierarchyToAllowedLabels(
  hierarchy: Record<string, string[]>,
  allowed: Set<string>
): Record<string, string[]> {
  if (allowed.size === 0) return hierarchy
  const filtered = filterHierarchyByAllowedLabels(hierarchy, allowed)
  return Object.keys(filtered).length > 0 ? filtered : hierarchy
}
