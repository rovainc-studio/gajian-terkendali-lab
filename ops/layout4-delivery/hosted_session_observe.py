"""Observe the exact uploaded candidate without OAuth, deployment or data writes."""

import sys

import hosted_session_release as release
from hosted_connected_release import common, daily, require


CANDIDATE = "0d332ae505da7f02de5ddc9ade0b3a3463c9a38a"
RUN = "48549539353"


def main():
    service = release.Target(*common.pages_credentials(), common.access_credentials(), CANDIDATE)
    active = service.production() or {}
    metadata = daily.deployment_info(active)
    require((metadata.get("commit_hash"), metadata.get("commit_message")) ==
            (CANDIDATE, f"GT2 Hosted Connected Session {RUN}"), "Kandidat sesi bukan deployment aktif.")
    immutable = release.hosted.deployment_host(active)
    inventory = release.inventory(service, active["id"], release.RETAINED | {active["id"]})
    release.previous(service, inventory, canonical=False)
    release.verify_auth_access((release.hosted.HOST, immutable))
    print(f"Kandidat aktif: {active['id']}. Rollback PR #104 tersedia.", flush=True)
    for path in ("/auth/health", "/auth/state"):
        status, headers, body = common.request(release.hosted.ORIGIN + path, service.auth)
        cache = {value.strip().lower() for value in headers.get("Cache-Control", "").split(",")}
        mime = headers.get("Content-Type", "").split(";")[0].strip()
        ready = body == b'{"ready":true}'
        print(f"{path} HTTP {status}; JSON={mime == 'application/json'}; "
              f"no-store={'no-store' in cache}; private={'private' in cache}; "
              f"ready={ready}; response-worker={b'Sesi GT2 tidak tersedia.' in body}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, common.GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Observasi deployment sesi gagal.", file=sys.stderr)
        sys.exit(1)
