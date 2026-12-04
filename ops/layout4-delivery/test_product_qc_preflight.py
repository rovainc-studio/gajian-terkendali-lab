import unittest
from unittest.mock import patch

import product_qc_preflight as qc

SHA = "b" * 40


class ProductQCPreflightTest(unittest.TestCase):
    def test_wrong_head_or_dirty_checkout_refuses_before_build(self):
        for responses in (["a" * 40], [SHA, "?? untracked"]):
            with self.subTest(responses=responses), patch.object(qc, "git", side_effect=responses), \
                    patch.object(qc, "build") as build:
                with self.assertRaises(qc.GateError):
                    qc.prepare(SHA)
                build.assert_not_called()

    def test_fresh_outputs_must_match_and_checkout_is_rechecked(self):
        with patch.object(qc, "git", side_effect=[SHA, "", SHA, ""]), \
                patch.object(qc, "build", side_effect=[{"a": "1"}, {"a": "1"}]) as build:
            self.assertEqual(qc.prepare(SHA), {
                "mode": "hosted-product-qc", "commit": SHA,
                "manifestSha256": qc.manifest_digest({"a": "1"}), "files": {"a": "1"},
            })
            self.assertNotEqual(build.call_args_list[0].args, build.call_args_list[1].args)
        with patch.object(qc, "git", side_effect=[SHA, ""]), \
                patch.object(qc, "build", side_effect=[{"a": "1"}, {"a": "2"}]):
            with self.assertRaisesRegex(qc.GateError, "checksum berbeda"):
                qc.prepare(SHA)
        with patch.object(qc, "git", side_effect=[SHA, "", SHA, " M package.json"]), \
                patch.object(qc, "build", return_value={"a": "1"}):
            with self.assertRaisesRegex(qc.GateError, "perubahan lokal"):
                qc.prepare(SHA)
