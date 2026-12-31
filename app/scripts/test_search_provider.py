"""Run: .venv/bin/python -m unittest discover -s scripts -p test_search_provider.py"""
import asyncio
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from uicard.server import uicard_presets
from uicard.server.tools.config import tool_config
from uicard.server.tools.executor import execute_tool


_ENV_KEYS = (
    'AGENT_TOOLS_CONFIG', 'AGENT_TOOLS_CONFIG_JSON', 'AGENT_SEARCH_PROVIDER',
    'SERP_API_KEY', 'SERP_HK_API_KEY',
    'AMAP_WEB_API_KEY', 'AMAP_API_KEY', 'TAVILY_API_KEY',
)


def _presets(provider=None, config=None, env=None):
    with patch.dict(os.environ):
        for key in _ENV_KEYS:
            os.environ.pop(key, None)
        os.environ['AGENT_TOOLS_CONFIG_JSON'] = json.dumps(config or {})
        if provider:
            os.environ['AGENT_SEARCH_PROVIDER'] = provider
        for key, value in (env or {}).items():
            os.environ[key] = value
        return uicard_presets()


def _tool_names(presets):
    return {
        preset_id: [tool['function']['name'] for tool in preset['system']['tools']]
        for preset_id, preset in presets.items()
    }


class SearchProviderTests(unittest.TestCase):
    def test_presets_select_one_search_tool_in_both_languages(self):
        cases = (
            ('serp', {'serp_google_search': {'api_key': 'test-serp'}}, 'serp_google_search'),
            ('tavily', {'tavily': {'api_key': 'test-tavily'}}, 'tavily_search'),
            (None, {'tavily': {'api_key': 'test-tavily'}}, 'tavily_search'),
        )
        for provider, config, expected in cases:
            with self.subTest(provider=provider):
                presets = _presets(provider=provider, config=config)
                self.assertEqual(len(presets), 3)
                for preset in presets.values():
                    tools = preset['system']['tools']
                    names = [t['function']['name'] for t in tools]
                    self.assertEqual([n for n in names if n in {'serp_google_search', 'tavily_search'}], [expected])

    def test_presets_hide_tools_without_keys(self):
        self.assertEqual(_tool_names(_presets(provider='serp')), {
            'uicard': ['show_card'], 'uicard_en': ['show_card'], 'uicard_it': ['show_card'],
        })
        self.assertEqual(_tool_names(_presets(
            provider='serp', config={'serp_google_search': {'api_key': 'test-serp'}},
        )), {
            'uicard': ['show_card', 'serp_google_search'],
            'uicard_en': ['show_card', 'serp_google_search'],
            'uicard_it': ['show_card', 'serp_google_search'],
        })
        self.assertEqual(_tool_names(_presets(
            provider='tavily', config={'serp_google_search': {'api_key': 'test-serp'}},
        )), {
            'uicard': ['show_card', 'serp_google_search'],
            'uicard_en': ['show_card', 'serp_google_search'],
            'uicard_it': ['show_card', 'serp_google_search'],
        })
        self.assertEqual(_tool_names(_presets(
            provider='tavily', config={'tavily': {'api_key': 'test-tavily'}},
        )), {
            'uicard': ['show_card', 'tavily_search'],
            'uicard_en': ['show_card', 'tavily_search'],
            'uicard_it': ['show_card', 'tavily_search'],
        })
        self.assertEqual(_tool_names(_presets(
            provider='serp', config={'tavily': {'api_key': 'test-tavily'}},
        )), {
            'uicard': ['show_card', 'tavily_search'],
            'uicard_en': ['show_card', 'tavily_search'],
            'uicard_it': ['show_card', 'tavily_search'],
        })
        both = {'serp_google_search': {'api_key': 'test-serp'}, 'tavily': {'api_key': 'test-tavily'}}
        self.assertEqual(_tool_names(_presets(provider='serp', config=both))['uicard'], ['show_card', 'serp_google_search'])
        self.assertEqual(_tool_names(_presets(provider='tavily', config=both))['uicard'], ['show_card', 'tavily_search'])

    def test_presets_expose_weather_and_map_only_with_keys(self):
        self.assertEqual(_tool_names(_presets(
            provider='serp', config={'amap_weather': {'api_key': 'test-amap'}},
        )), {
            'uicard': ['amap_weather', 'show_card'],
            'uicard_en': ['amap_weather', 'show_card'],
            'uicard_it': ['amap_weather', 'show_card'],
        })
        self.assertEqual(_tool_names(_presets(
            provider='serp', config={'map_search': {'api_key': 'test-amap'}},
        )), {
            'uicard': ['get_client_location', 'map_search', 'show_card'],
            'uicard_en': ['get_client_location', 'map_search', 'show_card'],
            'uicard_it': ['get_client_location', 'map_search', 'show_card'],
        })

    def test_environment_keys_enable_tools(self):
        names = _tool_names(_presets(provider='serp', env={'SERP_API_KEY': 'test-serp'}))
        self.assertEqual(names['uicard'], ['show_card', 'serp_google_search'])

    def test_prompts_and_show_card_do_not_name_optional_tools(self):
        config = {
            'serp_google_search': {'api_key': 'test-serp'},
            'amap_weather': {'api_key': 'test-amap'},
            'map_search': {'api_key': 'test-amap'},
        }
        presets = _presets(provider='serp', config=config)
        for preset_id, preset in presets.items():
            with self.subTest(preset_id=preset_id):
                system = preset['system']
                task = system['segments'][0]['text']
                self.assertNotIn('amap_weather', task)
                self.assertNotIn('map_search', task)
                tools = {tool['function']['name']: tool['function'] for tool in system['tools']}
                show_card = json.dumps(tools['show_card'], ensure_ascii=False)
                self.assertNotIn('amap_weather', show_card)
                self.assertNotIn('map_search', show_card)
                weather = tools['amap_weather']['description']
                self.assertIn('show_card', weather)
                self.assertIn('card_id', weather)
        english = {tool['function']['name']: tool['function'] for tool in presets['uicard_en']['system']['tools']}
        self.assertIn('Some tools return', english['show_card']['description'])
        self.assertIn('Query live weather', english['amap_weather']['description'])
        italian = {tool['function']['name']: tool['function'] for tool in presets['uicard_it']['system']['tools']}
        self.assertIn('Alcuni strumenti restituiscono', italian['show_card']['description'])
        self.assertIn('Interroga il meteo', italian['amap_weather']['description'])
        self.assertIn('Prompt con difficoltà controllata', presets['uicard_it']['system']['segments'][0]['text'])

    def test_italian_preset_has_no_chinese_text(self):
        config = {
            'serp_google_search': {'api_key': 'test-serp'},
            'tavily': {'api_key': 'test-tavily'},
            'amap_weather': {'api_key': 'test-amap'},
            'map_search': {'api_key': 'test-amap'},
        }
        presets = _presets(provider='tavily', config=config)
        for preset_id in ('uicard_en', 'uicard_it'):
            with self.subTest(preset_id=preset_id):
                system = presets[preset_id]['system']
                blob = json.dumps(system, ensure_ascii=False)
                self.assertIsNone(re.search(r'[\u4e00-\u9fff]', blob), blob)
        italian_task = presets['uicard_it']['system']['segments'][0]['text']
        self.assertIn('Ora locale del server:', italian_task)
        self.assertIn('Timestamp Unix:', italian_task)
        names = [tool['function']['name'] for tool in presets['uicard_it']['system']['tools']]
        self.assertEqual(
            names,
            ['get_client_location', 'amap_weather', 'map_search', 'show_card', 'tavily_search'],
        )

    def test_serp_startup_overrides_file_provider_and_calls_serp(self):
        with patch.dict(os.environ, AGENT_SEARCH_PROVIDER='serp'), patch(
            'uicard.server.tools.config._load_file', return_value={'serp_google_search': {'provider': 'tavily'}}
        ), patch('uicard.server.tools.executor._serp_hk_search', new_callable=AsyncMock, return_value='{}') as serp, patch(
            'uicard.server.tools.executor._tavily_as_serp', new_callable=AsyncMock
        ) as tavily:
            self.assertEqual(tool_config('serp_google_search')['provider'], 'serp')
            result = asyncio.run(execute_tool('serp_google_search', {'query': 'test'}))
            self.assertIsNone(result['error'])
            serp.assert_awaited_once()
            tavily.assert_not_awaited()

    def test_start_arguments_without_starting_services(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copy(Path(__file__).resolve().parents[1] / 'start.sh', root)
            (root / 'scripts').mkdir()
            stub = root / 'scripts/serve.sh'
            stub.write_text('#!/bin/bash\nprintf "%s|%s|%s|%s" "$AGENT_SEARCH_PROVIDER" "$1" "$2" "$PORT"\n')
            stub.chmod(0o755)
            env = dict(os.environ)
            env.pop('AGENT_SEARCH_PROVIDER', None)
            for args, expected in [
                (['local'], 'serp|local||'),
                (['local', '--search-provider', 'serp', '9128', 'ws://example/v1/realtime'], 'serp|local|ws://example/v1/realtime|9128'),
                (['lan', '9128', '--search-provider=tavily'], 'tavily|lan||9128'),
            ]:
                with self.subTest(args=args):
                    result = subprocess.run(['bash', str(root / 'start.sh'), *args], env=env, text=True, capture_output=True)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertTrue(result.stdout.endswith(expected), result.stdout)
            for args in [['local', '--search-provider'], ['local', '--search-provider', 'bad'], ['public', '9128']]:
                self.assertNotEqual(subprocess.run(['bash', str(root / 'start.sh'), *args], env=env, capture_output=True).returncode, 0)
