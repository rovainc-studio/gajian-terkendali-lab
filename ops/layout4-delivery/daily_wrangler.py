"""Bind Hosted Daily to one final deployment POST per Wrangler invocation."""

import hashlib
from pathlib import Path
import sys

CLI = Path(__file__).resolve().parent / "node_modules/wrangler/wrangler-dist/cli.js"
UPSTREAM = "83d56ed57fc2843ad04bd375e91904d08bdb21dabf5604adf471bf9c74f499fd"
ORIGINAL = b'''\tlet attempts = 0;
\tlet lastErr;
\twhile (attempts < 3) try {
\t\treturn {
\t\t\tdeploymentResponse: await fetchResult$2(COMPLIANCE_REGION_CONFIG_PUBLIC, `/accounts/${accountId}/pages/projects/${projectName}/deployments`, {
\t\t\t\tmethod: "POST",
\t\t\t\tbody: formData
\t\t\t}),
\t\t\tformData
\t\t};
\t} catch (e) {
\t\tlastErr = e;
\t\tif (e.code === 8e6 && attempts < 3) {
\t\t\tlogger$4.debug("failed:", e, "retrying...");
\t\t\tawait new Promise((resolvePromise) => setTimeout(resolvePromise, Math.pow(2, attempts++) * 1e3));
\t\t} else {
\t\t\tlogger$4.debug("failed:", e);
\t\t\tthrow e;
\t\t}
\t}
\tthrow lastErr;'''
SINGLE_POST = b'''\treturn {
\t\tdeploymentResponse: await fetchResult$2(COMPLIANCE_REGION_CONFIG_PUBLIC, `/accounts/${accountId}/pages/projects/${projectName}/deployments`, {
\t\t\tmethod: "POST",
\t\t\tredirect: "error",
\t\t\tbody: formData
\t\t}),
\t\tformData
\t};'''
PATCHED = "f9491fbd37be0c4df2e11a28787a6b2ff9b11490a2383ac01efa5808655a47ee"


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def patch_cli(path):
    raw = path.read_bytes()
    if digest(raw) != UPSTREAM or raw.count(ORIGINAL) != 1:
        raise ValueError("Byte Wrangler 4.170.0 tidak sesuai baseline yang direview.")
    updated = raw.replace(ORIGINAL, SINGLE_POST, 1)
    if digest(updated) != PATCHED:
        raise ValueError("Hash Wrangler satu-POST tidak sesuai review.")
    path.write_bytes(updated)


def verify_cli(path):
    if digest(path.read_bytes()) != PATCHED:
        raise ValueError("Wrangler satu-POST belum terverifikasi.")


if __name__ == "__main__":
    try:
        patch_cli(CLI)
        print("Wrangler 4.170.0 satu-POST terverifikasi.")
    except (OSError, ValueError):
        print("Patch Wrangler satu-POST gagal. Publikasi dihentikan.", file=sys.stderr)
        sys.exit(1)
