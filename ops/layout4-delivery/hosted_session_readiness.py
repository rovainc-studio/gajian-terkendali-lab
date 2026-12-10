"""Check prerequisites on the existing project. Only capability booleans are emitted."""

import json
import os
import sys

import daily_release as daily
import hosted_connected_release as hosted
import release as common


def bindings(project):
    production = (project.get("deployment_configs") or {}).get("production") or {}
    variables = production.get("env_vars") or {}
    database = (production.get("d1_databases") or {}).get("GT2_AUTH_DB") or {}
    return {
        "D1 binding": common.matches(common.ID, database.get("id")),
        "OAuth client secret": (variables.get("GT2_GOOGLE_CLIENT_SECRET") or {}).get("type") == "secret_text",
        "Session encryption key": (variables.get("GT2_AUTH_KEY") or {}).get("type") == "secret_text",
        "Access audience": (variables.get("GT2_ACCESS_AUD") or {}).get("type") in ("plain_text", "secret_text"),
    }


def main():
    token = os.environ.get("GITHUB_TOKEN")
    common.require(token, "Token GitHub Actions diperlukan.")
    daily.cost_sources(token, {"freePlanEvidence": hosted.COST_EVIDENCE, "githubBudgetEvidence": hosted.COST_EVIDENCE})
    account, api_token = common.pages_credentials()
    target = hosted.Target(account, api_token, {})
    target.production()
    readiness = bindings(target.pages())
    status, _, response = common.request(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database?per_page=1",
        {"Authorization": f"Bearer {api_token}"},
    )
    d1_metadata_readable = status == 200 and json.loads(response).get("success") is True
    print(f"D1 metadata readable: {'ready' if d1_metadata_readable else 'unavailable'}", flush=True)
    for label, ready in readiness.items():
        print(f"{label}: {'ready' if ready else 'unavailable'}", flush=True)
    common.require(all(readiness.values()), "Syarat deployment sesi belum lengkap.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, common.GateError):
        print("Readiness autentikasi belum lulus. Tidak ada perubahan provider.", file=sys.stderr)
        sys.exit(1)
