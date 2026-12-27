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
    backend = vllm_omni.configure("ws://localhost:8097/v1/realtime", FastAPI(), gateway.app_registry)
    monkeypatch.setitem(gateway.GATEWAY_CONFIG, "vllm_omni", backend)
    return client


def test_omni_locks_only_provider_apps(omni_client):
    apps = omni_client.get("/api/admin/apps").json()["apps"]
    assert {app["app_id"] for app in apps if app["locked"]} == {"turnbased", "half_duplex_audio"}
    for app_id in ("turnbased", "half_duplex_audio"):
        response = omni_client.put(f"/api/admin/apps/{app_id}", json={"enabled": True})
        assert response.status_code == 409
    assert omni_client.put("/api/admin/apps/omni", json={"enabled": False}).status_code == 200


def test_omni_hides_mobile_and_redirects_provider_pages(omni_client):
    assert not omni_client.get("/api/apps").json()["mobile_enabled"]
    for path in (
        "/turnbased", "/half_duplex", "/realtime", "/mobile", "/mobile-omni/",
        "/static/mobile/index.html", "/static/mobile-omni/index.html",
        "/static/realtime/realtime.html", "/static/turnbased.html", "/static/half-duplex/half_duplex.html",
    ):
        response = omni_client.get(path)
        assert response.status_code == 302
        assert response.headers["location"] == "/"


def test_provider_keeps_mobile_entry_points(client):
    assert client.get("/api/apps").json()["mobile_enabled"]
    assert client.get("/mobile").headers["location"] == "/mobile/"
    assert client.get("/mobile-omni/").status_code == 200
