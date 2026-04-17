"""
One-time migration: replace organ-perfusion segment taxonomy with retail self-scanning
segments from product images, preserve year series per geography, add Global geography.
"""
from __future__ import annotations

import json
import copy
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public" / "data"

REGIONS_FOR_GLOBAL = [
    "North America",
    "Europe",
    "Asia Pacific",
    "Latin America",
    "Middle East & Africa",
]

# --- Structure templates (empty leaves) ---

BY_COMPONENT: Dict[str, Any] = {
    "Hardware": {
        "Kiosk Scanner Devices": {
            "Single-plane Kiosk Scanners": {},
            "Multi-plane (Bioptic) Kiosk Scanners": {},
            "Presentation Kiosk Scanners": {},
        },
        "Dedicated / Retailer-Supplied Mobile Devices": {},
        "Smart-Cart Units": {},
        "Kiosk Terminals / Display + Controller": {},
        "Payment Units": {},
        "Kiosk Cabinet / Enclosure": {},
        "Receipt Printer": {},
        "Others (Scale / Bagging Hardware, Power & Internal Electronics, Mounting / Wiring / Minor Internal Hardware, Embedded Scan Modules, Network & Accessories)": {},
    },
    "Software": {
        "Scanning & Decoding software": {},
        "Computer Vision Software": {},
        "POS & Payment Integration Software": {},
        "Store Operations & Workflow Software": {},
        "Others (Analytics & Dashboard Software, etc.)": {},
    },
    "Services": {
        "Managed Services": {},
        "Professional Services": {},
    },
}

BY_PRODUCT_TYPE: Dict[str, Any] = {
    "Fixed-Position Self-Scanning Kiosks": {
        "Single-Plane Self-Scanning Kiosks": {},
        "Multi-Plane Self-Scanning Kiosks": {},
        "Presentation Self-Scanning Kiosks": {},
    },
    "Mobile Self-Scanning Solutions": {
        "Dedicated Mobile Self-Scanning Devices": {},
        "Smartphone-Based Self-Scanning": {},
        "Smart-Cart-Based Self-Scanning": {},
    },
}

BY_MODEL_TYPE: Dict[str, Any] = {
    "Cash Model": {},
    "Cashless Model": {},
}

BY_TECHNOLOGY: Dict[str, Any] = {
    "Barcode Scanning (1D/2D)": {},
    "RFID-Based Scanning": {},
    "Computer Vision and AI Scanning": {},
}

BY_RETAIL_FORMAT: Dict[str, Any] = {
    "Supermarkets & Hypermarkets": {},
    "Convenience Stores": {},
    "Specialty and Discount Stores": {},
    "Department Stores": {},
    "Warehouse Clubs": {},
    "Pharmacies & Drugstores": {},
}

BY_END_USER: Dict[str, Any] = {
    "Supermarkets & Grocery Chains": {},
    "Convenience & Specialty Retailers": {},
    "Department Stores & Warehouse Clubs": {},
    "Others (Pharmacies, Hospitality, Logistics, etc.)": {},
}

BY_REGION: Dict[str, Any] = {
    "North America": {"U.S.": {}, "Canada": {}},
    "Europe": {
        "U.K.": {},
        "Germany": {},
        "Italy": {},
        "France": {},
        "Spain": {},
        "Russia": {},
        "Rest of Europe": {},
    },
    "Asia Pacific": {
        "China": {},
        "India": {},
        "Japan": {},
        "South Korea": {},
        "ASEAN": {},
        "Australia": {},
        "Rest of Asia Pacific": {},
    },
    "Latin America": {
        "Brazil": {},
        "Argentina": {},
        "Mexico": {},
        "Rest of Latin America": {},
    },
    "Middle East & Africa": {
        "GCC": {},
        "South Africa": {},
        "Rest of Middle East & Africa": {},
    },
}


def collect_leaf_paths(node: Dict[str, Any], prefix: Tuple[str, ...] = ()) -> List[Tuple[str, ...]]:
    paths: List[Tuple[str, ...]] = []
    for k, v in node.items():
        p = prefix + (k,)
        if isinstance(v, dict) and len(v) > 0:
            paths.extend(collect_leaf_paths(v, p))
        else:
            paths.append(p)
    return paths


def sum_years_for_segment(obj: Dict[str, Any] | None) -> Dict[str, float]:
    if not obj:
        return {}
    out: Dict[str, float] = {}
    for _leaf, data in obj.items():
        if not isinstance(data, dict):
            continue
        for yk, val in data.items():
            if len(yk) == 4 and yk.isdigit():
                out[yk] = out.get(yk, 0.0) + float(val)
    return out


def merge_year_dicts(a: Dict[str, float], b: Dict[str, float]) -> Dict[str, float]:
    keys = set(a) | set(b)
    return {k: a.get(k, 0.0) + b.get(k, 0.0) for k in keys}


def distribute_total(
    total_by_year: Dict[str, float],
    n: int,
    round_int: bool,
) -> List[Dict[str, float]]:
    """Split each year total evenly across n buckets."""
    rows: List[Dict[str, float]] = []
    for i in range(n):
        d: Dict[str, float] = {}
        for y, t in total_by_year.items():
            v = t / n
            d[y] = round(v) if round_int else round(v, 4)
        rows.append(d)
    return rows


def fill_nested(
    template: Dict[str, Any],
    total_by_year: Dict[str, float],
    round_int: bool,
) -> Dict[str, Any]:
    leaves = collect_leaf_paths(template)
    n = len(leaves)
    if n == 0:
        return {}
    per = distribute_total(total_by_year, n, round_int)
    out = copy.deepcopy(template)

    def set_path(path: Tuple[str, ...], years: Dict[str, float]) -> None:
        cur: Any = out
        for part in path[:-1]:
            cur = cur[part]
        leaf = path[-1]
        cur[leaf] = years

    for path, yrs in zip(leaves, per):
        set_path(path, yrs)
    return out


def fill_flat(keys: List[str], total_by_year: Dict[str, float], round_int: bool) -> Dict[str, Any]:
    n = len(keys)
    per = distribute_total(total_by_year, n, round_int)
    return {k: yrs for k, yrs in zip(keys, per)}


def copy_by_country(
    old_geo: Dict[str, Any] | None,
    round_int: bool,
) -> Dict[str, Any] | None:
    if not old_geo or "By Country" not in old_geo:
        return None
    bc = old_geo["By Country"]
    if not isinstance(bc, dict):
        return None
    out: Dict[str, Any] = {}
    for country, years in bc.items():
        if isinstance(years, dict):
            out[country] = {
                k: (round(float(v)) if round_int else round(float(v), 4))
                for k, v in years.items()
                if len(k) == 4 and k.isdigit()
            }
    return out if out else None


def transform_geography(old_geo: Dict[str, Any], round_int: bool) -> Dict[str, Any]:
    by_type = old_geo.get("By Type")
    by_organ = old_geo.get("By Organ Type")
    app = old_geo.get("Application / Use Case")
    end_user = old_geo.get("By End User")

    tam_type = sum_years_for_segment(by_type if isinstance(by_type, dict) else None)
    tam_organ = sum_years_for_segment(by_organ if isinstance(by_organ, dict) else None)
    tam_app = sum_years_for_segment(app if isinstance(app, dict) else None)
    tam_end = sum_years_for_segment(end_user if isinstance(end_user, dict) else None)

    # Fallback if a block is missing
    if not tam_type:
        tam_type = tam_organ or tam_app or tam_end or {"2021": 0.0}
    if not tam_organ:
        tam_organ = tam_type
    if not tam_app:
        tam_app = tam_type
    if not tam_end:
        tam_end = tam_type

    new: Dict[str, Any] = {
        "By Component": fill_nested(BY_COMPONENT, tam_type, round_int),
        "By Product Type": fill_nested(BY_PRODUCT_TYPE, tam_organ, round_int),
        "By Model Type": fill_flat(list(BY_MODEL_TYPE.keys()), tam_app, round_int),
        "By Technology": fill_flat(list(BY_TECHNOLOGY.keys()), tam_app, round_int),
        "By Retail Format": fill_flat(list(BY_RETAIL_FORMAT.keys()), tam_app, round_int),
        "By End User": fill_nested(BY_END_USER, tam_end, round_int),
    }

    bc = copy_by_country(old_geo, round_int)
    if bc:
        new["By Country"] = bc

    return new


def sum_geographies(
    data: Dict[str, Any],
    keys: List[str],
    round_int: bool,
) -> Dict[str, Any]:
    """Add segment trees across geographies (same structure assumed)."""
    present = [data[k] for k in keys if k in data]
    if not present:
        return {}
    # Union year keys
    sample = present[0]
    # Deep merge: for each segment type, add leaf year dicts
    out: Dict[str, Any] = {}

    def add_trees(a: Dict[str, Any], b: Dict[str, Any]) -> Dict[str, Any]:
        r: Dict[str, Any] = {}
        for k in set(a) | set(b):
            va = a.get(k)
            vb = b.get(k)
            if va is None:
                r[k] = copy.deepcopy(vb)
            elif vb is None:
                r[k] = copy.deepcopy(va)
            elif isinstance(va, dict) and isinstance(vb, dict):
                if any(len(str(x)) == 4 and str(x).isdigit() for x in va.keys()):
                    merged = {}
                    for y in set(va) | set(vb):
                        if len(str(y)) == 4 and str(y).isdigit():
                            s = float(va.get(y, 0)) + float(vb.get(y, 0))
                            merged[y] = round(s) if round_int else round(s, 4)
                    r[k] = merged
                else:
                    r[k] = add_trees(va, vb)
            else:
                r[k] = copy.deepcopy(vb)
        return r

    acc = present[0]
    for t in present[1:]:
        acc = add_trees(acc, t)
    return acc


def build_segmentation_analysis() -> Dict[str, Any]:
    seg: Dict[str, Any] = {
        "By Component": copy.deepcopy(BY_COMPONENT),
        "By Product Type": copy.deepcopy(BY_PRODUCT_TYPE),
        "By Model Type": copy.deepcopy(BY_MODEL_TYPE),
        "By Technology": copy.deepcopy(BY_TECHNOLOGY),
        "By Retail Format": copy.deepcopy(BY_RETAIL_FORMAT),
        "By End User": copy.deepcopy(BY_END_USER),
        "By Region": copy.deepcopy(BY_REGION),
    }
    return {"Global": seg}


def main() -> None:
    vol_path = PUBLIC / "volume.json"
    val_path = PUBLIC / "value.json"
    seg_path = PUBLIC / "segmentation_analysis.json"

    with open(vol_path, encoding="utf-8") as f:
        volume = json.load(f)
    with open(val_path, encoding="utf-8") as f:
        value = json.load(f)

    new_vol: Dict[str, Any] = {}
    new_val: Dict[str, Any] = {}

    for geo_name, old_block in volume.items():
        new_vol[geo_name] = transform_geography(old_block, round_int=True)

    for geo_name, old_block in value.items():
        new_val[geo_name] = transform_geography(old_block, round_int=False)

    # Global = sum of major regions (avoid double-counting countries)
    g_vol = sum_geographies(new_vol, REGIONS_FOR_GLOBAL, round_int=True)
    g_val = sum_geographies(new_val, REGIONS_FOR_GLOBAL, round_int=False)
    new_vol["Global"] = g_vol
    new_val["Global"] = g_val

    with open(vol_path, "w", encoding="utf-8") as f:
        json.dump(new_vol, f, indent=2, ensure_ascii=False)
    with open(val_path, "w", encoding="utf-8") as f:
        json.dump(new_val, f, indent=2, ensure_ascii=False)
    with open(seg_path, "w", encoding="utf-8") as f:
        json.dump(build_segmentation_analysis(), f, indent=2, ensure_ascii=False)

    print("Wrote volume.json, value.json, segmentation_analysis.json")
    print("Geographies:", len(new_vol), "including Global")


if __name__ == "__main__":
    main()
