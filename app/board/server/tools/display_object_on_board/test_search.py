import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from board.server.tools.display_object_on_board import live_image_search_backend as backend
from board.server.tools.display_object_on_board import service


class SearchTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.service = service.DisplayObjectOnBoardService(download_dir=Path(self.folder.name))
        self.live = SimpleNamespace(asset_url='/image.jpg', source_url='https://example.com/image.jpg', title='大象')

    def test_first_success_does_not_retry(self):
        with patch.object(service, 'search_live_image', return_value=self.live) as search, patch.object(service.time, 'sleep') as sleep:
            result = self.service.search('大象')
        self.assertEqual(search.call_count, 1)
        sleep.assert_not_called()
        self.assertIsNone(result.error)

    def test_retries_stop_as_soon_as_search_recovers(self):
        for failures in (1, 2, 3):
            with self.subTest(failures=failures), patch.object(service, 'search_live_image', side_effect=[TimeoutError('offline')] * failures + [self.live]) as search, patch.object(service.time, 'sleep') as sleep:
                result = self.service.search('大象')
                self.assertEqual(search.call_count, failures + 1)
                self.assertEqual(sleep.call_count, failures)
                self.assertIsNone(result.error)
                self.assertEqual(result.image_url, '/image.jpg')

    def test_four_failed_attempts_return_error_and_stop(self):
        with patch.object(service, 'search_live_image', side_effect=TimeoutError('offline')) as search, patch.object(service.time, 'sleep') as sleep:
            result = self.service.search('蜗牛')
        self.assertEqual(search.call_count, 4)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [0.3, 0.6, 1.0])
        self.assertIn('已重搜 3 次', result.error)
        self.assertIn('TimeoutError', result.error)
        self.assertTrue(result.image_url.startswith('data:image/svg+xml'))

    def test_success_elapsed_time_includes_failed_attempts(self):
        with patch.object(service, 'search_live_image', side_effect=[TimeoutError(), self.live]), patch.object(service.time, 'sleep'), patch.object(service.time, 'perf_counter', side_effect=[10.0, 13.5]):
            result = self.service.search('大象')
        self.assertEqual(result.elapsed_ms, 3500)

    def test_primary_search_and_download_failures_both_use_bing(self):
        candidate = backend.LiveImageCandidate(image_url='https://example.com/image.jpg', source='bing')
        for stage in ('search', 'download'):
            with self.subTest(stage=stage), patch.object(backend, 'search_360_candidates', side_effect=TimeoutError('offline') if stage == 'search' else None, return_value=[candidate]), patch.object(backend, 'search_bing_candidates', return_value=[candidate]) as bing, patch.object(backend, 'fetch_best_downloaded_image', side_effect=[TimeoutError('download'), object()] if stage == 'download' else None, return_value=object()), patch.object(backend, 'build_live_result', return_value='success'):
                self.assertEqual(backend.search_live_image('大象'), 'success')
                bing.assert_called_once_with('大象')

    def test_failed_sources_preserve_both_errors(self):
        with patch.object(backend, 'search_360_candidates', side_effect=TimeoutError('timeout')), patch.object(backend, 'search_bing_candidates', return_value=[]):
            with self.assertRaisesRegex(RuntimeError, '360: TimeoutError.*Bing: RuntimeError'):
                backend.search_live_image('蜗牛')

    def test_http_tool_request_waits_for_retries_then_returns_one_result(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from board import server

        app = FastAPI()
        app.include_router(server.router)
        with patch.object(server, '_service', return_value=self.service), patch.object(service, 'search_live_image', side_effect=[TimeoutError('offline')] * 3 + [self.live]) as search, patch.object(service.time, 'sleep'), TestClient(app) as client:
            response = client.post('/tools/display_object_on_board', json={'name': '大象', 'tool_call_id': 'retry-test'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(search.call_count, 4)
        self.assertIsNone(response.json()['error'])
        self.assertEqual(response.json()['image']['asset_id'], 'tool:retry-test')
        self.assertEqual(response.json()['image']['image_url'], '/image.jpg')


if __name__ == '__main__':
    unittest.main()
