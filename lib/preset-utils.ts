/**
 * Utility functions for Filter Presets
 * Handles dynamic calculation of top regions and segments
 */

import type { ComparisonData, DataRecord, FilterState } from './types'

/** Prefer the main market split used in scanning dashboards when present. */
export function getPreferredSegmentType(data: ComparisonData | null): string | null {
  if (!data?.dimensions?.segments) return null
  const keys = Object.keys(data.dimensions.segments)
  if (keys.includes('By Component')) return 'By Component'
  return keys.length > 0 ? keys[0] : null
}

/** @deprecated Use getPreferredSegmentType — kept for callers that expect the old name */
export function getFirstSegmentType(data: ComparisonData | null): string | null {
  return getPreferredSegmentType(data)
}

function getForecastYearRange(data: ComparisonData | null): [number, number] {
  if (!data?.metadata) return [2025, 2031]
  const m = data.metadata
  const fy = m.forecast_year ?? 2033
  const fyList = m.forecast_years
  const start =
    Array.isArray(fyList) && fyList.length > 0 ? fyList[0] : (m.base_year ?? 2025)
  const end = Math.max(start, fy)
  return [start, end]
}

function getHistoricalYearRange(data: ComparisonData | null): [number, number] {
  if (!data?.metadata) return [2023, 2027]
  const m = data.metadata
  const start = m.base_year ?? m.start_year ?? 2023
  const end = Math.min(start + 4, m.forecast_year ?? start + 4)
  return [Math.min(start, end), Math.max(start, end)]
}

/**
 * Calculate top regions based on market value for a specific year.
 * Tries several years (metadata base year, then common defaults) if totals are zero.
 */
export function getTopRegionsByMarketValue(
  data: ComparisonData | null,
  year?: number,
  topN: number = 3
): string[] {
  if (!data) return []

  const records = data.data.value.geography_segment_matrix
  const meta = data.metadata
  const candidateYears: number[] = []
  if (year != null) candidateYears.push(year)
  if (meta?.base_year != null) candidateYears.push(meta.base_year)
  if (meta?.historical_years?.length) {
    candidateYears.push(meta.historical_years[meta.historical_years.length - 1])
  }
  candidateYears.push(2023, 2024, 2022)
  const uniqueYears = [...new Set(candidateYears)]

  for (const y of uniqueYears) {
    const geographyTotals = new Map<string, number>()
    records.forEach((record: DataRecord) => {
      const geography = record.geography
      if (geography === 'Global') return
      const value = record.time_series[y] || 0
      geographyTotals.set(geography, (geographyTotals.get(geography) || 0) + value)
    })
    const sortedGeographies = Array.from(geographyTotals.entries())
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([g]) => g)
    if (sortedGeographies.length > 0) return sortedGeographies
  }

  const dim = data.dimensions.geographies
  const regions = dim.regions?.slice(0, topN)
  if (regions && regions.length > 0) return regions
  return (dim.all_geographies || []).filter((g) => g !== 'Global').slice(0, topN)
}

/**
 * Level-1 segment names for a segment type, aligned with the value matrix (segment_hierarchy.level_1).
 * Hierarchy JSON alone can mis-detect roots when the same label appears as a child elsewhere.
 */
export function getFirstLevelSegments(
  data: ComparisonData | null,
  segmentType: string
): string[] {
  if (!data) return []

  const matrix = data.data.value.geography_segment_matrix
  const fromMatrix = new Set<string>()
  for (const r of matrix) {
    if (r.segment_type !== segmentType) continue
    const l1 = r.segment_hierarchy?.level_1?.trim()
    if (l1) fromMatrix.add(l1)
  }
  if (fromMatrix.size > 0) return Array.from(fromMatrix).sort()

  const segmentDimension = data.dimensions.segments[segmentType]
  if (!segmentDimension) return []

  const hierarchy = segmentDimension.hierarchy || {}
  const allSegments = segmentDimension.items || []
  const allChildren = new Set(Object.values(hierarchy).flat())
  const firstLevelSegments: string[] = []

  Object.keys(hierarchy).forEach((parent) => {
    if (!allChildren.has(parent) && hierarchy[parent].length > 0) {
      firstLevelSegments.push(parent)
    }
  })

  allSegments.forEach((segment) => {
    if (!allChildren.has(segment) && !hierarchy[segment]) {
      firstLevelSegments.push(segment)
    }
  })

  return firstLevelSegments.sort()
}

/**
 * Calculate top regions based on CAGR (Compound Annual Growth Rate)
 */
export function getTopRegionsByCAGR(data: ComparisonData | null, topN: number = 2): string[] {
  if (!data) return []

  const records = data.data.value.geography_segment_matrix
  const geographyCAGRs = new Map<string, number[]>()

  records.forEach((record: DataRecord) => {
    const geography = record.geography
    if (geography === 'Global') return
    if (record.cagr !== undefined && record.cagr !== null && !Number.isNaN(record.cagr)) {
      const cagrs = geographyCAGRs.get(geography) || []
      cagrs.push(record.cagr)
      geographyCAGRs.set(geography, cagrs)
    }
  })

  const avgCAGRs = Array.from(geographyCAGRs.entries()).map(([geography, cagrs]) => ({
    geography,
    avgCAGR: cagrs.reduce((a, b) => a + b, 0) / cagrs.length,
  }))

  const sortedGeographies = avgCAGRs
    .filter((x) => x.avgCAGR !== 0)
    .sort((a, b) => b.avgCAGR - a.avgCAGR)
    .slice(0, topN)
    .map((item) => item.geography)

  if (sortedGeographies.length > 0) return sortedGeographies
  return getTopRegionsByMarketValue(data, undefined, topN)
}

/**
 * Top countries / markets by CAGR (same pool as regions — matrix geography names).
 */
export function getTopCountriesByCAGR(data: ComparisonData | null, topN: number = 5): string[] {
  if (!data) return []

  const records = data.data.value.geography_segment_matrix
  const geographyCAGRs = new Map<string, number[]>()

  records.forEach((record: DataRecord) => {
    const geography = record.geography
    if (geography === 'Global') return
    if (record.cagr !== undefined && record.cagr !== null && !Number.isNaN(record.cagr)) {
      const cagrs = geographyCAGRs.get(geography) || []
      cagrs.push(record.cagr)
      geographyCAGRs.set(geography, cagrs)
    }
  })

  const avgCAGRs = Array.from(geographyCAGRs.entries()).map(([geography, cagrs]) => ({
    geography,
    avgCAGR: cagrs.reduce((a, b) => a + b, 0) / cagrs.length,
  }))

  const sortedGeographies = avgCAGRs
    .filter((x) => x.avgCAGR !== 0)
    .sort((a, b) => b.avgCAGR - a.avgCAGR)
    .slice(0, topN)
    .map((item) => item.geography)

  if (sortedGeographies.length > 0) return sortedGeographies
  return getTopRegionsByMarketValue(data, undefined, topN)
}

export function createTopMarketFilters(data: ComparisonData | null): Partial<FilterState> {
  const metaYear = data?.metadata?.base_year ?? data?.metadata?.start_year
  const topRegions = getTopRegionsByMarketValue(data, metaYear, 3)
  const segmentType = getPreferredSegmentType(data)
  const firstLevelSegments = segmentType ? getFirstLevelSegments(data, segmentType) : []
  const [y0, y1] = getHistoricalYearRange(data)

  return {
    viewMode: 'geography-mode',
    geographies: topRegions,
    segments: firstLevelSegments,
    segmentType: segmentType || 'By Component',
    yearRange: [y0, y1],
    dataType: 'value',
  }
}

export function createGrowthLeadersFilters(data: ComparisonData | null): Partial<FilterState> {
  if (!data) {
    return {
      viewMode: 'geography-mode',
      yearRange: [2025, 2031],
      dataType: 'value',
    }
  }

  const topRegions = getTopRegionsByCAGR(data, 2)
  const segmentType = getPreferredSegmentType(data)
  const firstLevelSegments = segmentType ? getFirstLevelSegments(data, segmentType) : []
  const [y0, y1] = getForecastYearRange(data)

  return {
    viewMode: 'geography-mode',
    geographies: topRegions,
    segments: firstLevelSegments,
    segmentType: segmentType || 'By Component',
    yearRange: [y0, y1],
    dataType: 'value',
  }
}

export function createEmergingMarketsFilters(data: ComparisonData | null): Partial<FilterState> {
  if (!data) {
    return {
      viewMode: 'geography-mode',
      yearRange: [2025, 2031],
      dataType: 'value',
    }
  }

  const topCountries = getTopCountriesByCAGR(data, 5)
  const segmentType = getPreferredSegmentType(data)
  const firstLevelSegments = segmentType ? getFirstLevelSegments(data, segmentType) : []
  const [y0, y1] = getForecastYearRange(data)

  return {
    viewMode: 'geography-mode',
    geographies: topCountries,
    segments: firstLevelSegments,
    segmentType: segmentType || 'By Component',
    yearRange: [y0, y1],
    dataType: 'value',
  }
}

/** Matrix view: all major regions, full segment type, forecast window. */
export function createFullComparisonFilters(data: ComparisonData | null): Partial<FilterState> {
  if (!data) {
    return { viewMode: 'matrix', yearRange: [2023, 2027], dataType: 'value' }
  }
  const meta = data.metadata
  const start = meta.base_year ?? meta.start_year ?? 2023
  const end = meta.forecast_year ?? Math.min(start + 8, meta.years?.[meta.years.length - 1] ?? start + 10)
  const segmentType = getPreferredSegmentType(data)
  const regions = data.dimensions.geographies.regions?.slice(0, 8) || []
  const geos = regions.length > 0 ? regions : ['Global']

  return {
    viewMode: 'matrix',
    yearRange: [Math.min(start, end), Math.max(start, end)],
    dataType: 'value',
    geographies: geos,
    segments: [],
    segmentType: segmentType || 'By Component',
  }
}
