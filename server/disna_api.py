"""Запит звіту та локальні параметри підключення складу."""
import base64
import os
import json
from datetime import date
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID

BODY = b'{"type_request":"get_data_for_warehouse_3d"}'


def load_env_file(path):
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if key.startswith("export "):
            key = key[7:].strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        elif " #" in value:
            value = value.split(" #", 1)[0].rstrip()
        if key and key not in os.environ:
            os.environ[key] = value


def env_int(name, default):
    try:
        value = int(os.getenv(name, str(default)))
        return value if value >= 0 else default
    except ValueError:
        return default


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # Не передавати заголовок авторизації на іншу адресу.


def report(login, password, test_mode=False, payload=None):
    token = base64.b64encode(f"{login}:{password}".encode()).decode("ascii")
    url = (os.getenv("DB_TEST_URL", "https://api.example.com/test/api")
           if test_mode else os.getenv("DB_URL", "https://api.example.com/api"))
    body = BODY if payload is None else json.dumps(payload, ensure_ascii=False).encode()
    request = Request(url, data=body, method="POST", headers={
        "Authorization": "Basic " + token,
        "Content-Type": "application/json",
        "Accept": "application/json",
    })
    with build_opener(NoRedirect()).open(request, timeout=env_int("DB_REQUEST_TIMEOUT", 30)) as response:
        if payload and payload["type_request"] == "get_works_info_by_period":
            # The analysis worker parses this large response. Avoid a second object tree here.
            return response.read()
        raw = response.read().decode("utf-8-sig").strip()
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            if payload and payload["type_request"] in ("send_message", "set_car_to_ramp", "set_task_for_user") and raw.lower() in {
                "ok", "success", "успіх", "true", "false", "error", "failure", "ні"
            }:
                return raw
            raise


def valid_ramp_request(data):
    if data == {"type_request": "get_cars_to_ramp"}:
        return True
    if data.get("type_request") != "set_car_to_ramp" or data.keys() != {"type_request", "doc_id", "ramp_id"}:
        return False
    if type(data["ramp_id"]) is not int or not 1 <= data["ramp_id"] <= 5:
        return False
    if not isinstance(data["doc_id"], str):
        return False
    try:
        UUID(data["doc_id"])
    except ValueError:
        return False
    return True


def valid_employee_request(data):
    if data.get("type_request") == "get_unuse_tasks":
        return (data.keys() == {"type_request", "type_worker"}
                and data["type_worker"] in ("forklift", "loader", "other"))
    if not isinstance(data.get("user"), str) or not data["user"].strip():
        return False
    if data.get("type_request") == "set_task_for_user":
        guid = data.get("doc_guid")
        if data.keys() != {"type_request", "doc_guid", "user"} or not isinstance(guid, str):
            return False
        try:
            return UUID(guid).int != 0
        except ValueError:
            return False
    if data.get("type_request") == "day_report":
        return data.keys() == {"type_request", "user"}
    if data.get("type_request") != "send_message" or data.keys() != {"type_request", "user", "type", "text"}:
        return False
    if not isinstance(data["text"], str):
        return False
    if data["type"] in ("signal", "ping", "battery"):
        return data["text"] == ""
    return data["type"] in ("text", "speech", "alert") and bool(data["text"].strip())


class WarehouseAPI:
    def __init__(self):
        self.login = self.password = ""
        self.seconds = env_int("WAREHOUSE_UPDATE_INTERVAL", 60)
        if self.seconds < 0:
            self.seconds = 60
        login = os.getenv("DB_LOGIN")
        password = os.getenv("DB_PASSWORD")
        if login and password and ":" not in login.strip():
            self.login, self.password = login.strip(), password

    def settings(self, test_mode=False):
        return dict(configured=bool(self.login and self.password),
                    seconds=self.seconds, testMode=test_mode)

    def handle(self, action, data, test_mode=False):
        if action == "settings":
            return 200, self.settings(test_mode)
        if action == "employee":
            if not valid_employee_request(data):
                return 400, {"error": "Некоректний запит щодо співробітника."}
        elif action == "works":
            try:
                begin = date.fromisoformat(data["date_begin"])
                end = date.fromisoformat(data["date_end"])
            except (KeyError, TypeError, ValueError):
                return 400, {"error": "Вкажіть обидві дати у форматі РРРР-ММ-ДД."}
            if begin > end or data != {"type_request": "get_works_info_by_period",
                                      "date_begin": begin.isoformat(), "date_end": end.isoformat()}:
                return 400, {"error": "Некоректний запит або порядок дат."}
        elif action == "history":
            pallet = data.get("pallet")
            if (data.keys() != {"type_request", "pallet"} or data.get("type_request") != "get_history_info"
                    or not isinstance(pallet, str) or not pallet.strip() or len(pallet) > 128
                    or not pallet.isprintable()):
                return 400, {"error": "Некоректний штрихкод палети."}
        elif action == "ramp":
            if not valid_ramp_request(data):
                return 400, {"error": "Некоректний запит щодо рампи."}
        elif action != "report":
            return 404, {"error": "Невідома дія."}
        elif data.keys() - {"testMode"} or type(data.get("testMode", False)) is not bool:
            return 400, {"error": "Некоректні параметри звіту."}
        if not self.login or not self.password:
            return 503, {"error": "На сервері не налаштовано доступ до Disna."}
        test_mode = data.get("testMode", test_mode)
        try:
            if action in ("employee", "ramp", "history", "works"):
                return 200, report(self.login, self.password, test_mode, data)
            return 200, report(self.login, self.password, test_mode)
        except HTTPError as exc:
            if exc.code in (401, 403):
                return 502, {"error": "Disna відхилила авторизацію сервера."}
            return 502, {"error": f"Сервер звітів повернув HTTP {exc.code}."}
        except ValueError:
            return 502, {"error": "Сервер звітів повернув некоректний JSON."}
        except OSError:
            if action in ("employee", "ramp"):
                return 502, {"error": "Немає відповіді від Disna. Результат запиту невідомий."}
            return 502, {"error": "Не вдалося отримати звіт. Перевірте підключення."}
