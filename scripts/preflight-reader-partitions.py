"""Manifest-only conservative preflight for a bounded nonpublishing reader rehearsal."""
import re
from pathlib import PurePosixPath

CAP = 1_000_000_000
MAX_PARTITIONS = 512
MAX_CLAIMS = 200_000
# The matching writer uses ./ prefixes, directory trailing slash, USTAR and 20-block records.
MAX_PATH = 97
PARTITION = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}')
ROUTE = re.compile(r"(?:statute|appendix)/[a-z0-9_.\-/]+/index\.html")
ASSET = re.compile(r"_astro/[A-Za-z0-9][A-Za-z0-9._-]*")
SHA = re.compile(r"[a-f0-9]{64}")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def exact_map(value, keys):
    require(type(value) is dict and value.keys() == set(keys), "invalid manifest fields")
    return value


def unique_list(values, label):
    require(type(values) is list and all(type(v) is str for v in values), f"invalid {label}")
    require(len(values) == len(set(values)), f"duplicate {label}")
    return set(values)


def check_path(path):
    require(type(path) is str and len(path) <= MAX_PATH and path.isascii()
            and all(part not in ("", ".", "..") for part in path.split("/")),
            "outside bounded USTAR path scope")


def check_entry(entry):
    exact_map(entry, ("sha256", "bytes"))
    require(type(entry["sha256"]) is str and SHA.fullmatch(entry["sha256"])
            and type(entry["bytes"]) is int and 0 < entry["bytes"] <= CAP, "bad member metadata")


def preflight(plan, partitions):
    """Validate decoded, size-bounded manifests against an independently pinned plan.

    Claims are not actual file bytes. The caller must bound raw JSON and reject duplicate keys.
    Projection applies to GNU tar style ./ names, trailing directory slash and 20-block USTAR records.
    """
    exact_map(plan, ("edition", "recipe", "cap", "partitions"))
    require(type(plan["edition"]) is str and re.fullmatch(r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}", plan["edition"])
            and type(plan["recipe"]) is str and SHA.fullmatch(plan["recipe"])
            and type(plan["cap"]) is int and 0 < plan["cap"] <= CAP
            and type(plan["partitions"]) is dict and 1 <= len(plan["partitions"]) <= MAX_PARTITIONS, "invalid independent plan")
    require(type(partitions) is list and len(partitions) <= MAX_PARTITIONS, "invalid partition manifests")
    claims = 0
    files, identities, directories, seen = {}, set(), set(), set()

    def register(path, entry, shared):
        check_path(path)
        check_entry(entry)
        require(path not in directories, "file-vs-directory collision")
        ancestors = {str(parent) for parent in PurePosixPath(path).parents} - {"."}
        require(not ancestors.intersection(files), "file-vs-directory collision")
        directories.update(ancestors)
        require(path not in files or (shared and files[path] == entry), "duplicate route or conflicting shared asset")
        files[path] = entry

    for partition in partitions:
        exact_map(partition, ("id", "edition", "recipe", "routes", "assets"))
        name = partition["id"]
        require(type(name) is str and PARTITION.fullmatch(name) and name in plan["partitions"] and name not in seen,
                "missing, unknown or repeated partition")
        require(partition["edition"] == plan["edition"] and partition["recipe"] == plan["recipe"],
                "wrong edition or recipe")
        seen.add(name)
        target = exact_map(plan["partitions"][name], ("owners", "assets"))
        require(type(target["owners"]) is dict and target["owners"]
                and type(partition["routes"]) is dict and type(partition["assets"]) is dict
                and type(target["assets"]) is list, "invalid route roster")
        claims += len(partition["routes"]) + len(partition["assets"])
        require(claims <= MAX_CLAIMS and len(target["assets"]) <= MAX_CLAIMS, "manifest claim limit")
        require(partition["routes"].keys() == target["owners"].keys()
                and partition["assets"].keys() == unique_list(target["assets"], "asset routes"),
                "partition path roster mismatch")
        for path, row in partition["routes"].items():
            exact_map(row, ("owner", "file"))
            owner = row["owner"]
            require(type(owner) is str and 1 <= len(owner) <= 256 and owner == target["owners"][path]
                    and owner not in identities, "source owner mismatch or repeated owner")
            check_path(path)
            require(ROUTE.fullmatch(path), "invalid owner route")
            register(path, row["file"], False)
            identities.add(owner)
        for path, entry in partition["assets"].items():
            check_path(path)
            require(ASSET.fullmatch(path), "invalid shared asset path")
            register(path, entry, True)
    require(seen == plan["partitions"].keys(), "missing partition")
    # USTAR-only projection: one header each; include root, directories, trailer,
    # and GNU tar's standard 20-block record padding. No extensions are admitted.
    blocks = 1 + len(directories) + 2 + sum(1 + (row["bytes"] + 511) // 512 for row in files.values())
    tar_bytes = ((blocks + 19) // 20) * 10240
    require(tar_bytes <= plan["cap"], "bounded USTAR projection exceeds cap")
    return {"releaseEligible": False, "fileBytesVerified": False, "projectedUstarBytes": tar_bytes,
            "ownerCount": len(identities), "fileCount": len(files), "partitionCount": len(seen)}
