import unittest
from unittest.mock import Mock, patch

import hosted_session_rollback as rollback


class HostedSessionRollbackTests(unittest.TestCase):
    def test_changed_inventory_stops_without_rollback(self):
        with (patch.object(rollback.release, "inventory", side_effect=rollback.common.GateError("inventory changed")),
              patch.object(rollback.common, "cloudflare") as provider):
            with self.assertRaisesRegex(rollback.common.GateError, "inventory changed"):
                rollback.restore(Mock())
            provider.assert_not_called()

    def test_ambiguous_post_is_observed_without_retry(self):
        service = Mock(account="fixture", token="fixture", auth={})
        service.production.return_value = {"id": rollback.release.PREVIOUS}
        deployment = {"id": rollback.ACTIVE}
        meta = {"commit_hash": rollback.observation.CANDIDATE,
                "commit_message": f"GT2 Hosted Connected Session {rollback.observation.RUN}"}
        with (patch.object(rollback.release, "inventory", return_value=[deployment]),
              patch.object(rollback.daily, "deployment_info", return_value=meta),
              patch.object(rollback.release, "previous"), patch.object(rollback.release, "verify_auth_access"),
              patch.object(rollback.release.hosted, "check_legacy"),
              patch.object(rollback.release.hosted, "deployment_host", return_value="fixture"),
              patch.object(rollback.common, "request", return_value=(404, {}, b"missing")),
              patch.object(rollback.common, "hash_bytes", return_value=rollback.release.PREVIOUS_ENTRIES["404.html"]),
              patch.object(rollback.common, "cloudflare", side_effect=OSError) as provider):
            rollback.restore(service)
            provider.assert_called_once_with("fixture", "fixture", f"/deployments/{rollback.release.PREVIOUS}/rollback",
                                             "POST", project=rollback.release.hosted.PROJECT)
