import unittest
from unittest.mock import patch

import product_qc_provider as qc


class ProductQCProviderTest(unittest.TestCase):
    def test_review_manifest(self):
        self.assertEqual(qc.common.manifest_digest(qc.FILES), qc.MANIFEST)
        self.assertEqual(len(qc.FILES), 6)

    def test_new_alias_must_be_empty(self):
        project = {"production_branch": "main"}
        with patch.object(qc.common, "stable_deployment", return_value=qc.daily.STABLE):
            qc.empty_target(project, [])
            for item in ({"aliases": [qc.ALIAS]},
                         {"aliases": ["https://" + qc.ALIAS]},
                         {"deployment_trigger": {"metadata": {"branch": qc.BRANCH}}}):
                with self.subTest(item=item), self.assertRaises(qc.GateError):
                    qc.empty_target(project, [item])
            with self.assertRaises(qc.GateError):
                qc.empty_target({"production_branch": qc.BRANCH}, [])

    def test_anonymous_redirect_is_exact_and_not_followed(self):
        location = "https://" + qc.common.ACCESS_TEAM + "/cdn-cgi/access/login/example"
        with patch.object(qc.common, "request", return_value=(302, {"Location": location}, b"")) as request:
            for path in qc.ROUTES:
                qc.anonymous_route(path)
            self.assertEqual(request.call_count, len(qc.ROUTES))
            for path, call in zip(qc.ROUTES, request.call_args_list):
                self.assertEqual(call.args, ("https://" + qc.ALIAS + path,))
                self.assertEqual(call.kwargs, {"method": "GET"})
            with self.assertRaises(qc.GateError):
                qc.anonymous_route("/unexpected")
            self.assertEqual(request.call_count, len(qc.ROUTES))
        for status, redirect in ((200, location), (403, location), (404, ""), (302, ""),
                                 (302, "https://other.example/cdn-cgi/access/login/"),
                                 (302, "https://" + qc.common.ACCESS_TEAM + "/unrelated")):
            with self.subTest(status=status, redirect=redirect), \
                    patch.object(qc.common, "request", return_value=(status, {"Location": redirect}, b"")), \
                    self.assertRaises(qc.GateError):
                qc.anonymous_route("/")

    def test_dispatch_guard_before_credentials_or_network(self):
        with patch.object(qc.common, "dispatch_commit", side_effect=qc.GateError("bad dispatch")), \
                patch.object(qc.common, "github") as github, \
                patch.object(qc.common, "pages_credentials") as credentials, self.assertRaises(qc.GateError):
            qc.diagnose()
        github.assert_not_called()
        credentials.assert_not_called()


if __name__ == "__main__":
    unittest.main()
