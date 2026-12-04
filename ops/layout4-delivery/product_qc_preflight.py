"""Build and compare two isolated Hosted Product QC artifacts. No provider operations."""

import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from daily_release import candidate_manifest
from release import GateError, SHA, manifest_digest, matches, require

ROOT = Path(__file__).resolve().parents[2]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def verify_checkout(expected):
    require(matches(SHA, expected), "Gunakan SHA kandidat lengkap.")
    require(git("rev-parse", "HEAD") == expected, "HEAD berbeda dari SHA kandidat.")
    require(not git("status", "--porcelain", "--untracked-files=normal"), "Checkout kandidat berisi perubahan lokal.")


def build(directory):
    subprocess.run(["npm", "run", "build:gt2-hosted-qc", "--", "--outDir", str(directory)],
                   cwd=ROOT, stdout=sys.stderr, check=True)
    return candidate_manifest(directory)


def prepare(expected):
    verify_checkout(expected)
    with TemporaryDirectory(prefix="gt2-product-qc-") as working:
        entries = build(Path(working) / "first")
        require(build(Path(working) / "second") == entries, "Build ulang menghasilkan checksum berbeda.")
    verify_checkout(expected)
    return {"mode": "hosted-product-qc", "commit": expected, "manifestSha256": manifest_digest(entries), "files": entries}


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2, "Gunakan: npm run prepare:gt2-hosted-rc -- <SHA kandidat lengkap>.")
        print(json.dumps(prepare(sys.argv[1]), indent=2))
    except (GateError, OSError, subprocess.CalledProcessError) as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
