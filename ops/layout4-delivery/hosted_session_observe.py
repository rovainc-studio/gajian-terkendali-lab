"""Observe the exact uploaded candidate without OAuth, deployment or data writes."""

from base64 import urlsafe_b64decode
from http.cookies import CookieError, SimpleCookie
import json
import re
import sys

import hosted_session_release as release
from hosted_connected_release import common, daily, require


CANDIDATE = "0d332ae505da7f02de5ddc9ade0b3a3463c9a38a"
RUN = "48549539353"


def access_cookie(headers):
    for value in headers.get_all("Set-Cookie", []):
        try:
            cookie = SimpleCookie(value).get("CF_Authorization")
            if cookie and re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", cookie.value, re.ASCII) and len(cookie.value) <= 8192:
                return cookie.value
        except CookieError:
            continue


def main():
    service = release.Target(*common.pages_credentials(), common.access_credentials(), CANDIDATE)
    active = service.production() or {}
    if active.get("id") == release.PREVIOUS:
        from hosted_session_rollback import verify_restored

        status, headers, body = common.request(release.hosted.ORIGIN + "/", service.auth)
        prior_bytes = common.hash_bytes(body) == release.PREVIOUS_ENTRIES["index.html"]
        pinned_headers = dict(line.strip().split(": ", 1) for line in release.hosted.HEADERS_PATH.read_text().splitlines()[1:])
        mismatches = [key for key, value in pinned_headers.items() if headers.get(key) != value]
        print(f"Root canonical PR #104 HTTP {status}; byte cocok={prior_bytes}; header berbeda={mismatches}", flush=True)
        verify_restored(service)
        return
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

    status, headers, _ = common.request(release.hosted.ORIGIN + "/", service.auth)
    token = access_cookie(headers)
    print(f"Root Service Auth HTTP {status}; CF_Authorization tersedia={token is not None}", flush=True)
    if not token:
        return
    middle = token.split(".")[1]
    claims = json.loads(urlsafe_b64decode(middle + "=" * (-len(middle) % 4)))
    production = (service.pages().get("deployment_configs") or {}).get("production") or {}
    audience = ((production.get("env_vars") or {}).get("GT2_ACCESS_AUD") or {}).get("value")
    audiences = claims.get("aud")
    audience_match = (audience in audiences if isinstance(audiences, list) else audience == audiences) if audience else None
    print(f"Cookie issuer cocok={claims.get('iss') == 'https://' + common.ACCESS_TEAM}; "
          f"AUD cocok={audience_match}; common_name ada={bool(claims.get('common_name'))}; "
          f"email ada={bool(claims.get('email'))}", flush=True)
    status, _, body = common.request(release.hosted.ORIGIN + "/auth/health", {**service.auth, "Cookie": "CF_Authorization=" + token})
    ready = body == b'{"ready":true}'
    print(f"/auth/health dengan cookie Service Auth HTTP {status}; ready={ready}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, common.GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Observasi deployment sesi gagal.", file=sys.stderr)
        sys.exit(1)
