#!/usr/bin/env python3
"""Новая сборка сама попадает к тестировщикам по публичной ссылке.

Ждёт, пока Apple обработает последнюю сборку, добавляет её во внешнюю группу TestFlight
и отправляет на бета-проверку (для групп с уже одобренной сборкой Apple обычно пропускает её быстро).
Ключ App Store Connect: EXPO_ASC_API_KEY_PATH, EXPO_ASC_KEY_ID, EXPO_ASC_ISSUER_ID.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

import jwt  # pyjwt[crypto]

APP_ID = os.environ.get('ASC_APP_ID', '6848018829')
GROUP_ID = os.environ.get('TF_GROUP_ID', '20ad21de-31f3-4ebe-80bd-c807eefa61e9')
API = 'https://api.appstoreconnect.apple.com/v1'


def token() -> str:
    key = open(os.environ['EXPO_ASC_API_KEY_PATH']).read()
    now = int(time.time())
    return jwt.encode({'iss': os.environ['EXPO_ASC_ISSUER_ID'], 'iat': now, 'exp': now + 1100, 'aud': 'appstoreconnect-v1'},
                      key, algorithm='ES256', headers={'kid': os.environ['EXPO_ASC_KEY_ID'], 'typ': 'JWT'})


def call(method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': f'Bearer {token()}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            return r.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read()
        return e.code, json.loads(raw) if raw else {}


def main() -> int:
    # NEWER_THAN: номер предыдущей сборки. Ждём именно новую, иначе Apple ещё не показал её
    # и скрипт добавил бы в группу старую (так было со сборкой 6).
    newer = int(os.environ.get('NEWER_THAN') or 0)
    build = None
    for _ in range(80):  # до 40 минут
        code, res = call('GET', f'/builds?filter[app]={APP_ID}&sort=-uploadedDate&limit=1')
        if code != 200 or not res.get('data'):
            print('Сборка ещё не видна в App Store Connect', code)
        elif int(res['data'][0]['attributes'].get('version') or 0) <= newer:
            print(f"Новая сборка ещё не видна (последняя {res['data'][0]['attributes'].get('version')})")
        else:
            b = res['data'][0]
            state = b['attributes'].get('processingState')
            print(f"Сборка {b['attributes'].get('version')}: {state}")
            if state == 'VALID':
                build = b
                break
            if state in ('FAILED', 'INVALID'):
                print('Apple не принял сборку: смотрите письмо от App Store Connect')
                return 1
        time.sleep(30)
    if not build:
        print('Apple обрабатывает сборку дольше 40 минут: добавьте её в группу позже')
        return 1
    code, res = call('POST', f'/betaGroups/{GROUP_ID}/relationships/builds', {'data': [{'type': 'builds', 'id': build['id']}]})
    print('Добавлена в группу «Тест по ссылке»' if code in (200, 204) else f'Группа: {code} {res}')
    code, res = call('POST', '/betaAppReviewSubmissions', {'data': {'type': 'betaAppReviewSubmissions', 'relationships': {'build': {'data': {'type': 'builds', 'id': build['id']}}}}})
    if code in (200, 201):
        print('Отправлена на бета-проверку Apple')
    else:
        errs = [e.get('detail', '') for e in res.get('errors', [])]
        print(f'Бета-проверка: {code} {errs}')
    # Что Apple думает о сборке сейчас: уже на проверке, одобрена или чего-то ждёт (например, экспортного соответствия)
    code, res = call('GET', f"/builds/{build['id']}/buildBetaDetail")
    if code == 200:
        a = res.get('data', {}).get('attributes', {})
        print(f"Состояние для тестировщиков: внешние {a.get('externalBuildState')}, внутренние {a.get('internalBuildState')}")
    code, res = call('GET', f"/builds/{build['id']}?fields[builds]=usesNonExemptEncryption,processingState,expired")
    if code == 200:
        print(f"Сборка: {res.get('data', {}).get('attributes')}")
    return 0


def record() -> int:
    """Запоминает номер последней сборки до начала новой (для NEWER_THAN)."""
    code, res = call('GET', f'/builds?filter[app]={APP_ID}&sort=-uploadedDate&limit=1')
    last = res['data'][0]['attributes'].get('version') if code == 200 and res.get('data') else '0'
    print(f'Последняя сборка до запуска: {last}')
    with open(os.environ['GITHUB_ENV'], 'a') as f:
        f.write(f'NEWER_THAN={last}\n')
    return 0


if __name__ == '__main__':
    sys.exit(record() if '--record' in sys.argv else main())
