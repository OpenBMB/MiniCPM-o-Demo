from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import gateway
from gateway_modules import vllm_omni
from gateway_modules.app_registry import AppRegistry


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(gateway, "_PUBLIC_ADMIN_ENABLED", True)
    monkeypatch.setattr(gateway, "app_registry", AppRegistry())
    return TestClient(gateway.app, follow_redirects=False)


@pytest.fixture
def omni_client(client, monkeypatch):
    args = SimpleNamespace(vllm_omni_url="ws://localhost:8097/v1/realtime")
    backend = vllm_omni.configure(args, FastAPI(), gateway.app_registry)
    monkeypatch.setitem(gateway.GATEWAY_CONFIG, "vllm_omni", backend)
    return client


def test_omni_locks_only_provider_apps(omni_client):
    apps = omni_client.get("/api/admin/apps").json()["apps"]
    assert {app["app_id"] for app in apps if app["locked"]} == {"turnbased", "half_duplex_audio"}
    for app in apps:
        if app["locked"]:
            assert not app["enabled"]
            response = omni_client.put(f"/api/admin/apps/{app['app_id']}", json={"enabled": True})
            assert response.status_code == 409
            assert omni_client.get(app["route"]).headers["location"] == "/"
    assert omni_client.put("/api/admin/apps/omni", json={"enabled": False}).status_code == 200


def test_provider_apps_can_still_be_toggled(client):
    for enabled in (False, True):
        response = client.put("/api/admin/apps/turnbased", json={"enabled": enabled})
        assert response.json()["app"]["enabled"] is enabled


def test_omni_hides_mobile_and_redirects_direct_links(omni_client):
    assert not omni_client.get("/api/apps").json()["mobile_enabled"]
    for path in (
        "/mobile", "/mobile/", "/mobile/index.html", "/mobile-omni", "/mobile-omni/",
        "/static/mobile/index.html", "/static/mobile-omni/index.html",
    ):
        response = omni_client.get(path)
        assert response.status_code == 302
        assert response.headers["location"] == "/"


def test_provider_keeps_mobile_entry_points(client):
    assert client.get("/api/apps").json()["mobile_enabled"]
    assert client.get("/mobile").headers["location"] == "/mobile/"
    assert client.get("/mobile-omni/").status_code == 200


def test_omni_redirects_pages_that_require_gateway_workers(omni_client):
    for path in (
        "/realtime", "/static/realtime/realtime.html",
        "/static/turnbased.html", "/static/half-duplex/half_duplex.html",
    ):
        assert omni_client.get(path).headers["location"] == "/"
