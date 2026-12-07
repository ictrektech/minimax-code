"""Resolve VOS revisions against the upstream MiniMax Code version.

The VOS package version is the upstream MiniMax Code version plus a VOS
revision: `<upstream>-vos.<NN>`.

Two rules make the series predictable:

* `NN` starts at 01 and never exceeds 99.
* A new upstream **major** version starts a new series at 01. Everything else
  (a rebuild of the same upstream, or a minor/patch upstream bump) continues
  the current series, so the VOS adaptation count keeps growing until the
  upstream major version moves.
"""

import json
from pathlib import Path
import re
import sys


APP_DIR = Path(__file__).resolve().parents[1]
UPSTREAM_VERSION_FILE = APP_DIR / "UPSTREAM_VERSION"


def read_upstream_version():
    """Return the MiniMax Code version the VOS package tracks.

    `ictrek.app/UPSTREAM_VERSION` holds the released product version, the one
    the desktop application reports. The CLI repository carries its own
    version in package.json, which moves on a different schedule, so it is
    only used when the explicit file is missing.
    """
    if UPSTREAM_VERSION_FILE.exists():
        return UPSTREAM_VERSION_FILE.read_text().strip()
    return json.loads((APP_DIR.parent / "package.json").read_text())["version"]


UPSTREAM_VERSION = read_upstream_version()
UPSTREAM_PATTERN = r"[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?"
MAX_REVISION = 99
VOS_PATTERN = re.compile(
    r"^(?P<upstream>[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)-vos\.(?P<revision>[0-9]{2})$"
)


def split_version(version):
    """Return (upstream, revision) for a VOS version, or raise ValueError."""
    match = VOS_PATTERN.match(version)
    if not match:
        raise ValueError(f"invalid VOS version: {version}")
    revision = int(match.group("revision"))
    if not 1 <= revision <= MAX_REVISION:
        raise ValueError(
            f"VOS revision must be between 01 and {MAX_REVISION}: {version}"
        )
    return match.group("upstream"), revision


def major_of(version):
    return version.split(".", 1)[0]


def next_version(current, upstream):
    """Compute the next VOS version after `current` for a new `upstream`."""
    if not re.search(r"-vos\.\d{2}$", current):
        # A bare upstream version carries no revision yet; open the series.
        # The upstream pattern also matches a VOS version, so the revision
        # suffix is what tells the two apart.
        return f"{upstream}-vos.01"
    prefix, revision = split_version(current)
    if major_of(prefix) != major_of(upstream):
        # A new upstream major version restarts the VOS revision series.
        return f"{upstream}-vos.01"
    if revision >= MAX_REVISION:
        raise ValueError(
            f"VOS revision {revision:02d} is the last one for major version "
            f"{major_of(upstream)}; bump the upstream major version to open a new series"
        )
    return f"{upstream}-vos.{revision + 1:02d}"


def main():
    if not re.fullmatch(UPSTREAM_PATTERN, UPSTREAM_VERSION):
        raise ValueError(f"invalid upstream version: {UPSTREAM_VERSION}")
    if sys.argv[1:] == ["next"]:
        current = (APP_DIR / "VERSION").read_text().strip()
        print(next_version(current, UPSTREAM_VERSION))
    elif len(sys.argv) == 3 and sys.argv[1] == "check":
        prefix, _ = split_version(sys.argv[2])
        if prefix != UPSTREAM_VERSION:
            raise ValueError(
                f"VOS version must follow upstream {UPSTREAM_VERSION}, got {prefix}"
            )
    else:
        raise ValueError("usage: vos_version.py next | check VERSION")


if __name__ == "__main__":
    try:
        main()
    except ValueError as error:
        sys.exit(str(error))
