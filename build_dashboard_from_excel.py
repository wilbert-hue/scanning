"""
Build public/data/value.json, volume.json, segmentation_analysis.json from:
  Dataset - Global Retail Self-Scanning Solutions Market.xlsx

Rules (avoid double counting):
  - Each Mastersheet row is one leaf series; values are taken as-is (no rollups).
  - Global geography uses the Excel "Global" row only — never replaced by summing regions.
  - Cross-tab series live ONLY under segment type "Cross Value" (same type name in value
    and volume JSON; volume file holds unit series for that type).
  - Main segment types (By Component, …) never include Cross rows; Cross Mastersheet is
    ingested separately from Mastersheet.

Requires: pip install pandas openpyxl
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple

import pandas as pd

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public" / "data"
EXCEL = ROOT / "Dataset - Global Retail Self-Scanning Solutions Market.xlsx"

YEAR_COL_START = 5  # 0-based: column with first year
YEAR_START = 2021
YEAR_END = 2033


def _is_year_leaf(d: Any) -> bool:
    if not isinstance(d, dict) or not d:
        return False
    keys = list(d.keys())
    return all(isinstance(k, str) and re.fullmatch(r"\d{4}", k) for k in keys)


def structure_from_values(obj: Any) -> Any:
    """Replace year leaves with {} for segmentation template."""
    if not isinstance(obj, dict):
        return {}
    if _is_year_leaf(obj):
        return {}
    return {k: structure_from_values(v) for k, v in obj.items()}


def normalize_path(parts: List[str]) -> List[str]:
    """Drop empty parts and collapse consecutive duplicates (Excel often repeats leaf label)."""
    out: List[str] = []
    for p in parts:
        s = str(p).strip()
        if not s:
            continue
        if not out or s != out[-1]:
            out.append(s)
    return out


# Cross Value × Technology repeats these labels under Fixed-Position vs Mobile — suffix Mobile branch for unique JSON keys / UI selection.
CROSS_DUPLICATE_TECH_LABELS = frozenset(
    {
        "Barcode-Based Fixed Kiosks",
        "RFID-Based Fixed Kiosks",
        "Computer Vision / AI-Based Fixed Kiosks",
    }
)
MOBILE_SELF_SCANNING_PARENT = "Mobile Self-Scanning Solutions"


def suffix_cross_mobile_duplicate_labels(parts: List[str]) -> List[str]:
    """If segment name is duplicated under Mobile, append ' (Mobile)' to the child key (matches app filter logic)."""
    if len(parts) < 2:
        return parts
    out = list(parts)
    if out[0] == MOBILE_SELF_SCANNING_PARENT and out[1] in CROSS_DUPLICATE_TECH_LABELS:
        out[1] = f"{out[1]} (Mobile)"
    return out


def deep_set_leaf(
    root: Dict[str, Any],
    path: List[str],
    years: Dict[str, float],
    *,
    path_key: Tuple[str, ...],
    seen: Dict[Tuple[str, ...], Dict[str, float]],
) -> None:
    if not path:
        raise ValueError("empty path")
    cur: Any = root
    for key in path[:-1]:
        if key not in cur or not isinstance(cur[key], dict):
            cur[key] = {}
        nxt = cur[key]
        if _is_year_leaf(nxt):
            raise ValueError(f"path/parent conflict: year leaf at {key!r}")
        cur = nxt
    leaf_key = path[-1]
    if leaf_key in cur and isinstance(cur[leaf_key], dict) and _is_year_leaf(cur[leaf_key]):
        prev = cur[leaf_key]
        if prev != years:
            raise ValueError(f"duplicate leaf path {path_key!r}: conflicting years")
        return
    if leaf_key in cur and not _is_year_leaf(cur[leaf_key]):
        raise ValueError(f"path not leaf: {path_key!r} -> {leaf_key!r}")
    cur[leaf_key] = years
    seen[path_key] = years


def row_years(row: pd.Series) -> Dict[str, float]:
    """Year columns are contiguous from YEAR_COL_START (2021 … 2033)."""
    out: Dict[str, float] = {}
    for yi, y in enumerate(range(YEAR_START, YEAR_END + 1)):
        ci = YEAR_COL_START + yi
        if ci >= len(row):
            break
        v = row.iloc[ci]
        if pd.isna(v):
            continue
        out[str(y)] = float(v)
    return out


def parse_mastersheet_section(
    df: pd.DataFrame,
    start_row: int,
    end_row: int,
    *,
    round_int: bool,
) -> Dict[str, Any]:
    """Rows [start_row, end_row) — exclusive end. Cols: Region, Segment, Sub x3, years."""
    block = df.iloc[start_row:end_row].copy()
    out: Dict[str, Any] = {}
    seen: Dict[Tuple[str, ...], Dict[str, float]] = {}

    for _, row in block.iterrows():
        geo = row.iloc[0]
        seg_type = row.iloc[1]
        if pd.isna(geo) or pd.isna(seg_type):
            continue
        geo_s = str(geo).strip()
        seg_s = str(seg_type).strip()
        parts = normalize_path(
            [row.iloc[2], row.iloc[3], row.iloc[4]]
        )
        if not parts:
            continue
        years = row_years(row)
        if not years:
            continue
        if round_int:
            years = {k: round(v) for k, v in years.items()}
        else:
            years = {k: round(v, 10) for k, v in years.items()}

        path = [seg_s] + parts
        pk = (geo_s, *path)
        if geo_s not in out:
            out[geo_s] = {}
        deep_set_leaf(out[geo_s], path, years, path_key=pk, seen=seen)
    return out


def parse_cross_mastersheet(
    df: pd.DataFrame,
    value_start: int,
    value_end: int,
    *,
    round_int: bool,
) -> Dict[str, Any]:
    """
    Cross Mastersheet: header row immediately before data (Region, Segment, ...).
    Rows [value_start, value_end) are Value; Volume section follows same layout.
    We nest under segment type CROSS_SEGMENT_TYPE only.
    """
    block = df.iloc[value_start:value_end].copy()
    out: Dict[str, Any] = {}
    seen: Dict[Tuple[str, ...], Dict[str, float]] = {}
    CROSS = "Cross Value"

    for _, row in block.iterrows():
        geo = row.iloc[0]
        cross_seg = row.iloc[1]  # e.g. Cross - By Product Type By Technology
        if pd.isna(geo) or pd.isna(cross_seg):
            continue
        geo_s = str(geo).strip()
        cross_s = str(cross_seg).strip()
        sub = suffix_cross_mobile_duplicate_labels(
            normalize_path([row.iloc[2], row.iloc[3], row.iloc[4]])
        )
        if not sub:
            continue
        years = row_years(row)
        if not years:
            continue
        if round_int:
            years = {k: round(v) for k, v in years.items()}
        else:
            years = {k: round(v, 10) for k, v in years.items()}

        path = [CROSS, cross_s] + sub
        pk = (geo_s, *path)
        if geo_s not in out:
            out[geo_s] = {}
        deep_set_leaf(out[geo_s], path, years, path_key=pk, seen=seen)
    return out


def merge_geo_trees(a: Dict[str, Any], b: Dict[str, Any]) -> Dict[str, Any]:
    """Merge top-level geography dicts; deep-merge segment trees."""
    out = dict(a)
    for g, tree in b.items():
        if g not in out:
            out[g] = tree
            continue
        out[g] = merge_segment_trees(out[g], tree)
    return out


def merge_segment_trees(x: Dict[str, Any], y: Dict[str, Any]) -> Dict[str, Any]:
    if _is_year_leaf(x) or _is_year_leaf(y):
        raise ValueError("merge conflict: year leaf")
    r = dict(x)
    for k, v in y.items():
        if k not in r:
            r[k] = v
            continue
        if _is_year_leaf(r[k]) or _is_year_leaf(v):
            raise ValueError(f"merge conflict at {k!r}")
        r[k] = merge_segment_trees(r[k], v)
    return r


def main() -> None:
    if not EXCEL.is_file():
        raise SystemExit(f"Missing Excel file: {EXCEL}")

    df_master = pd.read_excel(EXCEL, sheet_name="Mastersheet", header=None)
    df_cross = pd.read_excel(EXCEL, sheet_name="Cross Mastersheet", header=None)

    # Mastersheet: Value rows 3..1443 (0-indexed), header at 2; Volume at 1446+ (header 1445)
    val_main = parse_mastersheet_section(df_master, 3, 1444, round_int=False)
    vol_main = parse_mastersheet_section(df_master, 1446, len(df_master), round_int=True)

    # Cross Mastersheet: Value 4..1898, Volume 1901..end (header rows before each)
    val_cross = parse_cross_mastersheet(df_cross, 4, 1898, round_int=False)
    vol_cross = parse_cross_mastersheet(df_cross, 1900, len(df_cross), round_int=True)

    value_data = merge_geo_trees(val_main, val_cross)
    volume_data = merge_geo_trees(vol_main, vol_cross)

    # Segmentation: structure mirrors value tree (no numbers), all geographies
    seg = {geo: structure_from_values(tree) for geo, tree in value_data.items()}

    PUBLIC.mkdir(parents=True, exist_ok=True)
    with open(PUBLIC / "value.json", "w", encoding="utf-8") as f:
        json.dump(value_data, f, indent=2, ensure_ascii=False)
    with open(PUBLIC / "volume.json", "w", encoding="utf-8") as f:
        json.dump(volume_data, f, indent=2, ensure_ascii=False)
    with open(PUBLIC / "segmentation_analysis.json", "w", encoding="utf-8") as f:
        json.dump(seg, f, indent=2, ensure_ascii=False)

    print("Wrote", PUBLIC / "value.json", PUBLIC / "volume.json", PUBLIC / "segmentation_analysis.json")
    print("Geographies:", len(value_data), sorted(value_data.keys())[:8], "...")
    print("Top-level keys Global:", list(value_data.get("Global", {}).keys()))


if __name__ == "__main__":
    main()
