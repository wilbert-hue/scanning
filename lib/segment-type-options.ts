/**
 * Segment types that mirror the geography tree (regions / countries).
 * Shown in the segment-type dropdown only when "Global" is selected.
 * (By State / By Country stay in processed data but are hidden unless we add them here.)
 */
export const GEO_MIRROR_SEGMENT_TYPES = ['By Region'] as const

export function isGeoMirrorSegmentType(type: string): boolean {
  return (GEO_MIRROR_SEGMENT_TYPES as readonly string[]).includes(type)
}

/**
 * Top-level macro regions only (e.g. North America, Europe) — excludes countries
 * and sub-regions that appear as children in the hierarchy graph.
 */
export function getByRegionMacroSelectableRegions(
  hierarchy: Record<string, string[]>
): string[] {
  if (!hierarchy || Object.keys(hierarchy).length === 0) return []
  const childOfAnyParent = new Set<string>()
  for (const children of Object.values(hierarchy)) {
    for (const c of children) {
      childOfAnyParent.add(c)
    }
  }
  return Object.keys(hierarchy)
    .filter((k) => !childOfAnyParent.has(k))
    .sort((a, b) => a.localeCompare(b))
}

/**
 * Filters segment type keys for the UI: hide geography-mirror types unless Global is selected.
 * Preserves a stable order: non-geo types first (alphabetically), then geo-mirror types alphabetically.
 */
export function filterSegmentTypesForGeography(
  allKeys: string[],
  geographies: string[]
): string[] {
  const showGeoMirror = geographies.includes('Global')
  const filtered = allKeys.filter((type) => {
    if (isGeoMirrorSegmentType(type)) {
      return showGeoMirror
    }
    return true
  })
  const geoMirror = filtered.filter(isGeoMirrorSegmentType).sort((a, b) => a.localeCompare(b))
  const rest = filtered.filter((t) => !isGeoMirrorSegmentType(t)).sort((a, b) => a.localeCompare(b))
  return [...rest, ...geoMirror]
}
