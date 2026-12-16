#!/usr/bin/env python3
"""Запускает команду в псевдотерминале и на каждый вопрос отвечает вариантом по умолчанию (Enter).

Зачем: EAS создаёт сертификат и профиль Apple только в интерактивном режиме, а в CI терминала нет.
Ключ App Store Connect уже задан в переменных окружения, поэтому вход в Apple вопросов не задаёт;
остаются «создать сертификат?», «создать профиль?» — ответ по умолчанию «да».
Код выхода — код команды.
"""
import os
import pty
import select
import sys
import time

PROMPT_MARKS = ('?', '›', '❯', '(Y/n)', '(y/N)')
# Вопросы, на которые Enter не отвечает (нужен вход в Apple): сразу останавливаемся, а не крутимся в цикле.
STOP_MARKS = ('Apple ID:', 'Password', 'Please Enter A Valid Value')


def main() -> int:
    cmd = sys.argv[1:]
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(cmd[0], cmd)
    tail = ''
    last = time.time()
    answered_at = 0.0
    while True:
        r, _, _ = select.select([fd], [], [], 1.0)
        if r:
            try:
                data = os.read(fd, 4096)
            except OSError:
                break
            if not data:
                break
            text = data.decode('utf-8', 'replace')
            sys.stdout.write(text)
            sys.stdout.flush()
            tail = (tail + text)[-400:]
            last = time.time()
            if any(m in tail for m in STOP_MARKS):
                sys.stdout.write('\n[answer-defaults] EAS просит вход в Apple — останавливаю, ключ API не подошёл\n')
                os.kill(pid, 15)
                os.waitpid(pid, 0)
                return 1
            continue
        # Тишина 3 с и на экране вопрос — жмём Enter (не чаще раза в 3 с)
        quiet = time.time() - last
        if quiet > 3 and time.time() - answered_at > 3 and any(m in tail[-200:] for m in PROMPT_MARKS):
            os.write(fd, b'\r')
            sys.stdout.write('\n[answer-defaults] Enter\n')
            answered_at = time.time()
            tail = ''
    _, status = os.waitpid(pid, 0)
    return os.waitstatus_to_exitcode(status)


if __name__ == '__main__':
    sys.exit(main())
