#!/usr/bin/env python3
"""UI probe/screenshot helper for WeiweiSub GUI verification (ctypes user32 + PIL ImageGrab).

Usage:
  python ui_probe.py shot <out.png> [crop=win|full]
  python ui_probe.py rect
  python ui_probe.py action maximize|minimize|restore|close|drag|click:x,y|dblclick:x,y
  python ui_probe.py move x y
"""
import ctypes
import ctypes.wintypes as wt
import os
import sys
import time

user32 = ctypes.windll.user32
try:
    user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
except Exception:
    pass

TITLE = 'WeiweiSub'
CLASS = 'WeiweiSubHost'


def find_window():
    hwnd = user32.FindWindowW(CLASS, None)
    if hwnd:
        return hwnd
    # fallback: enumerate visible top-level windows with title
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, wt.HWND, wt.LPARAM)
    def cb(h, lp):
        if user32.IsWindowVisible(h):
            buf = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(h, buf, 256)
            if buf.value == TITLE:
                found.append(h)
        return True

    user32.EnumWindows(cb, 0)
    return found[0] if found else None


def rect(hwnd):
    r = wt.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return (r.left, r.top, r.right, r.bottom)


def describe(hwnd):
    if not hwnd:
        return {'found': False}
    r = rect(hwnd)
    return {
        'hwnd': hwnd,
        'rect': r,
        'w': r[2] - r[0],
        'h': r[3] - r[1],
        'zoomed': bool(user32.IsZoomed(hwnd)),
        'iconic': bool(user32.IsIconic(hwnd)),
        'visible': bool(user32.IsWindowVisible(hwnd)),
        'foreground': user32.GetForegroundWindow() == hwnd,
    }


def raise_window(hwnd):
    if not hwnd:
        return
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE
    user32.ShowWindow(hwnd, 5)  # SW_SHOW
    # HWND_TOPMOST = -1, SWP_NOMOVE|SWP_NOSIZE|SWP_SHOWWINDOW
    user32.SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0040)
    user32.SetForegroundWindow(hwnd)
    user32.BringWindowToTop(hwnd)
    time.sleep(0.6)


def drop_topmost(hwnd):
    if hwnd:
        user32.SetWindowPos(hwnd, -2, 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0040)


def shot(out, crop='full', top=False):
    from PIL import ImageGrab
    hwnd = find_window()
    if top:
        raise_window(hwnd)
        time.sleep(0.4)
    img = ImageGrab.grab(all_screens=True)
    if top:
        drop_topmost(hwnd)
    if crop == 'win' and hwnd:
        r = rect(hwnd)
        sw = user32.GetSystemMetrics(0)
        sh = user32.GetSystemMetrics(1)
        # all_screens grab origin is virtual screen origin
        vx = user32.GetSystemMetrics(76)
        vy = user32.GetSystemMetrics(77)
        box = (max(0, r[0] - vx), max(0, r[1] - vy), min(img.width, r[2] - vx), min(img.height, r[3] - vy))
        img = img.crop(box)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    img.save(out)
    print('saved', out, img.size)


def mouse_event(flags, dx=0, dy=0, data=0):
    user32.mouse_event(flags, dx, dy, data, 0)


def click_at(x, y, double=False):
    user32.SetCursorPos(int(x), int(y))
    time.sleep(0.15)
    for _ in range(2 if double else 1):
        mouse_event(0x0002, 0, 0, 0, 0)  # left down
        time.sleep(0.06)
        mouse_event(0x0004, 0, 0, 0, 0)  # left up
        time.sleep(0.08)


def drag_from_to(x1, y1, x2, y2):
    user32.SetCursorPos(int(x1), int(y1))
    time.sleep(0.2)
    mouse_event(0x0002, 0, 0, 0, 0)
    time.sleep(0.15)
    steps = 12
    for i in range(1, steps + 1):
        xx = int(x1 + (x2 - x1) * i / steps)
        yy = int(y1 + (y2 - y1) * i / steps)
        user32.SetCursorPos(xx, yy)
        time.sleep(0.03)
    time.sleep(0.15)
    mouse_event(0x0004, 0, 0, 0, 0)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'rect'
    hwnd = find_window()
    if cmd == 'shot':
        out = sys.argv[2] if len(sys.argv) > 2 else 'shot.png'
        crop = sys.argv[3] if len(sys.argv) > 3 else 'full'
        top = len(sys.argv) > 4 and sys.argv[4] == 'top'
        shot(out, crop, top)
    elif cmd == 'rect':
        import json
        print(json.dumps(describe(hwnd), ensure_ascii=False))
    elif cmd == 'action':
        act = sys.argv[2]
        if act == 'maximize':
            user32.ShowWindow(hwnd, 3)
        elif act == 'minimize':
            user32.ShowWindow(hwnd, 6)
        elif act == 'restore':
            user32.ShowWindow(hwnd, 9)
        elif act == 'close':
            user32.PostMessageW(hwnd, 0x0010, 0, 0)
        elif act == 'drag':
            r = rect(hwnd)
            drag_from_to((r[0] + r[2]) // 2, r[1] + 20, (r[0] + r[2]) // 2 - 120, r[1] + 90)
        elif act.startswith('click:'):
            x, y = act[6:].split(',')
            click_at(int(x), int(y))
        elif act.startswith('dblclick:'):
            x, y = act[9:].split(',')
            click_at(int(x), int(y), double=True)
        time.sleep(0.5)
        import json
        print(json.dumps(describe(hwnd), ensure_ascii=False))
    elif cmd == 'move':
        x, y = int(sys.argv[2]), int(sys.argv[3])
        user32.SetCursorPos(x, y)
    else:
        print('unknown command')


if __name__ == '__main__':
    main()
