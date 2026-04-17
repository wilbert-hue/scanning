'use client'

import { useState, useEffect, useMemo } from 'react'
import { ChevronRight, X } from 'lucide-react'

interface CascadeFilterProps {
  hierarchy: Record<string, string[]>
  selectedPath: string[]
  onSelectionChange: (path: string[]) => void
  maxLevels?: number
  placeholder?: string
}

interface LevelOption {
  value: string
  label: string
  hasChildren: boolean
}

export function CascadeFilter({
  hierarchy,
  selectedPath,
  onSelectionChange,
  maxLevels = 5,
  placeholder = 'Select...'
}: CascadeFilterProps) {
  const [currentPath, setCurrentPath] = useState<string[]>(selectedPath || [])

  // Sync with external selectedPath changes
  useEffect(() => {
    setCurrentPath(selectedPath || [])
  }, [selectedPath])

  /** Children of the node at `pathPrefix` (path from root to that node, inclusive). */
  const childrenAtPath = (pathPrefix: string[]): string[] => {
    if (pathPrefix.length === 0) return []
    const key = pathPrefix.join('::')
    const children = hierarchy[key]
    if (!children || !Array.isArray(children) || children.length === 0) return []
    return children
  }

  /**
   * Whether this node has further levels. Pass a full path `string[]` from the hierarchy root;
   * a single `string` is treated as a one-segment path (root) for backward compatibility.
   */
  const hasRealChildren = (pathOrSegment: string | string[]): boolean => {
    const pathPrefix = Array.isArray(pathOrSegment) ? pathOrSegment : [pathOrSegment]
    const children = childrenAtPath(pathPrefix)
    if (children.length === 0) return false
    const last = pathPrefix[pathPrefix.length - 1]
    if (children.length === 1 && children[0] === last) return false
    return true
  }

  // Get options for a specific level based on current path
  const getLevelOptions = (level: number): LevelOption[] => {
    if (Object.keys(hierarchy).length === 0) {
      return []
    }

    if (level === 0) {
      // Roots = single-segment keys (path keys use "::") that are not plain child names elsewhere
      const allChildren = new Set<string>()
      const selfReferencingItems = new Set<string>()

      Object.entries(hierarchy).forEach(([parent, children]) => {
        if (Array.isArray(children)) {
          children.forEach(child => {
            if (child === parent && children.length === 1) {
              selfReferencingItems.add(child)
            } else {
              allChildren.add(child)
            }
          })
        }
      })

      const roots = Object.keys(hierarchy).filter(key => {
        if (key.includes('::')) return false
        return !allChildren.has(key) || selfReferencingItems.has(key)
      })

      const finalRoots = roots.length > 0 ? roots : Object.keys(hierarchy).filter(k => !k.includes('::'))

      const seen = new Set<string>()
      const uniqueOptions: LevelOption[] = []

      finalRoots.forEach(root => {
        if (!seen.has(root)) {
          seen.add(root)
          uniqueOptions.push({
            value: root,
            label: root,
            hasChildren: hasRealChildren([root])
          })
        }
      })

      return uniqueOptions
    }

    // Deeper levels: children are keyed only by full path to parent (no ambiguous label fallback)
    const pathToParent = currentPath.slice(0, level)
    if (pathToParent.length === 0) return []

    const finalChildren = childrenAtPath(pathToParent).filter(
      (child: string) => child !== pathToParent[pathToParent.length - 1]
    )

    const seen = new Set<string>()
    const uniqueOptions: LevelOption[] = []

    finalChildren.forEach((child: string) => {
      if (!seen.has(child)) {
        seen.add(child)
        const pathToChild = [...pathToParent, child]
        uniqueOptions.push({
          value: child,
          label: child,
          hasChildren: hasRealChildren(pathToChild)
        })
      }
    })

    return uniqueOptions
  }

  // Determine how many levels to show based on data
  const getMaxAvailableLevels = (): number => {
    if (Object.keys(hierarchy).length === 0) {
      return 0
    }

    const allChildren = new Set<string>()
    Object.values(hierarchy).forEach(children => {
      if (Array.isArray(children)) {
        children.forEach((child: string) => allChildren.add(child))
      }
    })
    const roots = Object.keys(hierarchy).filter(
      k => !k.includes('::') && (!allChildren.has(k) || (hierarchy[k]?.length === 1 && hierarchy[k]![0] === k))
    )
    const finalRoots =
      roots.length > 0 ? roots : Object.keys(hierarchy).filter(k => !k.includes('::'))

    let maxDropdownLevels = 0

    const walk = (pathPrefix: string[], depth: number) => {
      if (depth > maxLevels) return
      const kids = childrenAtPath(pathPrefix)
      if (kids.length === 0) {
        maxDropdownLevels = Math.max(maxDropdownLevels, depth)
        return
      }
      maxDropdownLevels = Math.max(maxDropdownLevels, depth + 1)
      kids.forEach(child => {
        walk([...pathPrefix, child], depth + 1)
      })
    }

    finalRoots.forEach(root => walk([root], 1))

    return Math.min(Math.max(maxDropdownLevels, 1), maxLevels)
  }

  const maxAvailableLevels = useMemo(() => getMaxAvailableLevels(), [hierarchy, maxLevels])

  // Handle selection at a specific level
  const handleLevelSelect = (level: number, value: string) => {
    const newPath = [...currentPath.slice(0, level), value]
    
    // Clear any selections beyond this level
    setCurrentPath(newPath)
    onSelectionChange(newPath)
  }

  // Clear selection at a specific level and all below it
  const handleClearLevel = (level: number) => {
    const newPath = currentPath.slice(0, level)
    setCurrentPath(newPath)
    onSelectionChange(newPath)
  }

  // Clear all selections
  const handleClearAll = () => {
    setCurrentPath([])
    onSelectionChange([])
  }

  // Check if a level should be shown
  const shouldShowLevel = (level: number): boolean => {
    if (level === 0) return true
    // Show level N if level N-1 has a selection AND that selection has real children
    if (currentPath.length < level || currentPath[level - 1] === '') {
      return false
    }
    const pathToParent = currentPath.slice(0, level)
    return hasRealChildren(pathToParent)
  }

  // Get the selected value for display
  const getSelectedValue = (): string => {
    if (currentPath.length === 0) return ''
    return currentPath[currentPath.length - 1]
  }

  return (
    <div className="space-y-3">
      {/* Cascade Level Selectors */}
      <div className="space-y-2">
        {maxAvailableLevels > 0 && Array.from({ length: maxAvailableLevels }).map((_, levelIndex) => {
          const level = levelIndex
          const showLevel = shouldShowLevel(level)
          
          if (!showLevel) return null

          const options = getLevelOptions(level)
          const selectedValue = currentPath[level] || ''
          const hasSelection = selectedValue !== ''

          return (
            <div key={level} className="space-y-1">
              {hasSelection && (
                <div className="flex justify-end">
                  <button
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      handleClearLevel(level)
                    }}
                    className="text-xs text-red-600 hover:text-red-800 flex items-center gap-1"
                    title="Clear this and below"
                  >
                    <X className="h-3 w-3" />
                    Clear
                  </button>
                </div>
              )}

              <select
                value={selectedValue}
                onChange={(e) => {
                  if (e.target.value) {
                    handleLevelSelect(level, e.target.value)
                  } else {
                    handleClearLevel(level)
                  }
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm text-black bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                disabled={options.length === 0}
              >
                <option value="">
                  {options.length === 0
                    ? 'No options available'
                    : level === 0
                      ? placeholder
                      : `Select sub-segment ${level + 1}...`}
                </option>
                {options.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                    {option.hasChildren && ' →'}
                  </option>
                ))}
              </select>
              
              {/* Show arrow indicator if there's a selection and it has real children */}
              {hasSelection && hasRealChildren(currentPath.slice(0, level + 1)) && (
                <div className="flex justify-center py-1">
                  <ChevronRight className="h-4 w-4 text-black" />
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Selected Path Display */}
      {currentPath.length > 0 && (
        <div className="p-2 bg-blue-50 rounded-md border border-blue-200">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-medium text-blue-900">Selected Path:</span>
            <button
              onClick={handleClearAll}
              className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1"
            >
              <X className="h-3 w-3" />
              Clear All
            </button>
          </div>
          <div className="text-xs text-blue-800">
            {currentPath.map((segment, index) => (
              <span key={index}>
                <span className="font-medium">{segment}</span>
                {index < currentPath.length - 1 && (
                  <ChevronRight className="h-3 w-3 inline mx-1 text-blue-600" />
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Info message if no hierarchy */}
      {Object.keys(hierarchy).length === 0 && (
        <div className="p-2 bg-yellow-50 rounded-md border border-yellow-200 text-xs text-yellow-800">
          No hierarchical data available for this segment type.
        </div>
      )}
    </div>
  )
}

