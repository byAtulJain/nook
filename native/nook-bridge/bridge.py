#!/usr/bin/env python3
"""
Nook Native Windows Bridge (Python 3.12 stdlib ctypes)
Zero third-party dependencies, zero unsigned binaries.
Implements the exact same NDJSON stdio protocol and CLI interface as nook-bridge.exe.
"""

import argparse
import base64
from collections.abc import Iterable
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
import queue
import struct
import sys
import threading
import time
import uuid
import zlib

# ---------------------------------------------------------------------------
# Win32 / COM / WinRT Type & Structure Definitions (x64-safe)
# ---------------------------------------------------------------------------

ULONG_PTR = ctypes.c_size_t
LRESULT = ctypes.c_ssize_t
WPARAM = ctypes.c_size_t
LPARAM = ctypes.c_ssize_t
HHOOK = ctypes.c_void_p
HWINEVENTHOOK = ctypes.c_void_p
HGLOBAL = ctypes.c_void_p
HICON = ctypes.c_void_p
HBITMAP = ctypes.c_void_p
HINSTANCE = ctypes.c_void_p
HCURSOR = ctypes.c_void_p
HBRUSH = ctypes.c_void_p
HMENU = ctypes.c_void_p
HRGN = ctypes.c_void_p
HSTRING = ctypes.c_void_p
HRESULT = ctypes.c_long

HWND_MESSAGE = ctypes.c_void_p(-3)
HWND_TOPMOST = ctypes.c_void_p(-1)

# Constants
WH_KEYBOARD_LL = 13
WH_MOUSE_LL = 14
WM_KEYDOWN = 0x0100
WM_KEYUP = 0x0101
WM_SYSKEYDOWN = 0x0104
WM_SYSKEYUP = 0x0105
WM_TIMER = 0x0113
WM_LBUTTONDOWN = 0x0201
WM_RBUTTONDOWN = 0x0204
WM_CLIPBOARDUPDATE = 0x031D
WM_APP = 0x8000
WM_APP_INVOKE = WM_APP + 10
WM_APP_QUIT = WM_APP + 11
WM_GETICON = 0x007F

TIMER_CLIP_RETRY = 1

LLKHF_INJECTED = 0x10
NOOK_INJECTED_EXTRA_INFO = 0x4E4F4F4B
MI_WP_SIGNATURE = 0xFF515700
MI_WP_SIGNATURE_MASK = 0xFFFFFF00

VK_CONTROL = 0x11
VK_V = 0x56
VK_MENU_MASK = 0xE8
VK_LSHIFT = 0xA0
VK_RSHIFT = 0xA1
VK_LCONTROL = 0xA2
VK_RCONTROL = 0xA3
VK_LMENU = 0xA4
VK_RMENU = 0xA5
VK_LWIN = 0x5B
VK_RWIN = 0x5C
VK_MEDIA_NEXT_TRACK = 0xB0
VK_MEDIA_PREV_TRACK = 0xB1
VK_MEDIA_PLAY_PAUSE = 0xB3

INPUT_KEYBOARD = 1
KEYEVENTF_EXTENDEDKEY = 0x0001
KEYEVENTF_KEYUP = 0x0002

EVENT_SYSTEM_FOREGROUND = 0x0003
WINEVENT_OUTOFCONTEXT = 0x0000
WINEVENT_SKIPOWNPROCESS = 0x0002

GWL_STYLE = -16
GWL_EXSTYLE = -20
WS_POPUP = 0x80000000
WS_VISIBLE = 0x10000000
WS_CLIPSIBLINGS = 0x04000000
WS_CAPTION = 0x00C00000
WS_THICKFRAME = 0x00040000
WS_BORDER = 0x00800000
WS_DLGFRAME = 0x00400000
WS_SYSMENU = 0x00080000
WS_MINIMIZEBOX = 0x00020000
WS_MAXIMIZEBOX = 0x00010000
OVERLAY_STRIP_STYLE = (
    WS_CAPTION
    | WS_THICKFRAME
    | WS_BORDER
    | WS_DLGFRAME
    | WS_SYSMENU
    | WS_MINIMIZEBOX
    | WS_MAXIMIZEBOX
)
WS_EX_TOPMOST = 0x00000008
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_APPWINDOW = 0x00040000
WS_EX_NOACTIVATE = 0x08000000

SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020

RGN_OR = 2

DWMWA_CLOAKED = 14
DWMWA_WINDOW_CORNER_PREFERENCE = 33
DWMWA_BORDER_COLOR = 34
DWMWCP_DONOTROUND = 1
DWMWA_COLOR_NONE = 0xFFFFFFFE

GW_OWNER = 4
SW_SHOW = 5
SW_SHOWNA = 8
SW_RESTORE = 9
ICON_SMALL = 0
ICON_BIG = 1
ICON_SMALL2 = 2
SMTO_ABORTIFHUNG = 0x0002
GCLP_HICON = -14
GCLP_HICONSM = -34
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
ASFW_ANY = 0xFFFFFFFF
CLR_INVALID = 0xFFFFFFFF

CF_BITMAP = 2
CF_DIB = 8
CF_UNICODETEXT = 13
CF_HDROP = 15
CF_DIBV5 = 17
GMEM_MOVEABLE = 0x0002
GMEM_ZEROINIT = 0x0040
GHND = GMEM_MOVEABLE | GMEM_ZEROINIT

CLSCTX_ALL = 23
COINIT_MULTITHREADED = 0x0
COINIT_APARTMENTTHREADED = 0x2
RO_INIT_MULTITHREADED = 1

BI_RGB = 0
DIB_RGB_COLORS = 0
SRCCOPY = 0x00CC0020


class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_ulong),
        ("Data2", ctypes.c_ushort),
        ("Data3", ctypes.c_ushort),
        ("Data4", ctypes.c_ubyte * 8),
    ]

    @classmethod
    def from_str(cls, s: str) -> "GUID":
        u = uuid.UUID(s)
        return cls(
            u.time_low,
            u.time_mid,
            u.time_hi_version,
            (ctypes.c_ubyte * 8)(*u.bytes[8:]),
        )


class POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class MSG(ctypes.Structure):
    _fields_ = [
        ("hwnd", wintypes.HWND),
        ("message", wintypes.UINT),
        ("wParam", WPARAM),
        ("lParam", LPARAM),
        ("time", wintypes.DWORD),
        ("pt", POINT),
    ]


WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, WPARAM, LPARAM)
LOWLEVELKEYBOARDPROC = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, WPARAM, LPARAM)
WINEVENTPROC = ctypes.WINFUNCTYPE(
    None,
    HWINEVENTHOOK,
    wintypes.DWORD,
    wintypes.HWND,
    ctypes.c_long,
    ctypes.c_long,
    wintypes.DWORD,
    wintypes.DWORD,
)
ENUMWINDOWSPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, LPARAM)


class WNDCLASSEXW(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.UINT),
        ("style", wintypes.UINT),
        ("lpfnWndProc", WNDPROC),
        ("cbClsExtra", ctypes.c_int),
        ("cbWndExtra", ctypes.c_int),
        ("hInstance", HINSTANCE),
        ("hIcon", HICON),
        ("hCursor", HCURSOR),
        ("hbrBackground", HBRUSH),
        ("lpszMenuName", wintypes.LPCWSTR),
        ("lpszClassName", wintypes.LPCWSTR),
        ("hIconSm", HICON),
    ]


class KBDLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [
        ("vkCode", wintypes.DWORD),
        ("scanCode", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class MSLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [
        ("pt", POINT),
        ("mouseData", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", wintypes.DWORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", wintypes.DWORD),
        ("wParamL", wintypes.WORD),
        ("wParamH", wintypes.WORD),
    ]


class INPUT_UNION(ctypes.Union):
    _fields_ = [
        ("mi", MOUSEINPUT),
        ("ki", KEYBDINPUT),
        ("hi", HARDWAREINPUT),
    ]


class INPUT(ctypes.Structure):
    _fields_ = [
        ("type", wintypes.DWORD),
        ("u", INPUT_UNION),
    ]


class DROPFILES(ctypes.Structure):
    _fields_ = [
        ("pFiles", wintypes.DWORD),
        ("pt", POINT),
        ("fNC", wintypes.BOOL),
        ("fWide", wintypes.BOOL),
    ]


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ("biSize", wintypes.DWORD),
        ("biWidth", ctypes.c_long),
        ("biHeight", ctypes.c_long),
        ("biPlanes", wintypes.WORD),
        ("biBitCount", wintypes.WORD),
        ("biCompression", wintypes.DWORD),
        ("biSizeImage", wintypes.DWORD),
        ("biXPelsPerMeter", ctypes.c_long),
        ("biYPelsPerMeter", ctypes.c_long),
        ("biClrUsed", wintypes.DWORD),
        ("biClrImportant", wintypes.DWORD),
    ]


class BITMAPINFO(ctypes.Structure):
    _fields_ = [
        ("bmiHeader", BITMAPINFOHEADER),
        ("bmiColors", wintypes.DWORD * 3),
    ]


class GdiplusStartupInput(ctypes.Structure):
    _fields_ = [
        ("GdiplusVersion", ctypes.c_uint32),
        ("DebugEventCallback", ctypes.c_void_p),
        ("SuppressBackgroundThread", wintypes.BOOL),
        ("SuppressExternalCodecs", wintypes.BOOL),
    ]


class GpRect(ctypes.Structure):
    _fields_ = [
        ("X", ctypes.c_int),
        ("Y", ctypes.c_int),
        ("Width", ctypes.c_int),
        ("Height", ctypes.c_int),
    ]


class BitmapData(ctypes.Structure):
    _fields_ = [
        ("Width", ctypes.c_uint),
        ("Height", ctypes.c_uint),
        ("Stride", ctypes.c_int),
        ("PixelFormat", ctypes.c_int),
        ("Scan0", ctypes.c_void_p),
        ("Reserved", ULONG_PTR),
    ]


# ---------------------------------------------------------------------------
# DLL Loading & Explicit x64 Function Prototypes
# ---------------------------------------------------------------------------

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
dwmapi = ctypes.WinDLL("dwmapi", use_last_error=True)
shell32 = ctypes.WinDLL("shell32", use_last_error=True)
ole32 = ctypes.WinDLL("ole32", use_last_error=True)
combase = ctypes.WinDLL("combase", use_last_error=True)
gdiplus = ctypes.WinDLL("gdiplus", use_last_error=True)

# kernel32
kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
kernel32.GetModuleHandleW.restype = HINSTANCE
kernel32.GetCurrentThreadId.argtypes = []
kernel32.GetCurrentThreadId.restype = wintypes.DWORD
kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,
    wintypes.LPWSTR,
    ctypes.POINTER(wintypes.DWORD),
]
kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL
kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
kernel32.GlobalAlloc.restype = HGLOBAL
kernel32.GlobalLock.argtypes = [HGLOBAL]
kernel32.GlobalLock.restype = ctypes.c_void_p
kernel32.GlobalUnlock.argtypes = [HGLOBAL]
kernel32.GlobalUnlock.restype = wintypes.BOOL
kernel32.GlobalSize.argtypes = [HGLOBAL]
kernel32.GlobalSize.restype = ctypes.c_size_t
kernel32.GlobalFree.argtypes = [HGLOBAL]
kernel32.GlobalFree.restype = HGLOBAL
try:
    kernel32.GetCurrentPackageFullName.argtypes = [
        ctypes.POINTER(wintypes.UINT),
        wintypes.LPWSTR,
    ]
    kernel32.GetCurrentPackageFullName.restype = ctypes.c_long
except AttributeError:
    pass

# user32
try:
    user32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
    user32.SetProcessDpiAwarenessContext.restype = wintypes.BOOL
except AttributeError:
    pass
user32.SetProcessDPIAware.argtypes = []
user32.SetProcessDPIAware.restype = wintypes.BOOL

user32.RegisterClassExW.argtypes = [ctypes.POINTER(WNDCLASSEXW)]
user32.RegisterClassExW.restype = wintypes.ATOM
user32.CreateWindowExW.argtypes = [
    wintypes.DWORD,
    wintypes.LPCWSTR,
    wintypes.LPCWSTR,
    wintypes.DWORD,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.HWND,
    HMENU,
    HINSTANCE,
    ctypes.c_void_p,
]
user32.CreateWindowExW.restype = wintypes.HWND
user32.DestroyWindow.argtypes = [wintypes.HWND]
user32.DestroyWindow.restype = wintypes.BOOL
user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, WPARAM, LPARAM]
user32.DefWindowProcW.restype = LRESULT
user32.GetMessageW.argtypes = [ctypes.POINTER(MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
user32.GetMessageW.restype = wintypes.BOOL
user32.TranslateMessage.argtypes = [ctypes.POINTER(MSG)]
user32.TranslateMessage.restype = wintypes.BOOL
user32.DispatchMessageW.argtypes = [ctypes.POINTER(MSG)]
user32.DispatchMessageW.restype = LRESULT
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, WPARAM, LPARAM]
user32.PostMessageW.restype = wintypes.BOOL
user32.PostQuitMessage.argtypes = [ctypes.c_int]
user32.PostQuitMessage.restype = None
user32.SetTimer.argtypes = [wintypes.HWND, ULONG_PTR, wintypes.UINT, ctypes.c_void_p]
user32.SetTimer.restype = ULONG_PTR
user32.KillTimer.argtypes = [wintypes.HWND, ULONG_PTR]
user32.KillTimer.restype = wintypes.BOOL

user32.SetWindowsHookExW.argtypes = [ctypes.c_int, LOWLEVELKEYBOARDPROC, HINSTANCE, wintypes.DWORD]
user32.SetWindowsHookExW.restype = HHOOK
user32.UnhookWindowsHookEx.argtypes = [HHOOK]
user32.UnhookWindowsHookEx.restype = wintypes.BOOL
user32.CallNextHookEx.argtypes = [HHOOK, ctypes.c_int, WPARAM, LPARAM]
user32.CallNextHookEx.restype = LRESULT
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short
user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int]
user32.SendInput.restype = wintypes.UINT

user32.SetWinEventHook.argtypes = [
    wintypes.DWORD,
    wintypes.DWORD,
    HINSTANCE,
    WINEVENTPROC,
    wintypes.DWORD,
    wintypes.DWORD,
    wintypes.DWORD,
]
user32.SetWinEventHook.restype = HWINEVENTHOOK
user32.UnhookWinEvent.argtypes = [HWINEVENTHOOK]
user32.UnhookWinEvent.restype = wintypes.BOOL

user32.EnumWindows.argtypes = [ENUMWINDOWSPROC, LPARAM]
user32.EnumWindows.restype = wintypes.BOOL
user32.EnumChildWindows.argtypes = [wintypes.HWND, ENUMWINDOWSPROC, LPARAM]
user32.EnumChildWindows.restype = wintypes.BOOL
user32.IsWindow.argtypes = [wintypes.HWND]
user32.IsWindow.restype = wintypes.BOOL
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL
user32.IsWindowEnabled.argtypes = [wintypes.HWND]
user32.IsWindowEnabled.restype = wintypes.BOOL
user32.EnableWindow.argtypes = [wintypes.HWND, wintypes.BOOL]
user32.EnableWindow.restype = wintypes.BOOL
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL
user32.GetWindowTextLengthW.argtypes = [wintypes.HWND]
user32.GetWindowTextLengthW.restype = ctypes.c_int
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.restype = ctypes.c_int
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetClassNameW.restype = ctypes.c_int
user32.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
user32.GetWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.GetForegroundWindow.argtypes = []
user32.GetForegroundWindow.restype = wintypes.HWND
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.SetForegroundWindow.restype = wintypes.BOOL
user32.BringWindowToTop.argtypes = [wintypes.HWND]
user32.BringWindowToTop.restype = wintypes.BOOL
user32.SetFocus.argtypes = [wintypes.HWND]
user32.SetFocus.restype = wintypes.HWND
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.ShowWindow.restype = wintypes.BOOL
user32.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
user32.AttachThreadInput.restype = wintypes.BOOL
user32.AllowSetForegroundWindow.argtypes = [wintypes.DWORD]
user32.AllowSetForegroundWindow.restype = wintypes.BOOL
user32.LockWorkStation.argtypes = []
user32.LockWorkStation.restype = wintypes.BOOL

if ctypes.sizeof(ctypes.c_void_p) == 8:
    user32.GetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
    user32.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
    user32.SetWindowLongPtrW.restype = ctypes.c_ssize_t
    user32.GetClassLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetClassLongPtrW.restype = ULONG_PTR
    _get_window_long_ptr = user32.GetWindowLongPtrW
    _set_window_long_ptr = user32.SetWindowLongPtrW
    _get_class_long_ptr = user32.GetClassLongPtrW
else:
    user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetWindowLongW.restype = ctypes.c_long
    user32.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
    user32.SetWindowLongW.restype = ctypes.c_long
    user32.GetClassLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetClassLongW.restype = wintypes.DWORD
    _get_window_long_ptr = user32.GetWindowLongW
    _set_window_long_ptr = user32.SetWindowLongW
    _get_class_long_ptr = user32.GetClassLongW

user32.SetWindowPos.argtypes = [
    wintypes.HWND,
    wintypes.HWND,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.UINT,
]
user32.SetWindowPos.restype = wintypes.BOOL
user32.SetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPCWSTR]
user32.SetWindowTextW.restype = wintypes.BOOL
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.SetWindowRgn.argtypes = [wintypes.HWND, HRGN, wintypes.BOOL]
user32.SetWindowRgn.restype = ctypes.c_int
try:
    user32.GetDpiForWindow.argtypes = [wintypes.HWND]
    user32.GetDpiForWindow.restype = wintypes.UINT
except AttributeError:
    pass
try:
    user32.GetDpiForSystem.argtypes = []
    user32.GetDpiForSystem.restype = wintypes.UINT
except AttributeError:
    pass

user32.SendMessageTimeoutW.argtypes = [
    wintypes.HWND,
    wintypes.UINT,
    WPARAM,
    LPARAM,
    wintypes.UINT,
    wintypes.UINT,
    ctypes.POINTER(ULONG_PTR),
]
user32.SendMessageTimeoutW.restype = LRESULT
user32.DestroyIcon.argtypes = [HICON]
user32.DestroyIcon.restype = wintypes.BOOL
user32.GetDC.argtypes = [wintypes.HWND]
user32.GetDC.restype = wintypes.HDC
user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
user32.ReleaseDC.restype = ctypes.c_int

user32.AddClipboardFormatListener.argtypes = [wintypes.HWND]
user32.AddClipboardFormatListener.restype = wintypes.BOOL
user32.RemoveClipboardFormatListener.argtypes = [wintypes.HWND]
user32.RemoveClipboardFormatListener.restype = wintypes.BOOL
user32.GetClipboardSequenceNumber.argtypes = []
user32.GetClipboardSequenceNumber.restype = wintypes.DWORD
user32.OpenClipboard.argtypes = [wintypes.HWND]
user32.OpenClipboard.restype = wintypes.BOOL
user32.CloseClipboard.argtypes = []
user32.CloseClipboard.restype = wintypes.BOOL
user32.EmptyClipboard.argtypes = []
user32.EmptyClipboard.restype = wintypes.BOOL
user32.IsClipboardFormatAvailable.argtypes = [wintypes.UINT]
user32.IsClipboardFormatAvailable.restype = wintypes.BOOL
user32.GetClipboardData.argtypes = [wintypes.UINT]
user32.GetClipboardData.restype = ctypes.c_void_p
user32.SetClipboardData.argtypes = [wintypes.UINT, ctypes.c_void_p]
user32.SetClipboardData.restype = ctypes.c_void_p
user32.RegisterClipboardFormatW.argtypes = [wintypes.LPCWSTR]
user32.RegisterClipboardFormatW.restype = wintypes.UINT

# gdi32
gdi32.GetPixel.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]
gdi32.GetPixel.restype = wintypes.DWORD
gdi32.CreateCompatibleDC.argtypes = [wintypes.HDC]
gdi32.CreateCompatibleDC.restype = wintypes.HDC
gdi32.DeleteDC.argtypes = [wintypes.HDC]
gdi32.DeleteDC.restype = wintypes.BOOL
gdi32.SelectObject.argtypes = [wintypes.HDC, ctypes.c_void_p]
gdi32.SelectObject.restype = ctypes.c_void_p
gdi32.DeleteObject.argtypes = [ctypes.c_void_p]
gdi32.DeleteObject.restype = wintypes.BOOL
gdi32.CreateRectRgn.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int]
gdi32.CreateRectRgn.restype = HRGN
gdi32.CreateRoundRectRgn.argtypes = [
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
]
gdi32.CreateRoundRectRgn.restype = HRGN
gdi32.CombineRgn.argtypes = [HRGN, HRGN, HRGN, ctypes.c_int]
gdi32.CombineRgn.restype = ctypes.c_int
gdi32.CreateDIBSection.argtypes = [
    wintypes.HDC,
    ctypes.POINTER(BITMAPINFO),
    wintypes.UINT,
    ctypes.POINTER(ctypes.c_void_p),
    wintypes.HANDLE,
    wintypes.DWORD,
]
gdi32.CreateDIBSection.restype = HBITMAP
gdi32.BitBlt.argtypes = [
    wintypes.HDC,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.HDC,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.DWORD,
]
gdi32.BitBlt.restype = wintypes.BOOL

# dwmapi
dwmapi.DwmGetWindowAttribute.argtypes = [
    wintypes.HWND,
    wintypes.DWORD,
    ctypes.c_void_p,
    wintypes.DWORD,
]
dwmapi.DwmGetWindowAttribute.restype = HRESULT
dwmapi.DwmSetWindowAttribute.argtypes = [
    wintypes.HWND,
    wintypes.DWORD,
    ctypes.c_void_p,
    wintypes.DWORD,
]
dwmapi.DwmSetWindowAttribute.restype = HRESULT

# shell32
shell32.DragQueryFileW.argtypes = [ctypes.c_void_p, wintypes.UINT, wintypes.LPWSTR, wintypes.UINT]
shell32.DragQueryFileW.restype = wintypes.UINT
shell32.ExtractIconExW.argtypes = [
    wintypes.LPCWSTR,
    ctypes.c_int,
    ctypes.POINTER(HICON),
    ctypes.POINTER(HICON),
    wintypes.UINT,
]
shell32.ExtractIconExW.restype = wintypes.UINT
shell32.ShellExecuteW.argtypes = [
    wintypes.HWND,
    wintypes.LPCWSTR,
    wintypes.LPCWSTR,
    wintypes.LPCWSTR,
    wintypes.LPCWSTR,
    ctypes.c_int,
]
shell32.ShellExecuteW.restype = HINSTANCE

# ole32 / combase
ole32.CoInitializeEx.argtypes = [ctypes.c_void_p, wintypes.DWORD]
ole32.CoInitializeEx.restype = HRESULT
ole32.CoUninitialize.argtypes = []
ole32.CoUninitialize.restype = None
ole32.CoCreateInstance.argtypes = [
    ctypes.POINTER(GUID),
    ctypes.c_void_p,
    wintypes.DWORD,
    ctypes.POINTER(GUID),
    ctypes.POINTER(ctypes.c_void_p),
]
ole32.CoCreateInstance.restype = HRESULT
ole32.CreateStreamOnHGlobal.argtypes = [HGLOBAL, wintypes.BOOL, ctypes.POINTER(ctypes.c_void_p)]
ole32.CreateStreamOnHGlobal.restype = HRESULT

combase.RoInitialize.argtypes = [ctypes.c_int]
combase.RoInitialize.restype = HRESULT
combase.RoUninitialize.argtypes = []
combase.RoUninitialize.restype = None
combase.RoGetActivationFactory.argtypes = [
    HSTRING,
    ctypes.POINTER(GUID),
    ctypes.POINTER(ctypes.c_void_p),
]
combase.RoGetActivationFactory.restype = HRESULT
combase.WindowsCreateString.argtypes = [wintypes.LPCWSTR, wintypes.UINT, ctypes.POINTER(HSTRING)]
combase.WindowsCreateString.restype = HRESULT
combase.WindowsDeleteString.argtypes = [HSTRING]
combase.WindowsDeleteString.restype = HRESULT
combase.WindowsGetStringRawBuffer.argtypes = [HSTRING, ctypes.POINTER(wintypes.UINT)]
combase.WindowsGetStringRawBuffer.restype = wintypes.LPCWSTR

# gdiplus
PixelFormat32bppARGB = 0x26200A
ImageLockModeRead = 1
InterpolationModeHighQualityBicubic = 7
SmoothingModeHighQuality = 2
PixelOffsetModeHighQuality = 2

gdiplus.GdiplusStartup.argtypes = [
    ctypes.POINTER(ULONG_PTR),
    ctypes.POINTER(GdiplusStartupInput),
    ctypes.c_void_p,
]
gdiplus.GdiplusStartup.restype = ctypes.c_int
gdiplus.GdiplusShutdown.argtypes = [ULONG_PTR]
gdiplus.GdiplusShutdown.restype = None
gdiplus.GdipCreateBitmapFromFile.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_void_p)]
gdiplus.GdipCreateBitmapFromFile.restype = ctypes.c_int
gdiplus.GdipCreateBitmapFromStream.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
gdiplus.GdipCreateBitmapFromStream.restype = ctypes.c_int
gdiplus.GdipCreateBitmapFromHICON.argtypes = [HICON, ctypes.POINTER(ctypes.c_void_p)]
gdiplus.GdipCreateBitmapFromHICON.restype = ctypes.c_int
gdiplus.GdipCreateBitmapFromHBITMAP.argtypes = [HBITMAP, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
gdiplus.GdipCreateBitmapFromHBITMAP.restype = ctypes.c_int
gdiplus.GdipCreateBitmapFromScan0.argtypes = [
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_void_p,
    ctypes.POINTER(ctypes.c_void_p),
]
gdiplus.GdipCreateBitmapFromScan0.restype = ctypes.c_int
gdiplus.GdipGetImageWidth.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint)]
gdiplus.GdipGetImageWidth.restype = ctypes.c_int
gdiplus.GdipGetImageHeight.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint)]
gdiplus.GdipGetImageHeight.restype = ctypes.c_int
gdiplus.GdipGetImageGraphicsContext.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
gdiplus.GdipGetImageGraphicsContext.restype = ctypes.c_int
gdiplus.GdipSetInterpolationMode.argtypes = [ctypes.c_void_p, ctypes.c_int]
gdiplus.GdipSetInterpolationMode.restype = ctypes.c_int
gdiplus.GdipSetSmoothingMode.argtypes = [ctypes.c_void_p, ctypes.c_int]
gdiplus.GdipSetSmoothingMode.restype = ctypes.c_int
gdiplus.GdipSetPixelOffsetMode.argtypes = [ctypes.c_void_p, ctypes.c_int]
gdiplus.GdipSetPixelOffsetMode.restype = ctypes.c_int
gdiplus.GdipGraphicsClear.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
gdiplus.GdipGraphicsClear.restype = ctypes.c_int
gdiplus.GdipDrawImageRectI.argtypes = [
    ctypes.c_void_p,
    ctypes.c_void_p,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
]
gdiplus.GdipDrawImageRectI.restype = ctypes.c_int
gdiplus.GdipDeleteGraphics.argtypes = [ctypes.c_void_p]
gdiplus.GdipDeleteGraphics.restype = ctypes.c_int
gdiplus.GdipBitmapLockBits.argtypes = [
    ctypes.c_void_p,
    ctypes.POINTER(GpRect),
    ctypes.c_uint,
    ctypes.c_int,
    ctypes.POINTER(BitmapData),
]
gdiplus.GdipBitmapLockBits.restype = ctypes.c_int
gdiplus.GdipBitmapUnlockBits.argtypes = [ctypes.c_void_p, ctypes.POINTER(BitmapData)]
gdiplus.GdipBitmapUnlockBits.restype = ctypes.c_int
gdiplus.GdipDisposeImage.argtypes = [ctypes.c_void_p]
gdiplus.GdipDisposeImage.restype = ctypes.c_int


# ---------------------------------------------------------------------------
# Pure Stdlib PNG Encoder & GDI+ Image Helpers
# ---------------------------------------------------------------------------

_gdiplus_lock = threading.Lock()
_gdiplus_token = ULONG_PTR(0)


def gdiplus_init() -> None:
    global _gdiplus_token
    with _gdiplus_lock:
        if _gdiplus_token.value != 0:
            return
        si = GdiplusStartupInput(1, None, False, False)
        gdiplus.GdiplusStartup(ctypes.byref(_gdiplus_token), ctypes.byref(si), None)


def gdiplus_shutdown() -> None:
    global _gdiplus_token
    with _gdiplus_lock:
        if _gdiplus_token.value != 0:
            gdiplus.GdiplusShutdown(_gdiplus_token)
            _gdiplus_token = ULONG_PTR(0)


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type)
    crc = zlib.crc32(data, crc) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def encode_png_rgba(width: int, height: int, rgba_bytes: bytes) -> bytes:
    row_len = width * 4
    raw = bytearray((row_len + 1) * height)
    dst = 0
    src = 0
    for _ in range(height):
        raw[dst] = 0  # Filter type None
        raw[dst + 1 : dst + 1 + row_len] = rgba_bytes[src : src + row_len]
        dst += row_len + 1
        src += row_len
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    compressed = zlib.compress(bytes(raw), level=6)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", compressed)
        + _png_chunk(b"IEND", b"")
    )


def _bgra_to_rgba(bgra: bytes, width: int, height: int, stride: int, force_opaque_if_zero_alpha: bool = False) -> bytes:
    out = bytearray(width * height * 4)
    has_non_zero_alpha = False
    has_non_zero_rgb = False
    dst = 0
    row_bytes = width * 4
    for y in range(height):
        row_start = y * stride
        row = bgra[row_start : row_start + row_bytes]
        out[dst : dst + row_bytes : 4] = row[2::4]  # R
        out[dst + 1 : dst + row_bytes : 4] = row[1::4]  # G
        out[dst + 2 : dst + row_bytes : 4] = row[0::4]  # B
        out[dst + 3 : dst + row_bytes : 4] = row[3::4]  # A
        if force_opaque_if_zero_alpha and not has_non_zero_alpha:
            if any(row[3::4]):
                has_non_zero_alpha = True
            elif not has_non_zero_rgb and (any(row[0::4]) or any(row[1::4]) or any(row[2::4])):
                has_non_zero_rgb = True
        dst += row_bytes

    if force_opaque_if_zero_alpha and not has_non_zero_alpha and has_non_zero_rgb:
        out[3::4] = bytes([255]) * (width * height)
    return bytes(out)


def _gdip_bitmap_to_bgra(gp_bitmap: ctypes.c_void_p) -> tuple[int, int, bytes] | None:
    w = ctypes.c_uint(0)
    h = ctypes.c_uint(0)
    if gdiplus.GdipGetImageWidth(gp_bitmap, ctypes.byref(w)) != 0:
        return None
    if gdiplus.GdipGetImageHeight(gp_bitmap, ctypes.byref(h)) != 0:
        return None
    width, height = int(w.value), int(h.value)
    if width <= 0 or height <= 0:
        return None

    rect = GpRect(0, 0, width, height)
    bd = BitmapData()
    status = gdiplus.GdipBitmapLockBits(
        gp_bitmap, ctypes.byref(rect), ImageLockModeRead, PixelFormat32bppARGB, ctypes.byref(bd)
    )
    if status != 0 or not bd.Scan0:
        return None
    try:
        stride = bd.Stride
        if stride > 0:
            raw = ctypes.string_at(bd.Scan0, stride * height)
        else:
            abs_stride = -stride
            raw_buf = bytearray(abs_stride * height)
            base_ptr = bd.Scan0
            for y in range(height):
                row_ptr = base_ptr + y * stride
                raw_buf[y * abs_stride : (y + 1) * abs_stride] = ctypes.string_at(row_ptr, abs_stride)
            raw = bytes(raw_buf)
            stride = abs_stride
        if stride == width * 4:
            return width, height, raw
        packed = bytearray(width * height * 4)
        row_bytes = width * 4
        for y in range(height):
            packed[y * row_bytes : (y + 1) * row_bytes] = raw[y * stride : y * stride + row_bytes]
        return width, height, bytes(packed)
    finally:
        gdiplus.GdipBitmapUnlockBits(gp_bitmap, ctypes.byref(bd))


def _gdip_resize_to_png(gp_bitmap: ctypes.c_void_p, target_w: int, target_h: int, force_opaque_if_zero: bool = False) -> bytes | None:
    resized = ctypes.c_void_p()
    if gdiplus.GdipCreateBitmapFromScan0(target_w, target_h, 0, PixelFormat32bppARGB, None, ctypes.byref(resized)) != 0:
        return None
    try:
        gfx = ctypes.c_void_p()
        if gdiplus.GdipGetImageGraphicsContext(resized, ctypes.byref(gfx)) != 0:
            return None
        try:
            gdiplus.GdipGraphicsClear(gfx, 0)
            gdiplus.GdipSetInterpolationMode(gfx, InterpolationModeHighQualityBicubic)
            gdiplus.GdipSetSmoothingMode(gfx, SmoothingModeHighQuality)
            gdiplus.GdipSetPixelOffsetMode(gfx, PixelOffsetModeHighQuality)
            if gdiplus.GdipDrawImageRectI(gfx, gp_bitmap, 0, 0, target_w, target_h) != 0:
                return None
        finally:
            gdiplus.GdipDeleteGraphics(gfx)

        locked = _gdip_bitmap_to_bgra(resized)
        if not locked:
            return None
        w, h, bgra = locked
        rgba = _bgra_to_rgba(bgra, w, h, w * 4, force_opaque_if_zero_alpha=force_opaque_if_zero)
        return encode_png_rgba(w, h, rgba)
    finally:
        gdiplus.GdipDisposeImage(resized)


def _gdip_bitmap_from_bytes(img_bytes: bytes) -> ctypes.c_void_p | None:
    hmem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(img_bytes))
    if not hmem:
        return None
    ptr = kernel32.GlobalLock(hmem)
    if not ptr:
        kernel32.GlobalFree(hmem)
        return None
    try:
        ctypes.memmove(ptr, img_bytes, len(img_bytes))
    finally:
        kernel32.GlobalUnlock(hmem)

    stream = ctypes.c_void_p()
    hr = ole32.CreateStreamOnHGlobal(hmem, True, ctypes.byref(stream))
    if hr != 0 or not stream.value:
        kernel32.GlobalFree(hmem)
        return None
    try:
        gp_bmp = ctypes.c_void_p()
        status = gdiplus.GdipCreateBitmapFromStream(stream, ctypes.byref(gp_bmp))
        if status != 0 or not gp_bmp.value:
            return None
        return gp_bmp
    finally:
        _com_release(stream.value)


def render_hicon_to_png_data_url(hicon: int) -> str | None:
    if not hicon:
        return None
    with _gdiplus_lock:
        gp_bmp = ctypes.c_void_p()
        if gdiplus.GdipCreateBitmapFromHICON(ctypes.c_void_p(hicon), ctypes.byref(gp_bmp)) != 0 or not gp_bmp.value:
            return None
        try:
            png = _gdip_resize_to_png(gp_bmp, 32, 32, force_opaque_if_zero=True)
            if not png:
                return None
            return "data:image/png;base64," + base64.b64encode(png).decode("ascii")
        finally:
            gdiplus.GdipDisposeImage(gp_bmp)


MAX_THUMB_PASSTHROUGH_BYTES = 512 * 1024


def _detect_image_mime(raw: bytes) -> str | None:
    if not raw:
        return None
    if len(raw) >= 8 and raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(raw) >= 3 and raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    if len(raw) >= 4 and raw[:4] == b"GIF8":
        return "image/gif"
    if len(raw) >= 2 and raw[:2] == b"BM":
        return "image/bmp"
    return None


def _raw_image_fallback_data_url(raw: bytes) -> str | None:
    if not raw or len(raw) > MAX_THUMB_PASSTHROUGH_BYTES:
        return None
    mime = _detect_image_mime(raw)
    if not mime:
        return None
    return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"


def render_image_bytes_to_thumbnail_data_url(img_bytes: bytes, max_dim: int = 128) -> str | None:
    if not img_bytes:
        return None
    if _gdiplus_token.value == 0:
        gdiplus_init()
    with _gdiplus_lock:
        gp_bmp = _gdip_bitmap_from_bytes(img_bytes)
        if gp_bmp:
            try:
                w = ctypes.c_uint(0)
                h = ctypes.c_uint(0)
                if (
                    gdiplus.GdipGetImageWidth(gp_bmp, ctypes.byref(w)) == 0
                    and gdiplus.GdipGetImageHeight(gp_bmp, ctypes.byref(h)) == 0
                ):
                    width, height = int(w.value), int(h.value)
                    if width > 0 and height > 0:
                        scale = min(1.0, float(max_dim) / float(max(width, height)))
                        out_w = max(1, int(round(width * scale)))
                        out_h = max(1, int(round(height * scale)))
                        png = _gdip_resize_to_png(gp_bmp, out_w, out_h, force_opaque_if_zero=True)
                        if png:
                            return "data:image/png;base64," + base64.b64encode(png).decode("ascii")
            finally:
                gdiplus.GdipDisposeImage(gp_bmp)
    return _raw_image_fallback_data_url(img_bytes)


# ---------------------------------------------------------------------------
# COM / WinRT Low-Level Helpers
# ---------------------------------------------------------------------------

def _com_vtable_fn(ptr: int, slot: int, restype, *argtypes):
    vtbl = ctypes.cast(ptr, ctypes.POINTER(ctypes.c_void_p))[0]
    fn_addr = ctypes.cast(vtbl, ctypes.POINTER(ctypes.c_void_p))[slot]
    proto = ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)
    return proto(fn_addr)


def _com_query_interface(ptr: int, iid: GUID) -> int:
    if not ptr:
        return 0
    out = ctypes.c_void_p()
    qi = _com_vtable_fn(ptr, 0, HRESULT, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))
    hr = qi(ptr, ctypes.byref(iid), ctypes.byref(out))
    return out.value or 0 if hr == 0 else 0


def _com_release(ptr: int) -> None:
    if not ptr:
        return
    try:
        rel = _com_vtable_fn(ptr, 2, ctypes.c_ulong)
        rel(ptr)
    except Exception:
        pass


def _hstring_to_py(hstr: int) -> str:
    if not hstr:
        return ""
    try:
        length = wintypes.UINT(0)
        buf = combase.WindowsGetStringRawBuffer(ctypes.c_void_p(hstr), ctypes.byref(length))
        return buf if buf else ""
    finally:
        combase.WindowsDeleteString(ctypes.c_void_p(hstr))


def _make_hstring(text: str) -> ctypes.c_void_p:
    hstr = ctypes.c_void_p()
    hr = combase.WindowsCreateString(text, len(text), ctypes.byref(hstr))
    if hr != 0:
        raise OSError(f"WindowsCreateString failed: 0x{hr & 0xFFFFFFFF:08X}")
    return hstr


# ---------------------------------------------------------------------------
# Protocol (Thread-Safe UTF-8 NDJSON without BOM)
# ---------------------------------------------------------------------------

class Protocol:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._out = sys.stdout.buffer

    def write_raw(self, payload: dict) -> None:
        line = (json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
        with self._lock:
            try:
                self._out.write(line)
                self._out.flush()
            except Exception as ex:
                self.log_stderr(f"Protocol.write_raw failed: {ex}")

    def write_event(self, event_name: str, fields: dict | None = None) -> None:
        env: dict = {"event": event_name}
        if fields:
            env.update(fields)
        self.write_raw(env)

    def write_response(
        self,
        req_id,
        cmd: str | None,
        ok: bool,
        data=None,
        error: str | None = None,
    ) -> None:
        env: dict = {}
        if req_id is not None:
            env["id"] = req_id
        if cmd:
            env["cmd"] = cmd
        env["ok"] = bool(ok)
        if ok:
            if data is not None:
                env["data"] = data
        else:
            env["error"] = error or "Unknown error"
        self.write_raw(env)

    def write_error_event(self, source: str, message: str) -> None:
        self.write_event("error", {"source": source or "bridge", "message": message or "Unknown error"})

    @staticmethod
    def log_stderr(message: str) -> None:
        try:
            sys.stderr.write(f"[nook-bridge] {message}\n")
            sys.stderr.flush()
        except Exception:
            pass

    @staticmethod
    def get_cmd(msg: dict) -> str:
        for k in ("cmd", "command", "type"):
            v = msg.get(k)
            if isinstance(v, str) and v.strip():
                return v.strip().lower()
        return ""

    @staticmethod
    def _lookup(msg: dict, key: str):
        if key in msg and msg[key] is not None:
            return True, msg[key]
        for container in ("payload", "params", "data", "args"):
            sub = msg.get(container)
            if isinstance(sub, dict) and key in sub and sub[key] is not None:
                return True, sub[key]
        return False, None

    @classmethod
    def has_key(cls, msg: dict, key: str) -> bool:
        found, _ = cls._lookup(msg, key)
        return found

    @classmethod
    def get_str(cls, msg: dict, key: str, fallback: str | None = "") -> str | None:
        found, val = cls._lookup(msg, key)
        if not found:
            return fallback
        return str(val)

    @classmethod
    def get_bool(cls, msg: dict, key: str, fallback: bool = False) -> bool:
        found, val = cls._lookup(msg, key)
        if not found:
            return fallback
        if isinstance(val, bool):
            return val
        if isinstance(val, (int, float)):
            return bool(val)
        return str(val).strip().lower() in ("true", "1", "yes")

    @classmethod
    def get_int(cls, msg: dict, key: str, fallback: int = 0) -> int:
        found, val = cls._lookup(msg, key)
        if not found:
            return fallback
        try:
            return int(round(float(val)))
        except Exception:
            return fallback

    @classmethod
    def get_float(cls, msg: dict, key: str, fallback: float = 0.0) -> float:
        found, val = cls._lookup(msg, key)
        if not found:
            return fallback
        try:
            return float(val)
        except Exception:
            return fallback

    @classmethod
    def get_dict(cls, msg: dict, key: str) -> dict | None:
        found, val = cls._lookup(msg, key)
        return val if found and isinstance(val, dict) else None

    @classmethod
    def get_list(cls, msg: dict, key: str) -> list | None:
        found, val = cls._lookup(msg, key)
        return val if found and isinstance(val, list) else None


# ---------------------------------------------------------------------------
# Keyboard Hook (WH_KEYBOARD_LL)
# ---------------------------------------------------------------------------

MOD_NONE = 0
MOD_CTRL = 1
MOD_ALT = 2
MOD_SHIFT = 4
MOD_WIN = 8

KEY_TOKEN_MAP = {
    "SPACE": 0x20,
    "SPACEBAR": 0x20,
    "TAB": 0x09,
    "ENTER": 0x0D,
    "RETURN": 0x0D,
    "ESC": 0x1B,
    "ESCAPE": 0x1B,
    "BACKSPACE": 0x08,
    "BS": 0x08,
    "DELETE": 0x2E,
    "DEL": 0x2E,
    "INSERT": 0x2D,
    "INS": 0x2D,
    "HOME": 0x24,
    "END": 0x23,
    "PAGEUP": 0x21,
    "PGUP": 0x21,
    "PAGEDOWN": 0x22,
    "PGDN": 0x22,
    "UP": 0x26,
    "ARROWUP": 0x26,
    "DOWN": 0x28,
    "ARROWDOWN": 0x28,
    "LEFT": 0x25,
    "ARROWLEFT": 0x25,
    "RIGHT": 0x27,
    "ARROWRIGHT": 0x27,
    "BACKTICK": 0xC0,
    "GRAVE": 0xC0,
    "TILDE": 0xC0,
    "OEM3": 0xC0,
    "BACKQUOTE": 0xC0,
    "MINUS": 0xBD,
    "PLUS": 0xBB,
    "EQUAL": 0xBB,
    "EQUALS": 0xBB,
    "CAPSLOCK": 0x14,
}

SINGLE_CHAR_VK = {
    "`": 0xC0,
    "~": 0xC0,
    "-": 0xBD,
    "=": 0xBB,
    "[": 0xDB,
    "]": 0xDD,
    "\\": 0xDC,
    ";": 0xBA,
    "'": 0xDE,
    ",": 0xBC,
    ".": 0xBE,
    "/": 0xBF,
}


class HotkeySpec:
    def __init__(self, raw: str = "") -> None:
        self.raw = raw or ""
        self.modifiers = MOD_NONE
        self.trigger_vk = 0
        self.is_valid = False
        self.is_modifier_only = False

    @classmethod
    def parse(cls, raw: str | None) -> "HotkeySpec":
        spec = cls(raw or "")
        if not raw or not raw.strip():
            return spec
        mods = MOD_NONE
        vk = 0
        for part in raw.split("+"):
            token = part.strip().upper()
            if not token:
                continue
            if token in ("CTRL", "CONTROL", "COMMANDORCONTROL"):
                mods |= MOD_CTRL
            elif token in ("ALT", "MENU", "OPTION"):
                mods |= MOD_ALT
            elif token == "SHIFT":
                mods |= MOD_SHIFT
            elif token in ("WIN", "SUPER", "META", "CMD", "COMMAND"):
                mods |= MOD_WIN
            else:
                parsed = cls._parse_key(token)
                if parsed == 0:
                    return spec
                vk = parsed

        if vk == 0:
            if mods != MOD_NONE:
                spec.modifiers = mods
                spec.is_modifier_only = True
                spec.is_valid = True
            return spec

        spec.modifiers = mods
        spec.trigger_vk = vk
        spec.is_modifier_only = False
        spec.is_valid = True
        return spec

    @staticmethod
    def _parse_key(upper: str) -> int:
        if len(upper) == 1:
            ch = upper[0]
            if "0" <= ch <= "9" or "A" <= ch <= "Z":
                return ord(ch)
            return SINGLE_CHAR_VK.get(ch, 0)
        if len(upper) >= 2 and upper[0] == "F" and upper[1:].isdigit():
            n = int(upper[1:])
            if 1 <= n <= 24:
                return 0x70 + (n - 1)
        if len(upper) == 7 and upper.startswith("NUMPAD") and "0" <= upper[6] <= "9":
            return 0x60 + (ord(upper[6]) - ord("0"))
        if len(upper) == 4 and upper.startswith("NUM") and "0" <= upper[3] <= "9":
            return 0x60 + (ord(upper[3]) - ord("0"))
        return KEY_TOKEN_MAP.get(upper, 0)


class KeyboardHook:
    MAX_CHORD_MS = 900.0
    SYNTHETIC_RELEASE_TTL_MS = 15000

    def __init__(self, proto: Protocol) -> None:
        self._proto = proto
        self._hook_handle = None
        self._proc = LOWLEVELKEYBOARDPROC(self._hook_callback)
        self._emit_queue: queue.Queue[str | None] = queue.Queue()
        self._emit_thread = threading.Thread(target=self._emit_loop, name="HotkeyEmitter", daemon=True)
        self._emit_thread.start()

        self._l_ctrl = False
        self._r_ctrl = False
        self._l_alt = False
        self._r_alt = False
        self._l_shift = False
        self._r_shift = False
        self._l_win = False
        self._r_win = False

        self._key_down = [False] * 256
        self._suppressed = [False] * 256

        self._chord_active = False
        self._chord_polluted = False
        self._chord_start_ms = 0.0
        self._alt_combo_fired = False
        self._alt_menu_mask_count = 0
        self._suppress_injected_until = 0.0

        # Modifiers synthetically released by _perform_auto_paste (vk -> expiry_ms)
        # so _reconcile_stale_modifiers preserves physically held chords across repeated pastes.
        self._synth_lock = threading.Lock()
        self._synthetically_released: dict[int, float] = {}

        self._cfg = None
        self.update_config(
            "Ctrl+Alt",
            "Ctrl+Alt+1",
            "Ctrl+Alt+2",
            "Ctrl+Alt+3",
            False,
            "Alt+1",
            "Alt+2",
            "Alt+3",
            "Ctrl+Alt+4",
            "Ctrl+Alt+Left",
            "Ctrl+Alt+Up",
            "Ctrl+Alt+Right",
        )

    @property
    def is_active(self) -> bool:
        return bool(self._hook_handle)

    def start(self) -> bool:
        if self._hook_handle:
            return True
        hmod = kernel32.GetModuleHandleW(None)
        handle = user32.SetWindowsHookExW(WH_KEYBOARD_LL, self._proc, hmod, 0)
        if not handle:
            err = ctypes.get_last_error()
            Protocol.log_stderr(f"SetWindowsHookExW failed with Win32 error {err}")
            return False
        self._hook_handle = handle
        return True

    def suppress_injected_for_ms(self, ms: int) -> None:
        self._suppress_injected_until = time.monotonic() * 1000.0 + ms

    def mark_synthetically_released(
        self,
        vks: Iterable[int],
        ttl_ms: int = SYNTHETIC_RELEASE_TTL_MS,
    ) -> None:
        if vks is None:
            return
        vk_list = [int(vk) for vk in vks]
        if not vk_list:
            return
        now = time.monotonic() * 1000.0
        expiry = now + max(0, int(ttl_ms))
        with self._synth_lock:
            expired = [k for k, exp in self._synthetically_released.items() if now >= exp]
            for k in expired:
                del self._synthetically_released[k]
            for vk in vk_list:
                self._synthetically_released[vk] = expiry

    def _clear_synthetically_released(self, vk: int) -> None:
        with self._synth_lock:
            if self._synthetically_released:
                self._synthetically_released.pop(vk, None)

    def _refresh_synthetically_released(self, ttl_ms: int = SYNTHETIC_RELEASE_TTL_MS) -> None:
        with self._synth_lock:
            if not self._synthetically_released:
                return
            now = time.monotonic() * 1000.0
            expired = [k for k, exp in self._synthetically_released.items() if now >= exp]
            for k in expired:
                del self._synthetically_released[k]
            if not self._synthetically_released:
                return
            new_expiry = now + max(0, int(ttl_ms))
            for k in self._synthetically_released:
                self._synthetically_released[k] = new_expiry

    def _get_active_synthetically_released(self, now: float) -> set[int]:
        with self._synth_lock:
            if not self._synthetically_released:
                return set()
            active: set[int] = set()
            expired: list[int] = []
            for k, exp in self._synthetically_released.items():
                if now < exp:
                    active.add(k)
                else:
                    expired.append(k)
            for k in expired:
                del self._synthetically_released[k]
            return active

    def update_config(
        self,
        toggle_chord: str | None = None,
        mode1: str | None = None,
        mode2: str | None = None,
        mode3: str | None = None,
        paused: bool = False,
        paste1: str | None = None,
        paste2: str | None = None,
        paste3: str | None = None,
        mode4: str | None = None,
        position_left: str | None = None,
        position_top: str | None = None,
        position_right: str | None = None,
    ) -> dict:
        cur = self._cfg
        eff_toggle = toggle_chord if toggle_chord is not None else (cur["toggle"].raw if cur else "Ctrl+Alt")
        eff_m1 = mode1 if mode1 is not None else (cur["mode1"].raw if cur else "Ctrl+Alt+1")
        eff_m2 = mode2 if mode2 is not None else (cur["mode2"].raw if cur else "Ctrl+Alt+2")
        eff_m3 = mode3 if mode3 is not None else (cur["mode3"].raw if cur else "Ctrl+Alt+3")
        eff_m4 = mode4 if mode4 is not None else (cur["mode4"].raw if cur else "Ctrl+Alt+4")
        eff_p1 = paste1 if paste1 is not None else (cur["paste1"].raw if cur else "Alt+1")
        eff_p2 = paste2 if paste2 is not None else (cur["paste2"].raw if cur else "Alt+2")
        eff_p3 = paste3 if paste3 is not None else (cur["paste3"].raw if cur else "Alt+3")
        eff_pos_left = (
            position_left
            if position_left is not None
            else (cur["positionLeft"].raw if cur else "Ctrl+Alt+Left")
        )
        eff_pos_top = (
            position_top
            if position_top is not None
            else (cur["positionTop"].raw if cur else "Ctrl+Alt+Up")
        )
        eff_pos_right = (
            position_right
            if position_right is not None
            else (cur["positionRight"].raw if cur else "Ctrl+Alt+Right")
        )

        nxt = {
            "toggle": HotkeySpec.parse(eff_toggle),
            "mode1": HotkeySpec.parse(eff_m1),
            "mode2": HotkeySpec.parse(eff_m2),
            "mode3": HotkeySpec.parse(eff_m3),
            "mode4": HotkeySpec.parse(eff_m4),
            "paste1": HotkeySpec.parse(eff_p1),
            "paste2": HotkeySpec.parse(eff_p2),
            "paste3": HotkeySpec.parse(eff_p3),
            "positionLeft": HotkeySpec.parse(eff_pos_left),
            "positionTop": HotkeySpec.parse(eff_pos_top),
            "positionRight": HotkeySpec.parse(eff_pos_right),
            "paused": bool(paused),
        }
        self._cfg = nxt
        return {
            "toggleChord": nxt["toggle"].raw if nxt["toggle"].is_valid else "",
            "mode1": nxt["mode1"].raw if nxt["mode1"].is_valid else "",
            "mode2": nxt["mode2"].raw if nxt["mode2"].is_valid else "",
            "mode3": nxt["mode3"].raw if nxt["mode3"].is_valid else "",
            "mode4": nxt["mode4"].raw if nxt["mode4"].is_valid else "",
            "paste1": nxt["paste1"].raw if nxt["paste1"].is_valid else "",
            "paste2": nxt["paste2"].raw if nxt["paste2"].is_valid else "",
            "paste3": nxt["paste3"].raw if nxt["paste3"].is_valid else "",
            "positionLeft": nxt["positionLeft"].raw if nxt["positionLeft"].is_valid else "",
            "positionTop": nxt["positionTop"].raw if nxt["positionTop"].is_valid else "",
            "positionRight": nxt["positionRight"].raw if nxt["positionRight"].is_valid else "",
            "paused": nxt["paused"],
        }

    def _emit_loop(self) -> None:
        while True:
            action = self._emit_queue.get()
            if action is None:
                return
            self._proto.write_event("hotkey", {"action": action})

    def _hook_callback(self, n_code: int, w_param: int, l_param: int) -> int:
        if n_code >= 0:
            try:
                is_down = w_param in (WM_KEYDOWN, WM_SYSKEYDOWN)
                is_up = w_param in (WM_KEYUP, WM_SYSKEYUP)
                if is_down or is_up:
                    info = ctypes.cast(l_param, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
                    vk = int(info.vkCode & 0xFF)
                    is_injected = (info.flags & LLKHF_INJECTED) != 0

                    # Ignore ONLY Nook's own tagged SendInput keystrokes (never external
                    # RDP/Touch/AHK/StreamDeck/SendInput events whose key-ups must clear state)
                    if is_injected and int(info.dwExtraInfo) == NOOK_INJECTED_EXTRA_INFO:
                        return user32.CallNextHookEx(self._hook_handle, n_code, w_param, l_param)

                    # Ignore AltGr synthetic LCtrl (scanCode 0x21D)
                    if vk == VK_LCONTROL and info.scanCode == 0x21D:
                        return user32.CallNextHookEx(self._hook_handle, n_code, w_param, l_param)

                    if self._process_key(vk, is_down, is_up):
                        return 1
            except Exception as ex:
                Protocol.log_stderr(f"KeyboardHook callback error: {ex}")
        return user32.CallNextHookEx(self._hook_handle, n_code, w_param, l_param)

    def _process_key(self, vk: int, is_down: bool, is_up: bool) -> bool:
        cfg = self._cfg
        self._reconcile_stale_modifiers(vk)
        is_mod = self._update_modifier(vk, is_down)

        if not cfg or cfg["paused"]:
            if is_up:
                self._key_down[vk] = False
                self._suppressed[vk] = False
            elif is_down:
                self._key_down[vk] = True
            self._chord_active = False
            self._chord_polluted = False
            self._alt_combo_fired = False
            return False

        cur_mods = self._current_mods()
        toggle_spec: HotkeySpec = cfg["toggle"]

        if is_down:
            was_down = self._key_down[vk]
            self._key_down[vk] = True

            if not is_mod:
                if was_down and self._suppressed[vk]:
                    self._chord_polluted = True
                    self._chord_active = False
                    return True

                matched = None
                if not was_down:
                    matched = self._match_combo(cfg, cur_mods, vk)
                if matched:
                    self._refresh_synthetically_released()
                    self._chord_polluted = True
                    self._chord_active = False
                    if (cur_mods & MOD_ALT) != 0:
                        self._alt_combo_fired = True
                        if self._is_alt_async_down():
                            self._send_alt_menu_mask()
                    self._suppressed[vk] = True
                    self._emit_queue.put(matched)
                    return True

                if toggle_spec.is_valid and toggle_spec.is_modifier_only:
                    if (cur_mods & toggle_spec.modifiers) != 0 or self._chord_active:
                        self._chord_polluted = True
                        self._chord_active = False
            else:
                if toggle_spec.is_valid and toggle_spec.is_modifier_only:
                    req = toggle_spec.modifiers
                    if (cur_mods & ~req) != 0:
                        self._chord_polluted = True
                        self._chord_active = False
                    elif not self._chord_polluted and cur_mods == req and not self._chord_active:
                        self._chord_active = True
                        self._chord_start_ms = time.monotonic() * 1000.0

        elif is_up:
            self._key_down[vk] = False
            was_suppressed = self._suppressed[vk]
            self._suppressed[vk] = False
            if vk in (VK_LMENU, VK_RMENU) and self._alt_combo_fired:
                if self._is_alt_async_down():
                    self._send_alt_menu_mask()
                if not self._l_alt and not self._r_alt:
                    self._alt_combo_fired = False
            if toggle_spec.is_valid and toggle_spec.is_modifier_only:
                req = toggle_spec.modifiers
                if (cur_mods & req) == 0:
                    if self._chord_active and not self._chord_polluted:
                        elapsed = (time.monotonic() * 1000.0) - self._chord_start_ms
                        if 0.0 <= elapsed <= self.MAX_CHORD_MS:
                            self._emit_queue.put("toggle-notch")
                    self._chord_active = False
                    self._chord_polluted = False
            if was_suppressed:
                return True

        return False

    @staticmethod
    def _matches_spec(spec: HotkeySpec, cur_mods: int, vk: int) -> bool:
        return spec.is_valid and (not spec.is_modifier_only) and spec.trigger_vk == vk and spec.modifiers == cur_mods

    def _match_combo(self, cfg: dict, cur_mods: int, vk: int) -> str | None:
        if self._matches_spec(cfg["mode1"], cur_mods, vk):
            return "mode-1"
        if self._matches_spec(cfg["mode2"], cur_mods, vk):
            return "mode-2"
        if self._matches_spec(cfg["mode3"], cur_mods, vk):
            return "mode-3"
        if self._matches_spec(cfg["mode4"], cur_mods, vk):
            return "mode-4"
        if self._matches_spec(cfg["paste1"], cur_mods, vk):
            return "paste-1"
        if self._matches_spec(cfg["paste2"], cur_mods, vk):
            return "paste-2"
        if self._matches_spec(cfg["paste3"], cur_mods, vk):
            return "paste-3"
        if self._matches_spec(cfg["positionLeft"], cur_mods, vk):
            return "position-left"
        if self._matches_spec(cfg["positionTop"], cur_mods, vk):
            return "position-top"
        if self._matches_spec(cfg["positionRight"], cur_mods, vk):
            return "position-right"
        if self._matches_spec(cfg["toggle"], cur_mods, vk):
            return "toggle-notch"
        return None

    def _update_modifier(self, vk: int, is_down: bool) -> bool:
        if vk == VK_LCONTROL:
            self._l_ctrl = is_down
        elif vk == VK_RCONTROL:
            self._r_ctrl = is_down
        elif vk == VK_LMENU:
            self._l_alt = is_down
        elif vk == VK_RMENU:
            self._r_alt = is_down
        elif vk == VK_LSHIFT:
            self._l_shift = is_down
        elif vk == VK_RSHIFT:
            self._r_shift = is_down
        elif vk == VK_LWIN:
            self._l_win = is_down
        elif vk == VK_RWIN:
            self._r_win = is_down
        else:
            return False
        self._clear_synthetically_released(vk)
        return True

    def _reconcile_stale_modifiers(self, current_vk: int) -> None:
        synth_active = self._get_active_synthetically_released(time.monotonic() * 1000.0)

        def is_stale(k: int) -> bool:
            if (user32.GetAsyncKeyState(k) & 0x8000) != 0:
                return False
            if k in synth_active:
                return False
            return True

        if self._l_ctrl and current_vk != VK_LCONTROL and is_stale(VK_LCONTROL):
            self._l_ctrl = False
        if self._r_ctrl and current_vk != VK_RCONTROL and is_stale(VK_RCONTROL):
            self._r_ctrl = False
        if self._l_alt and current_vk != VK_LMENU and is_stale(VK_LMENU):
            self._l_alt = False
        if self._r_alt and current_vk != VK_RMENU and is_stale(VK_RMENU):
            self._r_alt = False
        if self._l_shift and current_vk != VK_LSHIFT and is_stale(VK_LSHIFT):
            self._l_shift = False
        if self._r_shift and current_vk != VK_RSHIFT and is_stale(VK_RSHIFT):
            self._r_shift = False
        if self._l_win and current_vk != VK_LWIN and is_stale(VK_LWIN):
            self._l_win = False
        if self._r_win and current_vk != VK_RWIN and is_stale(VK_RWIN):
            self._r_win = False

    def _current_mods(self) -> int:
        m = MOD_NONE
        if self._l_ctrl or self._r_ctrl:
            m |= MOD_CTRL
        if self._l_alt or self._r_alt:
            m |= MOD_ALT
        if self._l_shift or self._r_shift:
            m |= MOD_SHIFT
        if self._l_win or self._r_win:
            m |= MOD_WIN
        return m

    @staticmethod
    def _is_alt_async_down() -> bool:
        return (
            (user32.GetAsyncKeyState(VK_LMENU) & 0x8000) != 0
            or (user32.GetAsyncKeyState(VK_RMENU) & 0x8000) != 0
        )

    def _send_alt_menu_mask(self) -> None:
        self._alt_menu_mask_count += 1
        if not self._hook_handle:
            return
        inputs = (INPUT * 2)(
            _make_key_input(VK_MENU_MASK, False),
            _make_key_input(VK_MENU_MASK, True),
        )
        user32.SendInput(2, inputs, ctypes.sizeof(INPUT))

    def dispose(self) -> None:
        if self._hook_handle:
            user32.UnhookWindowsHookEx(self._hook_handle)
            self._hook_handle = None
        self._emit_queue.put(None)


# ---------------------------------------------------------------------------
# Passive Low-Level Pointer Observer (WH_MOUSE_LL — never blocks input)
# ---------------------------------------------------------------------------


class OutsidePointerWatcher:
    def __init__(self, proto: Protocol) -> None:
        self._proto = proto
        self._hook_handle = None
        # LOWLEVELKEYBOARDPROC shares the exact HOOKPROC signature (int, WPARAM, LPARAM) -> LRESULT
        self._proc = LOWLEVELKEYBOARDPROC(self._hook_callback)
        self._emit_queue: queue.Queue[dict | None] = queue.Queue()
        self._emit_thread = threading.Thread(target=self._emit_loop, name="OutsidePointerEmitter", daemon=True)
        self._emit_thread.start()

        # Immutable snapshot swapped atomically for lock-free hook callback reads:
        # (active, left, top, right, bottom, scale)
        self._state: tuple[bool, int, int, int, int, float] = (False, 0, 0, 0, 0, 1.0)
        self._auto_from_overlay = False
        self._auto_padding_dip = 0.0
        self._auto_hwnd = 0

    @property
    def is_active(self) -> bool:
        return bool(self._state[0])

    @property
    def is_hook_installed(self) -> bool:
        return bool(self._hook_handle)

    def _emit_loop(self) -> None:
        while True:
            payload = self._emit_queue.get()
            if payload is None:
                return
            self._proto.write_event("outside-pointer-down", payload)

    def configure_on_main(
        self,
        active: bool,
        left: int = 0,
        top: int = 0,
        right: int = 0,
        bottom: int = 0,
        scale: float = 1.0,
        auto_from_overlay: bool = False,
        auto_padding_dip: float = 0.0,
        auto_hwnd: int = 0,
    ) -> dict:
        if not active:
            self._state = (False, 0, 0, 0, 0, 1.0)
            self._auto_from_overlay = False
            if self._hook_handle:
                user32.UnhookWindowsHookEx(self._hook_handle)
                self._hook_handle = None
            return {
                "active": False,
                "hookActive": False,
                "physRect": None,
            }

        eff_scale = scale if scale > 0 else 1.0
        self._auto_from_overlay = auto_from_overlay
        self._auto_padding_dip = auto_padding_dip
        self._auto_hwnd = auto_hwnd
        self._state = (True, int(left), int(top), int(right), int(bottom), float(eff_scale))

        if not self._hook_handle:
            hmod = kernel32.GetModuleHandleW(None)
            handle = user32.SetWindowsHookExW(WH_MOUSE_LL, self._proc, hmod, 0)
            if not handle:
                err = ctypes.get_last_error()
                Protocol.log_stderr(f"SetWindowsHookExW(WH_MOUSE_LL) failed with Win32 error {err}")
            else:
                self._hook_handle = handle

        return {
            "active": True,
            "hookActive": bool(self._hook_handle),
            "physRect": {
                "x": int(left),
                "y": int(top),
                "width": max(0, int(right) - int(left)),
                "height": max(0, int(bottom) - int(top)),
            },
        }

    def update_bounds_only(self, left: int, top: int, right: int, bottom: int, scale: float) -> None:
        if not self._state[0]:
            return
        eff_scale = scale if scale > 0 else 1.0
        self._state = (True, int(left), int(top), int(right), int(bottom), float(eff_scale))

    def should_auto_refresh(self, hwnd: int) -> tuple[bool, float]:
        if self._state[0] and self._auto_from_overlay and (self._auto_hwnd == 0 or self._auto_hwnd == hwnd):
            return True, self._auto_padding_dip
        return False, 0.0

    def _hook_callback(self, n_code: int, w_param: int, l_param: int) -> int:
        if n_code >= 0 and (w_param == WM_LBUTTONDOWN or w_param == WM_RBUTTONDOWN):
            try:
                active, left, top, right, bottom, scale = self._state
                if active:
                    info = ctypes.cast(l_param, ctypes.POINTER(MSLLHOOKSTRUCT)).contents
                    px = int(info.pt.x)
                    py = int(info.pt.y)
                    inside = (left <= px < right) and (top <= py < bottom)
                    if not inside:
                        extra = int(info.dwExtraInfo) & 0xFFFFFFFF
                        is_touch = (extra & MI_WP_SIGNATURE_MASK) == MI_WP_SIGNATURE
                        inv = 1.0 / scale if scale > 0 else 1.0
                        self._emit_queue.put_nowait(
                            {
                                "x": int(round(px * inv)),
                                "y": int(round(py * inv)),
                                "physX": px,
                                "physY": py,
                                "button": "right" if w_param == WM_RBUTTONDOWN else "left",
                                "isTouch": is_touch,
                            }
                        )
            except Exception as ex:
                Protocol.log_stderr(f"OutsidePointerWatcher callback error: {ex}")
        # Passive observer: NEVER block mouse or touch input!
        return user32.CallNextHookEx(self._hook_handle, n_code, w_param, l_param)

    def dispose(self) -> None:
        self._state = (False, 0, 0, 0, 0, 1.0)
        if self._hook_handle:
            user32.UnhookWindowsHookEx(self._hook_handle)
            self._hook_handle = None
        self._emit_queue.put(None)


# ---------------------------------------------------------------------------
# Window Manager
# ---------------------------------------------------------------------------

SHELL_CLASSES = {
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "NotifyIconOverflowWindow",
    "Progman",
    "WorkerW",
    "Windows.UI.Core.CoreWindow",
    "ForegroundStaging",
    "MultitaskingViewFrame",
}

IGNORED_TITLES = {
    "Program Manager",
    "Windows Input Experience",
    "Microsoft Text Input Application",
    "Nook Notch",
    "Nook Capture",
}


class WindowManager:
    def __init__(self, proto: Protocol, ignore_pid: int) -> None:
        self._proto = proto
        self._self_pid = os.getpid()
        self._ignore_pid = ignore_pid if ignore_pid > 0 else 0
        self._win_event_proc = WINEVENTPROC(self._on_foreground_event)
        self._win_event_hook = None
        self._last_external_hwnd = 0
        self._icon_lock = threading.Lock()
        self._icon_cache: dict[str, str] = {}
        self._overlay_lock = threading.Lock()
        self._overlay_hwnd = 0
        # Last applied physical region relative to overlay HWND: (rx, ry, rw, rh, rad, flat_edge)
        self._overlay_phys_region: tuple[int, int, int, int, int, str] | None = None

    @staticmethod
    def enable_per_monitor_dpi_awareness() -> None:
        try:
            if not user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):
                user32.SetProcessDPIAware()
        except Exception:
            try:
                user32.SetProcessDPIAware()
            except Exception:
                pass

    def start(self) -> None:
        fg = user32.GetForegroundWindow()
        if fg and self._is_trackable_external(fg):
            self._last_external_hwnd = int(fg)

        self._win_event_hook = user32.SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            self._win_event_proc,
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        )

    def _on_foreground_event(self, _h, _ev, hwnd, _obj, _child, _tid, _time) -> None:
        try:
            if not hwnd or not self._is_trackable_external(hwnd):
                return
            self._last_external_hwnd = int(hwnd)
            pid = self._get_window_pid(hwnd)
            exe_path = self._get_process_exe_path(pid)
            proc_name = self._get_process_name(exe_path)
            title = self._get_window_title(hwnd)
            self._proto.write_event(
                "foreground-changed",
                {
                    "hwnd": str(int(hwnd)),
                    "title": title,
                    "processName": proc_name,
                    "exePath": exe_path,
                },
            )
        except Exception as ex:
            Protocol.log_stderr(f"on_foreground_event error: {ex}")

    def _is_trackable_external(self, hwnd: int) -> bool:
        if not hwnd or not user32.IsWindow(hwnd) or not user32.IsWindowVisible(hwnd):
            return False
        pid = self._get_window_pid(hwnd)
        if pid == 0 or pid == self._self_pid or (self._ignore_pid > 0 and pid == self._ignore_pid):
            return False
        ex_style = int(_get_window_long_ptr(hwnd, GWL_EXSTYLE))
        if (ex_style & WS_EX_NOACTIVATE) != 0:
            return False
        if (ex_style & WS_EX_TOOLWINDOW) != 0 and (ex_style & WS_EX_APPWINDOW) == 0:
            return False
        cls = self._get_class_name(hwnd)
        if cls in SHELL_CLASSES:
            return False
        title = self._get_window_title(hwnd)
        if not title or title in IGNORED_TITLES:
            return False
        return True

    def list_open_windows(self) -> list[dict]:
        results: list[dict] = []

        def callback(hwnd, _lparam):
            if len(results) >= 16:
                return False
            try:
                if not user32.IsWindowVisible(hwnd):
                    return True
                cloaked = ctypes.c_int(0)
                if dwmapi.DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, ctypes.byref(cloaked), 4) == 0 and cloaked.value != 0:
                    return True
                ex_style = int(_get_window_long_ptr(hwnd, GWL_EXSTYLE))
                if (ex_style & WS_EX_NOACTIVATE) != 0:
                    return True
                if (ex_style & WS_EX_TOOLWINDOW) != 0 and (ex_style & WS_EX_APPWINDOW) == 0:
                    return True
                if user32.GetWindow(hwnd, GW_OWNER) and (ex_style & WS_EX_APPWINDOW) == 0:
                    return True
                title = self._get_window_title(hwnd)
                if not title or title in IGNORED_TITLES:
                    return True
                pid = self._get_window_pid(hwnd)
                if pid == 0 or pid == self._self_pid or (self._ignore_pid > 0 and pid == self._ignore_pid):
                    return True
                cls = self._get_class_name(hwnd)
                if cls in ("Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"):
                    return True

                eff_pid = self._resolve_effective_pid(hwnd, pid)
                if eff_pid == self._self_pid or (self._ignore_pid > 0 and eff_pid == self._ignore_pid):
                    return True

                exe_path = self._get_process_exe_path(eff_pid)
                proc_name = self._get_process_name(exe_path)
                icon_url = self._get_window_icon_data_url(hwnd, exe_path)
                item = {
                    "hwnd": str(int(hwnd)),
                    "title": title,
                    "processName": proc_name,
                    "exePath": exe_path,
                }
                if icon_url:
                    item["iconDataUrl"] = icon_url
                results.append(item)
            except Exception:
                pass
            return True

        cb = ENUMWINDOWSPROC(callback)
        user32.EnumWindows(cb, 0)
        return results

    def _resolve_effective_pid(self, hwnd: int, pid: int) -> int:
        exe = self._get_process_exe_path(pid)
        if exe and os.path.basename(exe).lower() == "applicationframehost.exe":
            child_pid = [pid]

            def child_cb(child, _lp):
                cpid = self._get_window_pid(child)
                if cpid != 0 and cpid != pid:
                    child_pid[0] = cpid
                    return False
                return True

            user32.EnumChildWindows(hwnd, ENUMWINDOWSPROC(child_cb), 0)
            return child_pid[0]
        return pid

    def focus_window(self, hwnd_str: str) -> bool:
        if not hwnd_str:
            return False
        try:
            raw = int(str(hwnd_str).strip())
        except ValueError:
            return False
        if raw == 0:
            return False
        return self.focus_window_handle(raw)

    def has_valid_external_foreground_window(self) -> bool:
        fg = user32.GetForegroundWindow()
        if not fg or not user32.IsWindow(fg) or not user32.IsWindowVisible(fg) or user32.IsIconic(fg):
            return False

        pid = self._get_window_pid(fg)
        if pid == 0 or pid == self._self_pid or (self._ignore_pid > 0 and pid == self._ignore_pid):
            return False

        eff_pid = self._resolve_effective_pid(fg, pid)
        if eff_pid == self._self_pid or (self._ignore_pid > 0 and eff_pid == self._ignore_pid):
            return False

        ex_style = int(_get_window_long_ptr(fg, GWL_EXSTYLE))
        if (ex_style & WS_EX_NOACTIVATE) != 0:
            return False

        cls = self._get_class_name(fg)
        if cls in (
            "Shell_TrayWnd",
            "Shell_SecondaryTrayWnd",
            "NotifyIconOverflowWindow",
            "Progman",
            "WorkerW",
            "ForegroundStaging",
            "MultitaskingViewFrame",
        ):
            return False

        title = self._get_window_title(fg)
        if title and title in IGNORED_TITLES:
            return False

        return True

    def restore_last_foreground_window(self) -> bool:
        target = self._last_external_hwnd
        if not target or not user32.IsWindow(target):
            return False
        return self.focus_window_handle(target)

    def focus_window_handle(self, hwnd: int) -> bool:
        if not hwnd or not user32.IsWindow(hwnd):
            return False
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)

        cur_tid = kernel32.GetCurrentThreadId()
        fg = user32.GetForegroundWindow()
        dummy = wintypes.DWORD(0)
        fg_tid = user32.GetWindowThreadProcessId(fg, ctypes.byref(dummy)) if fg else 0
        target_tid = user32.GetWindowThreadProcessId(hwnd, ctypes.byref(dummy))

        attached_fg = False
        attached_target = False
        try:
            user32.AllowSetForegroundWindow(ASFW_ANY)
            if fg_tid and fg_tid != cur_tid:
                attached_fg = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
            if target_tid and target_tid != cur_tid and target_tid != fg_tid:
                attached_target = bool(user32.AttachThreadInput(cur_tid, target_tid, True))
            user32.BringWindowToTop(hwnd)
            ok = bool(user32.SetForegroundWindow(hwnd))
            if not ok:
                user32.ShowWindow(hwnd, SW_SHOW)
                ok = bool(user32.SetForegroundWindow(hwnd))
            return ok or int(user32.GetForegroundWindow() or 0) == int(hwnd)
        finally:
            if attached_target:
                user32.AttachThreadInput(cur_tid, target_tid, False)
            if attached_fg:
                user32.AttachThreadInput(cur_tid, fg_tid, False)

    @staticmethod
    def lock_screen() -> bool:
        return bool(user32.LockWorkStation())

    @staticmethod
    def sample_pixel(x: int, y: int) -> dict:
        r = g = b = 0
        sampled = False
        hdc = user32.GetDC(None)
        if hdc:
            try:
                pixel = int(gdi32.GetPixel(hdc, x, y))
                if pixel != CLR_INVALID:
                    r = pixel & 0xFF
                    g = (pixel >> 8) & 0xFF
                    b = (pixel >> 16) & 0xFF
                    sampled = True
            finally:
                user32.ReleaseDC(None, hdc)

        if not sampled:
            screen_dc = user32.GetDC(None)
            mem_dc = gdi32.CreateCompatibleDC(screen_dc)
            bmi = BITMAPINFO()
            bmi.bmiHeader.biSize = ctypes.sizeof(BITMAPINFOHEADER)
            bmi.bmiHeader.biWidth = 1
            bmi.bmiHeader.biHeight = -1
            bmi.bmiHeader.biPlanes = 1
            bmi.bmiHeader.biBitCount = 32
            bmi.bmiHeader.biCompression = BI_RGB
            bits_ptr = ctypes.c_void_p()
            hbm = gdi32.CreateDIBSection(mem_dc, ctypes.byref(bmi), DIB_RGB_COLORS, ctypes.byref(bits_ptr), None, 0)
            if hbm and bits_ptr.value:
                old = gdi32.SelectObject(mem_dc, hbm)
                gdi32.BitBlt(mem_dc, 0, 0, 1, 1, screen_dc, x, y, SRCCOPY)
                px = ctypes.string_at(bits_ptr.value, 4)
                b, g, r = px[0], px[1], px[2]
                gdi32.SelectObject(mem_dc, old)
                gdi32.DeleteObject(hbm)
            if mem_dc:
                gdi32.DeleteDC(mem_dc)
            if screen_dc:
                user32.ReleaseDC(None, screen_dc)

        return {
            "hex": f"#{r:02X}{g:02X}{b:02X}",
            "r": r,
            "g": g,
            "b": b,
            "x": x,
            "y": y,
        }

    @staticmethod
    def launch_app(target: str, arguments: str = "") -> None:
        if not target or not target.strip():
            raise ValueError("target is required")
        t = target.strip()
        if arguments and arguments.strip():
            res = shell32.ShellExecuteW(None, "open", t, arguments, None, 1)
            if not res or int(res) <= 32:
                raise OSError(f"ShellExecuteW failed with code {res}")
        else:
            os.startfile(t)

    def _get_window_icon_data_url(self, hwnd: int, exe_path: str) -> str | None:
        key = exe_path.lower() if exe_path else f"hwnd:{int(hwnd)}"
        with self._icon_lock:
            cached = self._icon_cache.get(key)
            if cached is not None:
                return cached

        data_url = None
        hicon = self._query_window_hicon(hwnd)
        if hicon:
            data_url = render_hicon_to_png_data_url(hicon)

        if not data_url and exe_path and os.path.isfile(exe_path):
            large = HICON(0)
            small = HICON(0)
            extracted = shell32.ExtractIconExW(exe_path, 0, ctypes.byref(large), ctypes.byref(small), 1)
            try:
                if extracted > 0:
                    chosen = large.value or small.value
                    if chosen:
                        data_url = render_hicon_to_png_data_url(chosen)
            finally:
                if large.value:
                    user32.DestroyIcon(large)
                if small.value:
                    user32.DestroyIcon(small)

        if data_url:
            with self._icon_lock:
                if len(self._icon_cache) > 256:
                    self._icon_cache.clear()
                self._icon_cache[key] = data_url
        return data_url

    @staticmethod
    def _query_window_hicon(hwnd: int) -> int:
        res = ULONG_PTR(0)
        for icon_type in (ICON_BIG, ICON_SMALL2, ICON_SMALL):
            if user32.SendMessageTimeoutW(hwnd, WM_GETICON, icon_type, 0, SMTO_ABORTIFHUNG, 100, ctypes.byref(res)):
                if res.value:
                    return int(res.value)
        for idx in (GCLP_HICON, GCLP_HICONSM):
            val = int(_get_class_long_ptr(hwnd, idx))
            if val:
                return val
        return 0

    @staticmethod
    def _get_window_pid(hwnd: int) -> int:
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        return int(pid.value)

    @staticmethod
    def _get_window_title(hwnd: int) -> str:
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return ""
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        return buf.value.strip()

    @staticmethod
    def _get_class_name(hwnd: int) -> str:
        buf = ctypes.create_unicode_buffer(256)
        n = user32.GetClassNameW(hwnd, buf, 256)
        return buf.value if n > 0 else ""

    @staticmethod
    def _get_process_exe_path(pid: int) -> str:
        if pid <= 0:
            return ""
        hproc = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not hproc:
            return ""
        try:
            size = wintypes.DWORD(1024)
            buf = ctypes.create_unicode_buffer(1024)
            if kernel32.QueryFullProcessImageNameW(hproc, 0, buf, ctypes.byref(size)):
                return buf.value
            return ""
        finally:
            kernel32.CloseHandle(hproc)

    @staticmethod
    def _get_process_name(exe_path: str) -> str:
        if not exe_path:
            return ""
        return os.path.splitext(os.path.basename(exe_path))[0]

    @staticmethod
    def parse_hwnd(hwnd_val) -> int:
        if hwnd_val is None:
            return 0
        s = str(hwnd_val).strip()
        if not s:
            return 0
        try:
            return int(s, 0)
        except ValueError:
            return 0

    @staticmethod
    def get_window_dpi(hwnd: int) -> int:
        try:
            if hwnd and hasattr(user32, "GetDpiForWindow"):
                dpi = int(user32.GetDpiForWindow(hwnd))
                if dpi > 0:
                    return dpi
        except Exception:
            pass
        try:
            if hasattr(user32, "GetDpiForSystem"):
                dpi = int(user32.GetDpiForSystem())
                if dpi > 0:
                    return dpi
        except Exception:
            pass
        return 96

    @staticmethod
    def _normalize_flat_edge(raw: str | None) -> str | None:
        if raw is None:
            return None
        s = str(raw).strip().lower()
        if s in ("top", "left", "right", "none"):
            return s
        return None

    @classmethod
    def _resolve_flat_edge(cls, region: dict | None, outer_msg: dict | None, ry: int) -> str:
        raw_flat_edge = None
        if region is not None and Protocol.has_key(region, "flatEdge"):
            raw_flat_edge = Protocol.get_str(region, "flatEdge", None)
        elif outer_msg is not None and Protocol.has_key(outer_msg, "flatEdge"):
            raw_flat_edge = Protocol.get_str(outer_msg, "flatEdge", None)

        normalized = cls._normalize_flat_edge(raw_flat_edge)
        if normalized is not None:
            return normalized

        default_top_flat = ry == 0
        if region is not None and Protocol.has_key(region, "topFlat"):
            top_flat = Protocol.get_bool(region, "topFlat", default_top_flat)
        elif outer_msg is not None and Protocol.has_key(outer_msg, "topFlat"):
            top_flat = Protocol.get_bool(outer_msg, "topFlat", default_top_flat)
        else:
            top_flat = default_top_flat
        return "top" if top_flat else "none"

    @classmethod
    def _build_region(cls, rx: int, ry: int, rw: int, rh: int, rad: int, flat_edge: str):
        if rw <= 0 or rh <= 0:
            return None
        left = rx
        top = ry
        right = rx + rw
        bottom = ry + rh

        if rad <= 0:
            return gdi32.CreateRectRgn(left, top, right, bottom)

        rgn = gdi32.CreateRoundRectRgn(left, top, right + 1, bottom + 1, rad * 2, rad * 2)
        if not rgn:
            return None

        edge = cls._normalize_flat_edge(flat_edge) or "none"
        strip = None
        if edge == "top":
            strip = gdi32.CreateRectRgn(left, top, right, min(bottom, top + rad))
        elif edge == "left":
            strip = gdi32.CreateRectRgn(left, top, min(right, left + rad), bottom)
        elif edge == "right":
            strip = gdi32.CreateRectRgn(max(left, right - rad), top, right, bottom)

        if strip:
            gdi32.CombineRgn(rgn, rgn, strip, RGN_OR)
            gdi32.DeleteObject(strip)

        return rgn

    def _apply_region_dict(
        self,
        hwnd: int,
        region: dict,
        scale: float,
        outer_msg: dict | None = None,
    ) -> tuple[int, int, int, int, int, str]:
        coord_space = (Protocol.get_str(region, "coordinateSpace", "dip") or "dip").strip().lower()
        r_scale = 1.0 if coord_space == "physical" else scale
        rx = int(round(Protocol.get_float(region, "x", 0.0) * r_scale))
        ry = int(round(Protocol.get_float(region, "y", 0.0) * r_scale))
        rw = max(1, int(round(Protocol.get_float(region, "width", 0.0) * r_scale)))
        rh = max(1, int(round(Protocol.get_float(region, "height", 0.0) * r_scale)))
        rad = max(0, int(round(Protocol.get_float(region, "radius", 0.0) * r_scale)))
        flat_edge = self._resolve_flat_edge(region, outer_msg, ry)

        rgn = self._build_region(rx, ry, rw, rh, rad, flat_edge)
        if not rgn:
            raise RuntimeError("Failed to create Win32 HRGN for overlay region")
        res = user32.SetWindowRgn(hwnd, rgn, True)
        if res == 0:
            gdi32.DeleteObject(rgn)
            raise RuntimeError(f"SetWindowRgn failed with Win32 error {ctypes.get_last_error()}")
        return (rx, ry, rw, rh, rad, flat_edge)

    def _refresh_watcher_if_auto(self, hwnd: int, watcher: OutsidePointerWatcher | None) -> None:
        if watcher is None:
            return
        should, pad_dip = watcher.should_auto_refresh(hwnd)
        if not should:
            return
        rect_info = self.compute_watch_rect_for_overlay(hwnd, pad_dip)
        if rect_info is not None:
            left, top, right, bottom, scale = rect_info
            watcher.update_bounds_only(left, top, right, bottom, scale)

    def _ensure_render_widget_host_interactive(self, hwnd: int) -> tuple[bool, int]:
        """
        Electron/Chromium non-focusable transparent windows hide their child
        Chrome_RenderWidgetHostHWND on win.hide() and fail to restore WS_VISIBLE on
        win.showInactive(), leaving the parent Chrome_WidgetWin_1 to return
        MA_NOACTIVATEANDEAT and drop every WM_LBUTTONDOWN. Re-showing the child with
        SW_SHOWNA restores full pointer/touch click delivery without stealing focus.
        Returns (restored, rwh_hwnd).
        """
        if not hwnd or not user32.IsWindow(hwnd):
            return (False, 0)

        is_parent_visible = bool(user32.IsWindowVisible(hwnd))
        restored = False
        rwh_hwnd = 0
        if is_parent_visible and not user32.IsWindowEnabled(hwnd):
            user32.EnableWindow(hwnd, True)
            restored = True

        def child_cb(child, _lparam):
            nonlocal restored, rwh_hwnd
            try:
                if self._get_class_name(child) == "Chrome_RenderWidgetHostHWND":
                    if not rwh_hwnd:
                        rwh_hwnd = int(child)
                    if is_parent_visible:
                        if not user32.IsWindowVisible(child):
                            user32.ShowWindow(child, SW_SHOWNA)
                            restored = True
                        if not user32.IsWindowEnabled(child):
                            user32.EnableWindow(child, True)
                            restored = True
            except Exception:
                pass
            return True

        cb = ENUMWINDOWSPROC(child_cb)
        user32.EnumChildWindows(hwnd, cb, 0)
        return (restored, rwh_hwnd)

    def configure_overlay_window(self, msg: dict, watcher: OutsidePointerWatcher | None = None) -> dict:
        hwnd_raw = Protocol.get_str(msg, "hwnd", "") or ""
        hwnd = self.parse_hwnd(hwnd_raw)
        if not hwnd:
            with self._overlay_lock:
                hwnd = self._overlay_hwnd
        if not hwnd or not user32.IsWindow(hwnd):
            raise ValueError(f"Invalid overlay hwnd: {hwnd_raw!r}")

        dpi = self.get_window_dpi(hwnd)
        scale = dpi / 96.0

        # 1. Strip caption/frame/border/sysmenu/min/max and force WS_POPUP
        cur_style = int(_get_window_long_ptr(hwnd, GWL_STYLE)) & 0xFFFFFFFF
        new_style = (cur_style & (~OVERLAY_STRIP_STYLE & 0xFFFFFFFF)) | WS_POPUP
        _set_window_long_ptr(hwnd, GWL_STYLE, new_style)

        # 2. Enforce TOOLWINDOW | NOACTIVATE | TOPMOST and CLEAR WS_EX_TRANSPARENT & WS_EX_APPWINDOW
        cur_ex = int(_get_window_long_ptr(hwnd, GWL_EXSTYLE)) & 0xFFFFFFFF
        new_ex = (
            (cur_ex & (~(WS_EX_TRANSPARENT | WS_EX_APPWINDOW) & 0xFFFFFFFF))
            | WS_EX_TOOLWINDOW
            | WS_EX_NOACTIVATE
            | WS_EX_TOPMOST
        )
        _set_window_long_ptr(hwnd, GWL_EXSTYLE, new_ex)

        # 3. Clear Win32 window caption text so DWM can never paint "Nook"
        user32.SetWindowTextW(hwnd, "")

        # 4. Disable Win11 DWM rounded corner override and border stroke
        corner_pref = ctypes.c_uint(DWMWCP_DONOTROUND)
        dwmapi.DwmSetWindowAttribute(
            hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ctypes.byref(corner_pref), ctypes.sizeof(corner_pref)
        )
        border_color = ctypes.c_uint(DWMWA_COLOR_NONE)
        dwmapi.DwmSetWindowAttribute(
            hwnd, DWMWA_BORDER_COLOR, ctypes.byref(border_color), ctypes.sizeof(border_color)
        )

        # 5. Apply optional position/size + frame change + HWND_TOPMOST
        has_bounds = (
            Protocol.has_key(msg, "x")
            and Protocol.has_key(msg, "y")
            and Protocol.has_key(msg, "width")
            and Protocol.has_key(msg, "height")
        )
        flags = SWP_NOACTIVATE | SWP_FRAMECHANGED
        if has_bounds:
            coord_space = (Protocol.get_str(msg, "coordinateSpace", "dip") or "dip").strip().lower()
            b_scale = 1.0 if coord_space == "physical" else scale
            bx = int(round(Protocol.get_float(msg, "x", 0.0) * b_scale))
            by = int(round(Protocol.get_float(msg, "y", 0.0) * b_scale))
            bw = max(1, int(round(Protocol.get_float(msg, "width", 1.0) * b_scale)))
            bh = max(1, int(round(Protocol.get_float(msg, "height", 1.0) * b_scale)))
            user32.SetWindowPos(hwnd, HWND_TOPMOST, bx, by, bw, bh, flags)
        else:
            user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags | SWP_NOMOVE | SWP_NOSIZE)

        # 6. Apply or clear optional window-local HRGN
        region_applied = False
        phys_region: tuple[int, int, int, int, int, str] | None = None
        clear_region = Protocol.get_bool(msg, "clearRegion", False)
        region_explicit_null = ("region" in msg and msg["region"] is None)
        region_dict = Protocol.get_dict(msg, "region")

        if clear_region or region_explicit_null:
            user32.SetWindowRgn(hwnd, None, True)
            with self._overlay_lock:
                self._overlay_hwnd = hwnd
                self._overlay_phys_region = None
            region_applied = True
        elif region_dict is not None:
            phys_region = self._apply_region_dict(hwnd, region_dict, scale, msg)
            with self._overlay_lock:
                self._overlay_hwnd = hwnd
                self._overlay_phys_region = phys_region
            region_applied = True
        else:
            with self._overlay_lock:
                self._overlay_hwnd = hwnd

        rwh_restored, _ = self._ensure_render_widget_host_interactive(hwnd)
        self._refresh_watcher_if_auto(hwnd, watcher)

        actual_style = int(_get_window_long_ptr(hwnd, GWL_STYLE)) & 0xFFFFFFFF
        actual_ex = int(_get_window_long_ptr(hwnd, GWL_EXSTYLE)) & 0xFFFFFFFF
        result: dict = {
            "hwnd": str(int(hwnd)),
            "dpi": dpi,
            "scale": round(scale, 4),
            "style": f"0x{actual_style:08x}",
            "exStyle": f"0x{actual_ex:08x}",
            "regionApplied": region_applied,
            "rwhRestored": rwh_restored,
        }
        if phys_region is not None:
            result["physRegion"] = {
                "x": phys_region[0],
                "y": phys_region[1],
                "width": phys_region[2],
                "height": phys_region[3],
                "radius": phys_region[4],
                "flatEdge": phys_region[5],
            }
        return result

    def set_overlay_hit_rect(self, msg: dict, watcher: OutsidePointerWatcher | None = None) -> dict:
        hwnd_raw = Protocol.get_str(msg, "hwnd", "") or ""
        hwnd = self.parse_hwnd(hwnd_raw)
        if not hwnd:
            with self._overlay_lock:
                hwnd = self._overlay_hwnd
        if not hwnd or not user32.IsWindow(hwnd):
            raise ValueError(f"Invalid overlay hwnd: {hwnd_raw!r}")

        dpi = self.get_window_dpi(hwnd)
        scale = dpi / 96.0

        # Ensure WS_EX_TRANSPARENT stays cleared so touch & mouse always hit
        cur_ex = int(_get_window_long_ptr(hwnd, GWL_EXSTYLE)) & 0xFFFFFFFF
        if (cur_ex & WS_EX_TRANSPARENT) != 0:
            _set_window_long_ptr(hwnd, GWL_EXSTYLE, cur_ex & (~WS_EX_TRANSPARENT & 0xFFFFFFFF))

        clear_region = Protocol.get_bool(msg, "clearRegion", False)
        region_dict = Protocol.get_dict(msg, "region")
        phys_region: tuple[int, int, int, int, int, str] | None = None

        if clear_region or ("region" in msg and msg["region"] is None):
            user32.SetWindowRgn(hwnd, None, True)
            with self._overlay_lock:
                self._overlay_hwnd = hwnd
                self._overlay_phys_region = None
        else:
            src = region_dict if region_dict is not None else msg
            if not (Protocol.has_key(src, "width") and Protocol.has_key(src, "height")):
                raise ValueError("set-overlay-hit-rect requires width and height (or clearRegion: true)")
            phys_region = self._apply_region_dict(hwnd, src, scale, msg)
            with self._overlay_lock:
                self._overlay_hwnd = hwnd
                self._overlay_phys_region = phys_region

        # Re-assert topmost without stealing focus or triggering frame churn
        user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)

        rwh_restored, _ = self._ensure_render_widget_host_interactive(hwnd)
        self._refresh_watcher_if_auto(hwnd, watcher)

        out: dict = {
            "hwnd": str(int(hwnd)),
            "dpi": dpi,
            "scale": round(scale, 4),
            "rwhRestored": rwh_restored,
        }
        if phys_region is not None:
            out["physRegion"] = {
                "x": phys_region[0],
                "y": phys_region[1],
                "width": phys_region[2],
                "height": phys_region[3],
                "radius": phys_region[4],
                "flatEdge": phys_region[5],
            }
        else:
            out["physRegion"] = None
        return out

    def set_overlay_input_focus(self, msg: dict) -> dict:
        hwnd_raw = Protocol.get_str(msg, "hwnd", "") or ""
        hwnd = self.parse_hwnd(hwnd_raw)
        if not hwnd:
            with self._overlay_lock:
                hwnd = self._overlay_hwnd
        if not hwnd or not user32.IsWindow(hwnd):
            raise ValueError(f"Invalid overlay hwnd: {hwnd_raw!r}")

        with self._overlay_lock:
            self._overlay_hwnd = hwnd

        focused = Protocol.get_bool(msg, "focused", False)
        restore_external = Protocol.get_bool(msg, "restoreExternal", False)

        # Keep GWL_STYLE strictly WS_POPUP | WS_CLIPSIBLINGS (plus WS_VISIBLE when focused or already visible)
        # with ZERO WS_CAPTION / WS_THICKFRAME / WS_BORDER / WS_DLGFRAME / WS_SYSMENU.
        cur_style = int(_get_window_long_ptr(hwnd, GWL_STYLE)) & 0xFFFFFFFF
        keep_visible = focused or ((cur_style & WS_VISIBLE) != 0)
        new_style = WS_POPUP | WS_CLIPSIBLINGS | (WS_VISIBLE if keep_visible else 0)
        _set_window_long_ptr(hwnd, GWL_STYLE, new_style)

        # Toggle ONLY WS_EX_NOACTIVATE while keeping WS_EX_TOOLWINDOW | WS_EX_TOPMOST
        # and ensuring ZERO WS_EX_TRANSPARENT / WS_EX_APPWINDOW.
        cur_ex = int(_get_window_long_ptr(hwnd, GWL_EXSTYLE)) & 0xFFFFFFFF
        if focused:
            new_ex = (
                (cur_ex & (~(WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_APPWINDOW) & 0xFFFFFFFF))
                | WS_EX_TOOLWINDOW
                | WS_EX_TOPMOST
            )
        else:
            new_ex = (
                (cur_ex & (~(WS_EX_TRANSPARENT | WS_EX_APPWINDOW) & 0xFFFFFFFF))
                | WS_EX_TOOLWINDOW
                | WS_EX_TOPMOST
                | WS_EX_NOACTIVATE
            )
        _set_window_long_ptr(hwnd, GWL_EXSTYLE, new_ex)

        # Clear window title and disable Win11 DWM rounded corner & border chrome.
        user32.SetWindowTextW(hwnd, "")
        corner_pref = ctypes.c_uint(DWMWCP_DONOTROUND)
        dwmapi.DwmSetWindowAttribute(
            hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ctypes.byref(corner_pref), ctypes.sizeof(corner_pref)
        )
        border_color = ctypes.c_uint(DWMWA_COLOR_NONE)
        dwmapi.DwmSetWindowAttribute(
            hwnd, DWMWA_BORDER_COLOR, ctypes.byref(border_color), ctypes.sizeof(border_color)
        )

        rwh_restored, rwh_hwnd = self._ensure_render_widget_host_interactive(hwnd)
        restored_external = False

        if focused:
            # Commit style change (cleared WS_EX_NOACTIVATE) before activating.
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
            )

            cur_tid = kernel32.GetCurrentThreadId()
            fg = user32.GetForegroundWindow()
            dummy = wintypes.DWORD(0)
            fg_tid = user32.GetWindowThreadProcessId(fg, ctypes.byref(dummy)) if fg else 0
            target_tid = user32.GetWindowThreadProcessId(hwnd, ctypes.byref(dummy))

            attached_fg = False
            attached_target = False
            try:
                user32.AllowSetForegroundWindow(ASFW_ANY)
                if fg_tid and fg_tid != cur_tid:
                    attached_fg = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
                if target_tid and target_tid != cur_tid and target_tid != fg_tid:
                    attached_target = bool(user32.AttachThreadInput(cur_tid, target_tid, True))
                user32.BringWindowToTop(hwnd)
                user32.SetForegroundWindow(hwnd)
                user32.SetFocus(rwh_hwnd if rwh_hwnd else hwnd)
            finally:
                if attached_target:
                    user32.AttachThreadInput(cur_tid, target_tid, False)
                if attached_fg:
                    user32.AttachThreadInput(cur_tid, fg_tid, False)

            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
            )
        else:
            user32.SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            )
            if restore_external:
                restored_external = self.restore_last_foreground_window()

        actual_style = int(_get_window_long_ptr(hwnd, GWL_STYLE)) & 0xFFFFFFFF
        actual_ex = int(_get_window_long_ptr(hwnd, GWL_EXSTYLE)) & 0xFFFFFFFF
        is_foreground = int(user32.GetForegroundWindow() or 0) == int(hwnd)

        return {
            "hwnd": str(int(hwnd)),
            "focused": focused,
            "isForeground": is_foreground,
            "restoredExternal": restored_external,
            "style": f"0x{actual_style:08x}",
            "exStyle": f"0x{actual_ex:08x}",
            "rwhRestored": rwh_restored,
        }

    def compute_watch_rect_for_overlay(self, hwnd: int, padding_dip: float = 0.0) -> tuple[int, int, int, int, float] | None:
        if not hwnd or not user32.IsWindow(hwnd):
            return None
        rect = wintypes.RECT()
        if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            return None
        dpi = self.get_window_dpi(hwnd)
        scale = dpi / 96.0
        pad_px = int(round(padding_dip * scale))
        with self._overlay_lock:
            phys_rgn = self._overlay_phys_region if self._overlay_hwnd == hwnd else None
        if phys_rgn is not None:
            rx, ry, rw, rh, _, _ = phys_rgn
            left = rect.left + rx - pad_px
            top = rect.top + ry - pad_px
            right = rect.left + rx + rw + pad_px
            bottom = rect.top + ry + rh + pad_px
        else:
            left = rect.left - pad_px
            top = rect.top - pad_px
            right = rect.right + pad_px
            bottom = rect.bottom + pad_px
        return (left, top, right, bottom, scale)

    def resolve_watch_rect(self, msg: dict) -> tuple[int, int, int, int, float, bool, float, int]:
        hwnd_raw = Protocol.get_str(msg, "hwnd", "") or ""
        hwnd = self.parse_hwnd(hwnd_raw)
        if not hwnd:
            with self._overlay_lock:
                hwnd = self._overlay_hwnd

        padding_dip = Protocol.get_float(msg, "padding", 0.0)
        dpi = self.get_window_dpi(hwnd)
        scale = dpi / 96.0
        pad_px = int(round(padding_dip * scale))

        has_explicit = (
            Protocol.has_key(msg, "x")
            and Protocol.has_key(msg, "y")
            and Protocol.has_key(msg, "width")
            and Protocol.has_key(msg, "height")
        )
        if has_explicit:
            coord_space = (Protocol.get_str(msg, "coordinateSpace", "dip") or "dip").strip().lower()
            r_scale = 1.0 if coord_space == "physical" else scale
            x = int(round(Protocol.get_float(msg, "x", 0.0) * r_scale))
            y = int(round(Protocol.get_float(msg, "y", 0.0) * r_scale))
            w = max(0, int(round(Protocol.get_float(msg, "width", 0.0) * r_scale)))
            h = max(0, int(round(Protocol.get_float(msg, "height", 0.0) * r_scale)))
            return (x - pad_px, y - pad_px, x + w + pad_px, y + h + pad_px, scale, False, padding_dip, hwnd)

        auto_rect = self.compute_watch_rect_for_overlay(hwnd, padding_dip)
        if auto_rect is None:
            raise ValueError("set-watch-outside-rect requires either (x, y, width, height) or a valid configured hwnd")
        left, top, right, bottom, eff_scale = auto_rect
        return (left, top, right, bottom, eff_scale, True, padding_dip, hwnd)

    def dispose(self) -> None:
        if self._win_event_hook:
            user32.UnhookWinEvent(self._win_event_hook)
            self._win_event_hook = None


# ---------------------------------------------------------------------------
# Clipboard Watcher & Native Restore / Auto-Paste
# ---------------------------------------------------------------------------

CODE_TOKENS = (
    "{", "}", "=>", "function ", "def ", "import ", "const ", "let ", "var ",
    "class ", "public ", "private ", "<div", "<span", "SELECT ", "return ", "#!/", "using ",
)


class ClipboardWatcher:
    def __init__(
        self,
        proto: Protocol,
        cache_dir: str,
        window_manager: WindowManager,
        keyboard_hook: KeyboardHook,
    ) -> None:
        self._proto = proto
        self._cache_dir = cache_dir
        self._window_manager = window_manager
        self._keyboard_hook = keyboard_hook
        self._hwnd = None
        self._listening = False
        self._cf_png = user32.RegisterClipboardFormatW("PNG")

        self._last_processed_seq = 0
        self._last_suppressed_seq = 0
        self._suppress_until_ms = 0.0
        self._retry_remaining = 0
        self._pending_seq = 0

    @property
    def is_active(self) -> bool:
        return self._listening

    def start(self, host_hwnd: int) -> bool:
        self._hwnd = host_hwnd
        self._last_processed_seq = int(user32.GetClipboardSequenceNumber())
        self._listening = bool(user32.AddClipboardFormatListener(host_hwnd))
        if not self._listening:
            Protocol.log_stderr(f"AddClipboardFormatListener failed: {ctypes.get_last_error()}")
        return self._listening

    def on_clipboard_update(self) -> None:
        seq = int(user32.GetClipboardSequenceNumber())
        if seq == self._last_processed_seq:
            return
        if seq == self._last_suppressed_seq or (time.monotonic() * 1000.0) <= self._suppress_until_ms:
            self._last_processed_seq = seq
            return

        # Debounce 45ms so the copying app finishes OleFlushClipboard before we call OpenClipboard
        self._pending_seq = seq
        self._retry_remaining = 3
        if self._hwnd:
            user32.KillTimer(self._hwnd, TIMER_CLIP_RETRY)
            user32.SetTimer(self._hwnd, TIMER_CLIP_RETRY, 45, None)
        else:
            self._try_read_and_emit(seq)

    def on_retry_timer(self) -> None:
        if self._hwnd:
            user32.KillTimer(self._hwnd, TIMER_CLIP_RETRY)
        seq = int(user32.GetClipboardSequenceNumber())
        if seq == self._last_suppressed_seq or (time.monotonic() * 1000.0) <= self._suppress_until_ms:
            self._last_processed_seq = seq
            return
        if self._try_read_and_emit(seq):
            return
        self._retry_remaining -= 1
        if self._retry_remaining > 0 and self._hwnd:
            user32.SetTimer(self._hwnd, TIMER_CLIP_RETRY, 30, None)
        else:
            self._last_processed_seq = self._pending_seq

    def _try_read_and_emit(self, seq: int) -> bool:
        if not user32.OpenClipboard(self._hwnd):
            return False
        try:
            # 1. Files / Documents (CF_HDROP)
            if user32.IsClipboardFormatAvailable(CF_HDROP):
                hdrop = user32.GetClipboardData(CF_HDROP)
                if hdrop:
                    count = shell32.DragQueryFileW(hdrop, 0xFFFFFFFF, None, 0)
                    file_items = []
                    total_size = 0
                    for i in range(count):
                        nchars = shell32.DragQueryFileW(hdrop, i, None, 0)
                        if nchars <= 0:
                            continue
                        buf = ctypes.create_unicode_buffer(nchars + 1)
                        shell32.DragQueryFileW(hdrop, i, buf, nchars + 1)
                        path = buf.value
                        if not path:
                            continue
                        is_dir = os.path.isdir(path)
                        if is_dir:
                            trimmed = path.rstrip("\\/")
                            name = os.path.basename(trimmed) or path
                            ext = "FOLDER"
                            size = 0
                        else:
                            name = os.path.basename(path)
                            raw_ext = os.path.splitext(path)[1].lstrip(".").upper()
                            ext = raw_ext if raw_ext else "FILE"
                            try:
                                size = os.path.getsize(path) if os.path.isfile(path) else 0
                            except OSError:
                                size = 0
                        total_size += size
                        file_items.append(
                            {
                                "path": path,
                                "name": name,
                                "ext": ext,
                                "size": size,
                                "isDir": is_dir,
                            }
                        )
                    if file_items:
                        self._last_processed_seq = seq
                        self._proto.write_event(
                            "clipboard-change",
                            {"kind": "files", "files": file_items, "totalSize": total_size},
                        )
                        return True

            # 2. Images (PNG format or CF_BITMAP / CF_DIB / CF_DIBV5)
            has_png = bool(self._cf_png and user32.IsClipboardFormatAvailable(self._cf_png))
            has_bmp = bool(
                user32.IsClipboardFormatAvailable(CF_BITMAP)
                or user32.IsClipboardFormatAvailable(CF_DIBV5)
                or user32.IsClipboardFormatAvailable(CF_DIB)
            )
            if has_png or has_bmp:
                img_evt = self._read_image_locked(has_png)
                if img_evt:
                    self._last_processed_seq = seq
                    self._proto.write_event("clipboard-change", img_evt)
                    return True

            # 3. Unicode Text (CF_UNICODETEXT)
            if user32.IsClipboardFormatAvailable(CF_UNICODETEXT):
                hmem = user32.GetClipboardData(CF_UNICODETEXT)
                if hmem:
                    ptr = kernel32.GlobalLock(hmem)
                    if ptr:
                        try:
                            text = ctypes.wstring_at(ptr)
                        finally:
                            kernel32.GlobalUnlock(hmem)
                        if text:
                            self._last_processed_seq = seq
                            self._proto.write_event(
                                "clipboard-change",
                                {
                                    "kind": "text",
                                    "text": text,
                                    "subtype": self._classify_text(text),
                                    "charCount": len(text),
                                },
                            )
                            return True

            self._last_processed_seq = seq
            return True
        except Exception as ex:
            Protocol.log_stderr(f"Clipboard read error: {ex}")
            self._last_processed_seq = seq
            return True
        finally:
            user32.CloseClipboard()

    def _read_image_locked(self, has_png: bool) -> dict | None:
        raw_png_bytes = None
        if has_png:
            hmem = user32.GetClipboardData(self._cf_png)
            if hmem:
                size = kernel32.GlobalSize(hmem)
                ptr = kernel32.GlobalLock(hmem)
                if ptr and size > 0:
                    try:
                        raw_png_bytes = ctypes.string_at(ptr, size)
                    finally:
                        kernel32.GlobalUnlock(hmem)

        with _gdiplus_lock:
            gp_bmp = None
            if raw_png_bytes:
                gp_bmp = _gdip_bitmap_from_bytes(raw_png_bytes)
            if not gp_bmp and user32.IsClipboardFormatAvailable(CF_BITMAP):
                hbm = user32.GetClipboardData(CF_BITMAP)
                if hbm:
                    out = ctypes.c_void_p()
                    if gdiplus.GdipCreateBitmapFromHBITMAP(ctypes.c_void_p(hbm), None, ctypes.byref(out)) == 0 and out.value:
                        gp_bmp = out
            if not gp_bmp:
                return None

            try:
                locked = _gdip_bitmap_to_bgra(gp_bmp)
                if not locked:
                    return None
                width, height, bgra = locked

                if raw_png_bytes:
                    full_png = raw_png_bytes
                else:
                    rgba = _bgra_to_rgba(bgra, width, height, width * 4, force_opaque_if_zero_alpha=True)
                    full_png = encode_png_rgba(width, height, rgba)

                if width > 240:
                    thumb_w = 240
                    thumb_h = max(1, int(round(height * 240.0 / width)))
                else:
                    thumb_w, thumb_h = width, height

                thumb_png = _gdip_resize_to_png(gp_bmp, thumb_w, thumb_h, force_opaque_if_zero=True) or full_png
            finally:
                gdiplus.GdipDisposeImage(gp_bmp)

        os.makedirs(self._cache_dir, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime()) + f"-{int((time.time() % 1) * 1000):03d}"
        tok = uuid.uuid4().hex[:8]
        image_path = os.path.join(self._cache_dir, f"clip-{stamp}-{tok}.png")
        thumb_path = os.path.join(self._cache_dir, f"thumb-{stamp}-{tok}.png")

        with open(image_path, "wb") as f:
            f.write(full_png)
        with open(thumb_path, "wb") as f:
            f.write(thumb_png)

        return {
            "kind": "image",
            "imagePath": image_path,
            "thumbnailPath": thumb_path,
            "width": width,
            "height": height,
            "byteSize": len(full_png),
        }

    @staticmethod
    def _classify_text(text: str) -> str:
        trimmed = text.strip()
        if "\n" not in trimmed and "\r" not in trimmed:
            low = trimmed.lower()
            if (low.startswith("http://") or low.startswith("https://")) and (" " not in trimmed) and ("\t" not in trimmed):
                return "url"
            return "plain"
        for tok in CODE_TOKENS:
            if tok in text:
                return "code"
        return "plain"

    def set_clipboard(self, cmd: dict) -> dict:
        kind = (Protocol.get_str(cmd, "kind", "text") or "text").lower()
        auto_paste = Protocol.get_bool(cmd, "autoPaste", False)
        prefer_current_foreground = Protocol.get_bool(cmd, "preferCurrentForeground", False)

        # Suppress self-write echo BEFORE touching clipboard
        self._suppress_until_ms = time.monotonic() * 1000.0 + 1200.0

        prepared = self._prepare_clipboard_payload(kind, cmd)

        opened = False
        for _ in range(5):
            if user32.OpenClipboard(self._hwnd):
                opened = True
                break
            time.sleep(0.025)

        if not opened:
            self._suppress_until_ms = time.monotonic() * 1000.0 + 100.0
            raise OSError("Failed to open Windows clipboard")

        try:
            user32.EmptyClipboard()
            for fmt, raw_bytes in prepared:
                if not raw_bytes:
                    continue
                hmem = kernel32.GlobalAlloc(GHND, len(raw_bytes))
                if not hmem:
                    raise MemoryError("GlobalAlloc failed")
                ptr = kernel32.GlobalLock(hmem)
                if not ptr:
                    kernel32.GlobalFree(hmem)
                    raise MemoryError("GlobalLock failed")
                try:
                    ctypes.memmove(ptr, raw_bytes, len(raw_bytes))
                finally:
                    kernel32.GlobalUnlock(hmem)
                if not user32.SetClipboardData(fmt, hmem):
                    kernel32.GlobalFree(hmem)
                    raise OSError(f"SetClipboardData({fmt}) failed: {ctypes.get_last_error()}")
        finally:
            user32.CloseClipboard()

        post_seq = int(user32.GetClipboardSequenceNumber())
        self._last_suppressed_seq = post_seq
        self._last_processed_seq = post_seq
        self._suppress_until_ms = time.monotonic() * 1000.0 + 450.0

        if auto_paste:
            threading.Thread(
                target=self._perform_auto_paste,
                args=(prefer_current_foreground,),
                daemon=True,
            ).start()

        return {
            "kind": kind,
            "autoPaste": auto_paste,
            "preferCurrentForeground": prefer_current_foreground,
            "sequenceNumber": post_seq,
        }

    def _prepare_clipboard_payload(self, kind: str, cmd: dict) -> list[tuple[int, bytes]]:
        if kind == "text":
            text = Protocol.get_str(cmd, "text", "") or ""
            if not text:
                return []
            return [(CF_UNICODETEXT, (text + "\0").encode("utf-16-le"))]

        if kind == "files":
            raw_files = Protocol.get_list(cmd, "files") or Protocol.get_list(cmd, "filePaths")
            if not raw_files:
                raise ValueError("files list is required")
            paths = []
            for item in raw_files:
                p = item if isinstance(item, str) else (item.get("path") if isinstance(item, dict) else None)
                if p and (os.path.isfile(p) or os.path.isdir(p)):
                    paths.append(os.path.normpath(p))
            if not paths:
                raise FileNotFoundError("None of the specified files exist on disk")

            header = DROPFILES()
            header.pFiles = ctypes.sizeof(DROPFILES)
            header.pt = POINT(0, 0)
            header.fNC = False
            header.fWide = True
            body = ("\0".join(paths) + "\0\0").encode("utf-16-le")
            return [(CF_HDROP, bytes(header) + body)]

        if kind == "image":
            image_path = Protocol.get_str(cmd, "imagePath", "") or ""
            if not image_path or not os.path.isfile(image_path):
                raise FileNotFoundError(f"Image file not found: {image_path}")
            with open(image_path, "rb") as f:
                raw_bytes = f.read()

            formats: list[tuple[int, bytes]] = []
            # Build CF_DIB (32-bit bottom-up BGRA) via GDI+ so universal Windows apps accept paste
            with _gdiplus_lock:
                gp_bmp = _gdip_bitmap_from_bytes(raw_bytes)
                if gp_bmp:
                    try:
                        locked = _gdip_bitmap_to_bgra(gp_bmp)
                        if locked:
                            w, h, bgra = locked
                            # Flip to standard bottom-up DIB for maximum Windows app compatibility
                            row_len = w * 4
                            flipped = bytearray(len(bgra))
                            for y in range(h):
                                src_row = (h - 1 - y) * row_len
                                flipped[y * row_len : (y + 1) * row_len] = bgra[src_row : src_row + row_len]
                            hdr = BITMAPINFOHEADER()
                            hdr.biSize = ctypes.sizeof(BITMAPINFOHEADER)
                            hdr.biWidth = w
                            hdr.biHeight = h
                            hdr.biPlanes = 1
                            hdr.biBitCount = 32
                            hdr.biCompression = BI_RGB
                            hdr.biSizeImage = len(flipped)
                            formats.append((CF_DIB, bytes(hdr) + bytes(flipped)))
                    finally:
                        gdiplus.GdipDisposeImage(gp_bmp)

            if self._cf_png and raw_bytes.startswith(b"\x89PNG"):
                formats.append((self._cf_png, raw_bytes))
            if not formats:
                raise ValueError("Unable to decode image file")
            return formats

        raise ValueError(f"Unsupported clipboard kind: {kind}")

    def _perform_auto_paste(self, prefer_current_foreground: bool = False) -> None:
        try:
            need_focus_restore = True
            if prefer_current_foreground and self._window_manager.has_valid_external_foreground_window():
                need_focus_restore = False

            if need_focus_restore:
                self._window_manager.restore_last_foreground_window()
                time.sleep(0.045)

            if self._keyboard_hook is not None:
                self._keyboard_hook.suppress_injected_for_ms(300)

            held_non_ctrl = [
                mod_vk
                for mod_vk in (VK_LMENU, VK_RMENU, VK_LSHIFT, VK_RSHIFT, VK_LWIN, VK_RWIN)
                if (user32.GetAsyncKeyState(mod_vk) & 0x8000) != 0
            ]
            held_ctrl = [
                mod_vk
                for mod_vk in (VK_LCONTROL, VK_RCONTROL)
                if (user32.GetAsyncKeyState(mod_vk) & 0x8000) != 0
            ]
            lctrl_held = VK_LCONTROL in held_ctrl
            rctrl_held = VK_RCONTROL in held_ctrl

            if self._keyboard_hook is not None and (held_non_ctrl or held_ctrl):
                self._keyboard_hook.mark_synthetically_released(held_non_ctrl + held_ctrl)

            # Step A: Press VK_CONTROL down FIRST (neutralizes bare-Alt SC_KEYMENU menu-bar
            # activation and Windows Alt+Shift keyboard layout switching), then release any
            # held non-Ctrl modifiers so the target app receives a pure Ctrl+V.
            step_a: list[INPUT] = [_make_key_input(VK_CONTROL, False)]
            for mod_vk in held_non_ctrl:
                step_a.append(_make_key_input(mod_vk, True))

            arr_a = (INPUT * len(step_a))(*step_a)
            user32.SendInput(len(step_a), arr_a, ctypes.sizeof(INPUT))
            time.sleep(0.015)

            # Step B: Send V down, V up, Ctrl up (plus LCtrl/RCtrl up if physically held)
            step_b: list[INPUT] = [
                _make_key_input(VK_V, False),
                _make_key_input(VK_V, True),
                _make_key_input(VK_CONTROL, True),
            ]
            if lctrl_held:
                step_b.append(_make_key_input(VK_LCONTROL, True))
            if rctrl_held:
                step_b.append(_make_key_input(VK_RCONTROL, True))

            arr_b = (INPUT * len(step_b))(*step_b)
            user32.SendInput(len(step_b), arr_b, ctypes.sizeof(INPUT))
        except Exception as ex:
            Protocol.log_stderr(f"perform_auto_paste error: {ex}")

    def dispose(self) -> None:
        if self._hwnd:
            user32.KillTimer(self._hwnd, TIMER_CLIP_RETRY)
            if self._listening:
                user32.RemoveClipboardFormatListener(self._hwnd)
                self._listening = False


def _make_key_input(vk: int, key_up: bool) -> INPUT:
    inp = INPUT()
    inp.type = INPUT_KEYBOARD
    inp.u.ki.wVk = vk
    inp.u.ki.wScan = 0
    flags = KEYEVENTF_KEYUP if key_up else 0
    if vk in (VK_RMENU, VK_RCONTROL, VK_LWIN, VK_RWIN):
        flags |= KEYEVENTF_EXTENDEDKEY
    inp.u.ki.dwFlags = flags
    inp.u.ki.time = 0
    inp.u.ki.dwExtraInfo = NOOK_INJECTED_EXTRA_INFO
    return inp


# ---------------------------------------------------------------------------
# Media & Core Audio Controller (COM + WinRT SMTC)
# ---------------------------------------------------------------------------

CLSID_MMDeviceEnumerator = GUID.from_str("BCDE0395-E52F-467C-8E3D-C4579291692E")
IID_IMMDeviceEnumerator = GUID.from_str("A95664D2-9614-4F35-A746-DE8DB63617E6")
IID_IAudioEndpointVolume = GUID.from_str("5CDF2C82-841E-4546-9722-0CF74078229A")

IID_SMTC_MANAGER_STATICS = GUID.from_str("2050c4ee-11a0-57de-aed7-c97c70338245")
IID_IASYNC_INFO = GUID.from_str("00000036-0000-0000-c000-000000000046")
IID_IRANDOM_ACCESS_STREAM = GUID.from_str("905a0fe1-bc53-11df-8c49-001e4fc686da")
IID_IBUFFER_FACTORY = GUID.from_str("71af914d-c10f-484b-bc50-14bc623b3a27")
IID_IBUFFER_BYTE_ACCESS = GUID.from_str("905a0fef-bc53-11df-8c49-001e4fc686da")

E_RENDER = 0
E_CAPTURE = 1
E_CONSOLE = 0
E_MULTIMEDIA = 1
E_COMMUNICATIONS = 2


class MediaAudioController:
    THUMB_DECODE_MAX_RETRIES = 4
    MAX_THUMB_STREAM_BYTES = 5 * 1024 * 1024
    THUMB_READ_CHUNK_BYTES = 65536

    def __init__(self, proto: Protocol) -> None:
        self._proto = proto
        self._stop_event = threading.Event()
        self._audio_lock = threading.Lock()
        self._last_audio_sig = ""

        # Dedicated MTA thread owns all WinRT SMTC COM pointers cleanly
        self._smtc_supported = False
        self._smtc_ready = threading.Event()
        self._smtc_req_q: queue.Queue[tuple | None] = queue.Queue()
        self._smtc_manager = 0
        self._last_media_sig = ""
        self._cached_thumb_key = ""
        self._cached_thumb_url: str | None = None
        self._cached_thumb_fail_count = 0

        self._smtc_thread: threading.Thread | None = None
        self._audio_thread: threading.Thread | None = None

    @property
    def smtc_supported(self) -> bool:
        return self._smtc_supported

    def start(self) -> None:
        self._smtc_thread = threading.Thread(target=self._smtc_worker_loop, name="SmtcMtaWorker", daemon=True)
        self._smtc_thread.start()
        self._smtc_ready.wait(2.5)

        try:
            audio = self.get_audio_state()
            self._last_audio_sig = self._audio_sig(audio)
        except Exception as ex:
            Protocol.log_stderr(f"Initial audio read error: {ex}")

        self._audio_thread = threading.Thread(target=self._audio_poll_loop, name="AudioPollWorker", daemon=True)
        self._audio_thread.start()

    # ---- WinRT SMTC (MTA thread) ----

    def _smtc_worker_loop(self) -> None:
        hr_init = combase.RoInitialize(RO_INIT_MULTITHREADED)
        ro_inited = hr_init in (0, 1)  # S_OK or S_FALSE
        try:
            self._smtc_manager = self._init_smtc_manager()
            self._smtc_supported = bool(self._smtc_manager)
            if self._smtc_supported:
                initial = self._read_media_on_mta()
                self._last_media_sig = self._media_sig(initial)
        except Exception as ex:
            Protocol.log_stderr(f"SMTC init failed: {ex}")
            self._smtc_supported = False
        finally:
            self._smtc_ready.set()

        next_poll = time.monotonic() + 1.5
        try:
            while not self._stop_event.is_set():
                timeout = max(0.05, next_poll - time.monotonic())
                try:
                    req = self._smtc_req_q.get(timeout=timeout)
                except queue.Empty:
                    req = None

                if self._stop_event.is_set():
                    break

                if req is not None:
                    kind, arg, done_ev, box = req
                    try:
                        if kind == "get":
                            box["result"] = self._read_media_on_mta()
                        elif kind == "control":
                            box["result"] = self._execute_smtc_control_on_mta(arg)
                            next_poll = min(next_poll, time.monotonic() + 0.18)
                    except Exception as ex:
                        box["error"] = ex
                    finally:
                        done_ev.set()

                if time.monotonic() >= next_poll:
                    next_poll = time.monotonic() + 1.5
                    if self._smtc_supported:
                        try:
                            media = self._read_media_on_mta()
                            sig = self._media_sig(media)
                            if sig != self._last_media_sig:
                                self._last_media_sig = sig
                                self._proto.write_event("media-changed", media)
                        except Exception as ex:
                            Protocol.log_stderr(f"SMTC poll error: {ex}")
        finally:
            if self._smtc_manager:
                _com_release(self._smtc_manager)
                self._smtc_manager = 0
            if ro_inited:
                combase.RoUninitialize()

    def _init_smtc_manager(self) -> int:
        class_name = _make_hstring("Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager")
        factory = ctypes.c_void_p()
        try:
            hr = combase.RoGetActivationFactory(class_name, ctypes.byref(IID_SMTC_MANAGER_STATICS), ctypes.byref(factory))
            if hr != 0 or not factory.value:
                return 0
        finally:
            combase.WindowsDeleteString(class_name)

        try:
            op = ctypes.c_void_p()
            req_async = _com_vtable_fn(factory.value, 6, HRESULT, ctypes.POINTER(ctypes.c_void_p))
            if req_async(factory.value, ctypes.byref(op)) != 0 or not op.value:
                return 0
            try:
                return self._await_winrt_ptr(op.value, 2.0)
            finally:
                _com_release(op.value)
        finally:
            _com_release(factory.value)

    @staticmethod
    def _wait_async_info(op_ptr: int, timeout_sec: float) -> bool:
        ai_ptr = _com_query_interface(op_ptr, IID_IASYNC_INFO)
        if not ai_ptr:
            return False
        try:
            get_status = _com_vtable_fn(ai_ptr, 7, HRESULT, ctypes.POINTER(ctypes.c_int))
            deadline = time.monotonic() + timeout_sec
            status = ctypes.c_int(0)
            while True:
                if get_status(ai_ptr, ctypes.byref(status)) != 0:
                    return False
                if status.value == 1:  # AsyncStatus::Completed
                    return True
                if status.value in (2, 3):  # Canceled / Error
                    return False
                if time.monotonic() >= deadline:
                    return False
                time.sleep(0.005)
        finally:
            _com_release(ai_ptr)

    def _await_winrt_ptr(self, op_ptr: int, timeout_sec: float, results_slot: int = 8) -> int:
        if not self._wait_async_info(op_ptr, timeout_sec):
            return 0
        out = ctypes.c_void_p()
        get_results = _com_vtable_fn(op_ptr, results_slot, HRESULT, ctypes.POINTER(ctypes.c_void_p))
        if get_results(op_ptr, ctypes.byref(out)) != 0:
            return 0
        return out.value or 0

    def _await_winrt_bool(self, op_ptr: int, timeout_sec: float) -> bool:
        if not self._wait_async_info(op_ptr, timeout_sec):
            return False
        out = ctypes.c_ubyte(0)
        get_results = _com_vtable_fn(op_ptr, 8, HRESULT, ctypes.POINTER(ctypes.c_ubyte))
        if get_results(op_ptr, ctypes.byref(out)) != 0:
            return False
        return bool(out.value)

    def _get_best_session_on_mta(self) -> int:
        if not self._smtc_manager:
            return 0
        session = ctypes.c_void_p()
        get_cur = _com_vtable_fn(self._smtc_manager, 6, HRESULT, ctypes.POINTER(ctypes.c_void_p))
        if get_cur(self._smtc_manager, ctypes.byref(session)) == 0 and session.value:
            return session.value

        # Fallback: inspect GetSessions() IVectorView
        vec = ctypes.c_void_p()
        get_sessions = _com_vtable_fn(self._smtc_manager, 7, HRESULT, ctypes.POINTER(ctypes.c_void_p))
        if get_sessions(self._smtc_manager, ctypes.byref(vec)) != 0 or not vec.value:
            return 0
        try:
            count = wintypes.UINT(0)
            get_size = _com_vtable_fn(vec.value, 7, HRESULT, ctypes.POINTER(wintypes.UINT))
            if get_size(vec.value, ctypes.byref(count)) != 0 or count.value == 0:
                return 0
            get_at = _com_vtable_fn(vec.value, 6, HRESULT, wintypes.UINT, ctypes.POINTER(ctypes.c_void_p))
            first_sess = 0
            for i in range(count.value):
                s = ctypes.c_void_p()
                if get_at(vec.value, i, ctypes.byref(s)) != 0 or not s.value:
                    continue
                if self._read_playback_status_str(s.value) == "playing":
                    if first_sess:
                        _com_release(first_sess)
                    return s.value
                if not first_sess:
                    first_sess = s.value
                else:
                    _com_release(s.value)
            return first_sess
        finally:
            _com_release(vec.value)

    @staticmethod
    def _read_playback_status_str(session_ptr: int) -> str:
        pb = ctypes.c_void_p()
        get_pb = _com_vtable_fn(session_ptr, 9, HRESULT, ctypes.POINTER(ctypes.c_void_p))
        if get_pb(session_ptr, ctypes.byref(pb)) != 0 or not pb.value:
            return "stopped"
        try:
            st = ctypes.c_int(0)
            get_st = _com_vtable_fn(pb.value, 7, HRESULT, ctypes.POINTER(ctypes.c_int))
            if get_st(pb.value, ctypes.byref(st)) != 0:
                return "stopped"
            if st.value == 4:
                return "playing"
            if st.value == 5:
                return "paused"
            return "stopped"
        finally:
            _com_release(pb.value)

    def _reset_thumb_cache(self) -> None:
        self._cached_thumb_key = ""
        self._cached_thumb_url = None
        self._cached_thumb_fail_count = 0

    @staticmethod
    def _get_thumbnail_ref_on_mta(props_ptr: int) -> int:
        if not props_ptr:
            return 0
        thumb_ref = ctypes.c_void_p()
        if (
            _com_vtable_fn(props_ptr, 15, HRESULT, ctypes.POINTER(ctypes.c_void_p))(
                props_ptr, ctypes.byref(thumb_ref)
            )
            == 0
            and thumb_ref.value
        ):
            return thumb_ref.value
        return 0

    def _resolve_thumbnail_on_mta(self, tkey: str, props_ptr: int) -> str | None:
        if tkey != self._cached_thumb_key:
            self._cached_thumb_key = tkey
            self._cached_thumb_url = None
            self._cached_thumb_fail_count = 0

        if self._cached_thumb_url:
            return self._cached_thumb_url

        if self._cached_thumb_fail_count >= self.THUMB_DECODE_MAX_RETRIES:
            return None

        thumb_ref = self._get_thumbnail_ref_on_mta(props_ptr)
        if not thumb_ref:
            # Thumbnail not yet populated by Chrome/YouTube/Spotify SMTC.
            # Never negative-cache or burn decode retries on NULL thumb_ref:
            # get_Thumbnail is a ~1us COM getter and will pick up the poster
            # as soon as the player finishes downloading it.
            return None

        try:
            thumb_url = self._read_thumbnail_on_mta(thumb_ref)
        finally:
            _com_release(thumb_ref)

        if thumb_url:
            self._cached_thumb_url = thumb_url
            self._cached_thumb_fail_count = 0
            return thumb_url

        self._cached_thumb_fail_count += 1
        return None

    def _read_media_on_mta(self) -> dict:
        if not self._smtc_manager:
            return self._empty_media()
        session = self._get_best_session_on_mta()
        if not session:
            self._reset_thumb_cache()
            return self._empty_media()

        try:
            # SourceAppUserModelId (slot 6)
            h_aumid = ctypes.c_void_p()
            get_aumid = _com_vtable_fn(session, 6, HRESULT, ctypes.POINTER(ctypes.c_void_p))
            raw_aumid = ""
            if get_aumid(session, ctypes.byref(h_aumid)) == 0 and h_aumid.value:
                raw_aumid = _hstring_to_py(h_aumid.value)
            app_name = self._clean_app_name(raw_aumid)

            status = self._read_playback_status_str(session)

            title = ""
            artist = ""
            thumb_url = None

            # TryGetMediaPropertiesAsync (slot 7)
            op = ctypes.c_void_p()
            try_props = _com_vtable_fn(session, 7, HRESULT, ctypes.POINTER(ctypes.c_void_p))
            if try_props(session, ctypes.byref(op)) == 0 and op.value:
                try:
                    props_ptr = self._await_winrt_ptr(op.value, 1.5)
                finally:
                    _com_release(op.value)

                if props_ptr:
                    try:
                        h_t = ctypes.c_void_p()
                        if _com_vtable_fn(props_ptr, 6, HRESULT, ctypes.POINTER(ctypes.c_void_p))(props_ptr, ctypes.byref(h_t)) == 0 and h_t.value:
                            title = _hstring_to_py(h_t.value).strip()

                        h_a = ctypes.c_void_p()
                        if _com_vtable_fn(props_ptr, 9, HRESULT, ctypes.POINTER(ctypes.c_void_p))(props_ptr, ctypes.byref(h_a)) == 0 and h_a.value:
                            artist = _hstring_to_py(h_a.value).strip()
                        if not artist:
                            h_aa = ctypes.c_void_p()
                            if _com_vtable_fn(props_ptr, 8, HRESULT, ctypes.POINTER(ctypes.c_void_p))(props_ptr, ctypes.byref(h_aa)) == 0 and h_aa.value:
                                artist = _hstring_to_py(h_aa.value).strip()

                        tkey = f"{app_name}\n{title}\n{artist}"
                        thumb_url = self._resolve_thumbnail_on_mta(tkey, props_ptr)
                    finally:
                        _com_release(props_ptr)

            available = bool(title or artist or status in ("playing", "paused"))
            result: dict = {
                "available": available,
                "title": title,
                "artist": artist,
                "appName": app_name,
                "status": status,
            }
            if thumb_url:
                result["thumbnailDataUrl"] = thumb_url
            return result
        finally:
            _com_release(session)

    def _read_thumbnail_on_mta(self, thumb_ref_ptr: int) -> str | None:
        # IRandomAccessStreamReference::OpenReadAsync (slot 6)
        op = ctypes.c_void_p()
        if _com_vtable_fn(thumb_ref_ptr, 6, HRESULT, ctypes.POINTER(ctypes.c_void_p))(thumb_ref_ptr, ctypes.byref(op)) != 0 or not op.value:
            return None
        try:
            stream_ptr = self._await_winrt_ptr(op.value, 1.5)
        finally:
            _com_release(op.value)
        if not stream_ptr:
            return None

        try:
            ras_ptr = _com_query_interface(stream_ptr, IID_IRANDOM_ACCESS_STREAM)
            if not ras_ptr:
                return None
            try:
                size = ctypes.c_uint64(0)
                if _com_vtable_fn(ras_ptr, 6, HRESULT, ctypes.POINTER(ctypes.c_uint64))(ras_ptr, ctypes.byref(size)) != 0:
                    return None
                if size.value > self.MAX_THUMB_STREAM_BYTES:
                    return None
                reported_size = int(size.value)
                target_bytes = reported_size if reported_size > 0 else self.MAX_THUMB_STREAM_BYTES

                inp_stream = ctypes.c_void_p()
                if _com_vtable_fn(ras_ptr, 8, HRESULT, ctypes.c_uint64, ctypes.POINTER(ctypes.c_void_p))(ras_ptr, 0, ctypes.byref(inp_stream)) != 0 or not inp_stream.value:
                    return None
                try:
                    buf_cap = min(target_bytes, self.THUMB_READ_CHUNK_BYTES)
                    ibuf_ptr = self._create_winrt_buffer(buf_cap)
                    if not ibuf_ptr:
                        return None
                    try:
                        put_len = _com_vtable_fn(ibuf_ptr, 8, HRESULT, wintypes.UINT)
                        read_async = _com_vtable_fn(
                            inp_stream.value,
                            6,
                            HRESULT,
                            ctypes.c_void_p,
                            wintypes.UINT,
                            wintypes.UINT,
                            ctypes.POINTER(ctypes.c_void_p),
                        )
                        chunks = bytearray()
                        read_deadline = time.monotonic() + 1.5

                        while len(chunks) < target_bytes:
                            remaining_time = read_deadline - time.monotonic()
                            if remaining_time <= 0:
                                return None
                            to_read = min(buf_cap, target_bytes - len(chunks))
                            if put_len(ibuf_ptr, 0) != 0:
                                return None

                            read_op = ctypes.c_void_p()
                            if read_async(inp_stream.value, ibuf_ptr, to_read, 0, ctypes.byref(read_op)) != 0 or not read_op.value:
                                return None
                            try:
                                out_buf = self._await_winrt_ptr(read_op.value, remaining_time, results_slot=10)
                            finally:
                                _com_release(read_op.value)
                            if not out_buf:
                                return None
                            try:
                                length = wintypes.UINT(0)
                                if _com_vtable_fn(out_buf, 7, HRESULT, ctypes.POINTER(wintypes.UINT))(out_buf, ctypes.byref(length)) != 0:
                                    return None
                                n = int(length.value)
                                if n == 0:
                                    break
                                bba_ptr = _com_query_interface(out_buf, IID_IBUFFER_BYTE_ACCESS)
                                if not bba_ptr:
                                    return None
                                try:
                                    raw_ptr = ctypes.c_void_p()
                                    if _com_vtable_fn(bba_ptr, 3, HRESULT, ctypes.POINTER(ctypes.c_void_p))(bba_ptr, ctypes.byref(raw_ptr)) != 0 or not raw_ptr.value:
                                        return None
                                    chunks.extend(ctypes.string_at(raw_ptr.value, n))
                                finally:
                                    _com_release(bba_ptr)
                            finally:
                                _com_release(out_buf)

                        if not chunks:
                            return None
                        if reported_size == 0 and len(chunks) >= self.MAX_THUMB_STREAM_BYTES:
                            return None
                        raw_bytes = bytes(chunks)
                    finally:
                        _com_release(ibuf_ptr)
                finally:
                    _com_release(inp_stream.value)
            finally:
                _com_release(ras_ptr)
        finally:
            _com_release(stream_ptr)

        return render_image_bytes_to_thumbnail_data_url(raw_bytes, max_dim=128)

    @staticmethod
    def _create_winrt_buffer(capacity: int) -> int:
        class_name = _make_hstring("Windows.Storage.Streams.Buffer")
        factory = ctypes.c_void_p()
        try:
            hr = combase.RoGetActivationFactory(class_name, ctypes.byref(IID_IBUFFER_FACTORY), ctypes.byref(factory))
            if hr != 0 or not factory.value:
                return 0
        finally:
            combase.WindowsDeleteString(class_name)
        try:
            buf = ctypes.c_void_p()
            create_fn = _com_vtable_fn(factory.value, 6, HRESULT, wintypes.UINT, ctypes.POINTER(ctypes.c_void_p))
            if create_fn(factory.value, capacity, ctypes.byref(buf)) != 0:
                return 0
            return buf.value or 0
        finally:
            _com_release(factory.value)

    def _execute_smtc_control_on_mta(self, action: str) -> bool:
        if not self._smtc_manager:
            return False
        session = self._get_best_session_on_mta()
        if not session:
            return False
        try:
            slot = 0
            if action in ("play-pause", "toggle", "playpause"):
                slot = 20
            elif action == "play":
                slot = 10
            elif action == "pause":
                slot = 11
            elif action in ("next", "skip-next"):
                slot = 16
            elif action in ("previous", "prev", "skip-previous"):
                slot = 17
            if slot == 0:
                return False

            op = ctypes.c_void_p()
            if _com_vtable_fn(session, slot, HRESULT, ctypes.POINTER(ctypes.c_void_p))(session, ctypes.byref(op)) != 0 or not op.value:
                return False
            try:
                return self._await_winrt_bool(op.value, 1.2)
            finally:
                _com_release(op.value)
        finally:
            _com_release(session)

    def get_media_state(self) -> dict:
        if not self._smtc_supported:
            return self._empty_media()
        done = threading.Event()
        box: dict = {}
        self._smtc_req_q.put(("get", None, done, box))
        if done.wait(2.2) and "result" in box:
            return box["result"]
        return self._empty_media()

    def media_control(self, action: str) -> dict:
        norm = (action or "").strip().lower()
        used_smtc = False
        if self._smtc_supported:
            done = threading.Event()
            box: dict = {}
            self._smtc_req_q.put(("control", norm, done, box))
            if done.wait(1.8):
                used_smtc = bool(box.get("result", False))
        if not used_smtc:
            self._send_media_key_fallback(norm)
        return {"action": norm, "usedSmtc": used_smtc}

    @staticmethod
    def _send_media_key_fallback(action: str) -> None:
        vk = 0
        if action in ("play-pause", "toggle", "playpause", "play", "pause"):
            vk = VK_MEDIA_PLAY_PAUSE
        elif action in ("next", "skip-next"):
            vk = VK_MEDIA_NEXT_TRACK
        elif action in ("previous", "prev", "skip-previous"):
            vk = VK_MEDIA_PREV_TRACK
        if not vk:
            return
        arr = (INPUT * 2)(_make_key_input(vk, False), _make_key_input(vk, True))
        user32.SendInput(2, arr, ctypes.sizeof(INPUT))

    @staticmethod
    def _empty_media() -> dict:
        return {
            "available": False,
            "title": "",
            "artist": "",
            "appName": "",
            "status": "stopped",
        }

    @staticmethod
    def _clean_app_name(aumid: str) -> str:
        if not aumid or not aumid.strip():
            return ""
        low = aumid.lower()
        for key, label in (
            ("spotify", "Spotify"),
            ("chrome", "Chrome"),
            ("msedge", "Edge"),
            ("microsoftedge", "Edge"),
            ("firefox", "Firefox"),
            ("brave", "Brave"),
            ("opera", "Opera"),
            ("vlc", "VLC"),
            ("zunemusic", "Media Player"),
            ("windowsmedia", "Media Player"),
            ("applemusic", "Apple Music"),
            ("itunes", "Apple Music"),
            ("youtube", "YouTube"),
            ("foobar", "foobar2000"),
            ("tidal", "TIDAL"),
        ):
            if key in low:
                return label
        cleaned = aumid.split("!")[0].split("_")[0]
        if cleaned.lower().endswith(".exe"):
            cleaned = cleaned[:-4]
        if "." in cleaned:
            cleaned = cleaned.rsplit(".", 1)[-1]
        return cleaned[:1].upper() + cleaned[1:] if cleaned else aumid

    @staticmethod
    def _media_sig(m: dict) -> str:
        th = m.get("thumbnailDataUrl")
        if isinstance(th, str) and th:
            th_sig = f"{len(th)}:{hashlib.sha256(th.encode('utf-8')).hexdigest()[:16]}"
        else:
            th_sig = "0"
        return f"{m.get('available')}|{m.get('title')}|{m.get('artist')}|{m.get('appName')}|{m.get('status')}|{th_sig}"

    # ---- Windows Core Audio COM ----

    def _audio_poll_loop(self) -> None:
        ole32.CoInitializeEx(None, COINIT_MULTITHREADED)
        try:
            while not self._stop_event.wait(1.2):
                try:
                    audio = self.get_audio_state()
                    sig = self._audio_sig(audio)
                    if sig != self._last_audio_sig:
                        self._last_audio_sig = sig
                        self._proto.write_event("audio-changed", audio)
                except Exception as ex:
                    Protocol.log_stderr(f"Audio poll error: {ex}")
        finally:
            ole32.CoUninitialize()

    @staticmethod
    def _create_enumerator() -> int:
        ptr = ctypes.c_void_p()
        hr = ole32.CoCreateInstance(
            ctypes.byref(CLSID_MMDeviceEnumerator),
            None,
            CLSCTX_ALL,
            ctypes.byref(IID_IMMDeviceEnumerator),
            ctypes.byref(ptr),
        )
        return ptr.value or 0 if hr == 0 else 0

    @staticmethod
    def _activate_endpoint_volume(enum_ptr: int, flow: int, role: int) -> int:
        dev = ctypes.c_void_p()
        get_def = _com_vtable_fn(enum_ptr, 4, HRESULT, ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p))
        if get_def(enum_ptr, flow, role, ctypes.byref(dev)) != 0 or not dev.value:
            return 0
        try:
            vol = ctypes.c_void_p()
            activate = _com_vtable_fn(
                dev.value,
                3,
                HRESULT,
                ctypes.POINTER(GUID),
                wintypes.DWORD,
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_void_p),
            )
            if activate(dev.value, ctypes.byref(IID_IAudioEndpointVolume), CLSCTX_ALL, None, ctypes.byref(vol)) != 0:
                return 0
            return vol.value or 0
        finally:
            _com_release(dev.value)

    def get_audio_state(self) -> dict:
        with self._audio_lock:
            hr_co = ole32.CoInitializeEx(None, COINIT_MULTITHREADED)
            need_uninit = hr_co in (0, 1)
            volume = 0
            speaker_muted = False
            mic_muted = False
            has_mic = False
            try:
                enum_ptr = self._create_enumerator()
                if enum_ptr:
                    try:
                        rvol = self._activate_endpoint_volume(enum_ptr, E_RENDER, E_CONSOLE)
                        if not rvol:
                            rvol = self._activate_endpoint_volume(enum_ptr, E_RENDER, E_MULTIMEDIA)
                        if rvol:
                            try:
                                scalar = ctypes.c_float(0.0)
                                if _com_vtable_fn(rvol, 9, HRESULT, ctypes.POINTER(ctypes.c_float))(rvol, ctypes.byref(scalar)) == 0:
                                    volume = max(0, min(100, int(round(scalar.value * 100.0))))
                                muted = wintypes.BOOL(0)
                                if _com_vtable_fn(rvol, 15, HRESULT, ctypes.POINTER(wintypes.BOOL))(rvol, ctypes.byref(muted)) == 0:
                                    speaker_muted = bool(muted.value)
                            finally:
                                _com_release(rvol)

                        cvol = self._activate_endpoint_volume(enum_ptr, E_CAPTURE, E_COMMUNICATIONS)
                        if not cvol:
                            cvol = self._activate_endpoint_volume(enum_ptr, E_CAPTURE, E_CONSOLE)
                        if cvol:
                            try:
                                has_mic = True
                                muted = wintypes.BOOL(0)
                                if _com_vtable_fn(cvol, 15, HRESULT, ctypes.POINTER(wintypes.BOOL))(cvol, ctypes.byref(muted)) == 0:
                                    mic_muted = bool(muted.value)
                            finally:
                                _com_release(cvol)
                    finally:
                        _com_release(enum_ptr)
            finally:
                if need_uninit:
                    ole32.CoUninitialize()

            return {
                "volume": volume,
                "speakerMuted": speaker_muted,
                "micMuted": mic_muted,
                "hasMic": has_mic,
            }

    def set_volume(self, level: int, unmute: bool | None = None) -> dict:
        clamped = max(0, min(100, int(level)))
        with self._audio_lock:
            hr_co = ole32.CoInitializeEx(None, COINIT_MULTITHREADED)
            need_uninit = hr_co in (0, 1)
            try:
                enum_ptr = self._create_enumerator()
                if enum_ptr:
                    try:
                        rvol = self._activate_endpoint_volume(enum_ptr, E_RENDER, E_CONSOLE)
                        if not rvol:
                            rvol = self._activate_endpoint_volume(enum_ptr, E_RENDER, E_MULTIMEDIA)
                        if rvol:
                            try:
                                ctx = GUID()
                                _com_vtable_fn(rvol, 7, HRESULT, ctypes.c_float, ctypes.POINTER(GUID))(
                                    rvol, float(clamped) / 100.0, ctypes.byref(ctx)
                                )
                                if unmute is True:
                                    _com_vtable_fn(rvol, 14, HRESULT, wintypes.BOOL, ctypes.POINTER(GUID))(
                                        rvol, False, ctypes.byref(ctx)
                                    )
                            finally:
                                _com_release(rvol)
                    finally:
                        _com_release(enum_ptr)
            finally:
                if need_uninit:
                    ole32.CoUninitialize()
        return self._refresh_and_emit_audio()

    def toggle_speaker_mute(self, explicit_mute: bool | None = None) -> dict:
        with self._audio_lock:
            hr_co = ole32.CoInitializeEx(None, COINIT_MULTITHREADED)
            need_uninit = hr_co in (0, 1)
            try:
                enum_ptr = self._create_enumerator()
                if enum_ptr:
                    try:
                        rvol = self._activate_endpoint_volume(enum_ptr, E_RENDER, E_CONSOLE)
                        if not rvol:
                            rvol = self._activate_endpoint_volume(enum_ptr, E_RENDER, E_MULTIMEDIA)
                        if rvol:
                            try:
                                if explicit_mute is not None:
                                    nxt = bool(explicit_mute)
                                else:
                                    cur = wintypes.BOOL(0)
                                    _com_vtable_fn(rvol, 15, HRESULT, ctypes.POINTER(wintypes.BOOL))(rvol, ctypes.byref(cur))
                                    nxt = not bool(cur.value)
                                ctx = GUID()
                                _com_vtable_fn(rvol, 14, HRESULT, wintypes.BOOL, ctypes.POINTER(GUID))(
                                    rvol, nxt, ctypes.byref(ctx)
                                )
                            finally:
                                _com_release(rvol)
                    finally:
                        _com_release(enum_ptr)
            finally:
                if need_uninit:
                    ole32.CoUninitialize()
        return self._refresh_and_emit_audio()

    def toggle_mic_mute(self, explicit_mute: bool | None = None) -> dict:
        with self._audio_lock:
            hr_co = ole32.CoInitializeEx(None, COINIT_MULTITHREADED)
            need_uninit = hr_co in (0, 1)
            try:
                enum_ptr = self._create_enumerator()
                if enum_ptr:
                    try:
                        cvol = self._activate_endpoint_volume(enum_ptr, E_CAPTURE, E_COMMUNICATIONS)
                        if not cvol:
                            cvol = self._activate_endpoint_volume(enum_ptr, E_CAPTURE, E_CONSOLE)
                        if cvol:
                            try:
                                if explicit_mute is not None:
                                    nxt = bool(explicit_mute)
                                else:
                                    cur = wintypes.BOOL(0)
                                    _com_vtable_fn(cvol, 15, HRESULT, ctypes.POINTER(wintypes.BOOL))(cvol, ctypes.byref(cur))
                                    nxt = not bool(cur.value)
                                ctx = GUID()
                                _com_vtable_fn(cvol, 14, HRESULT, wintypes.BOOL, ctypes.POINTER(GUID))(
                                    cvol, nxt, ctypes.byref(ctx)
                                )
                            finally:
                                _com_release(cvol)
                    finally:
                        _com_release(enum_ptr)
            finally:
                if need_uninit:
                    ole32.CoUninitialize()
        return self._refresh_and_emit_audio()

    def _refresh_and_emit_audio(self) -> dict:
        audio = self.get_audio_state()
        sig = self._audio_sig(audio)
        if sig != self._last_audio_sig:
            self._last_audio_sig = sig
            self._proto.write_event("audio-changed", audio)
        return audio

    @staticmethod
    def _audio_sig(a: dict) -> str:
        return f"{a['volume']}|{a['speakerMuted']}|{a['micMuted']}|{a['hasMic']}"

    def dispose(self) -> None:
        self._stop_event.set()
        self._smtc_req_q.put(None)


# ---------------------------------------------------------------------------
# Main Win32 Message Host & Stdin NDJSON Dispatcher
# ---------------------------------------------------------------------------

class BridgeHost:
    def __init__(self, cache_dir: str, ignore_pid: int) -> None:
        self._start_time = time.monotonic()
        self._proto = Protocol()
        self._cache_dir = cache_dir
        self._ignore_pid = ignore_pid
        self._shutting_down = threading.Event()

        self._invoke_q: queue.Queue = queue.Queue()
        self._hwnd = None
        self._wndproc = WNDPROC(self._wnd_proc)

        self._keyboard_hook = KeyboardHook(self._proto)
        self._outside_watcher = OutsidePointerWatcher(self._proto)
        self._window_manager = WindowManager(self._proto, ignore_pid)
        self._clipboard_watcher = ClipboardWatcher(
            self._proto, cache_dir, self._window_manager, self._keyboard_hook
        )
        self._media_audio = MediaAudioController(self._proto)

    def run(self) -> int:
        WindowManager.enable_per_monitor_dpi_awareness()
        os.makedirs(self._cache_dir, exist_ok=True)
        ole32.CoInitializeEx(None, COINIT_APARTMENTTHREADED)
        gdiplus_init()

        try:
            self._hwnd = self._create_message_window()
            hook_active = self._keyboard_hook.start()
            self._window_manager.start()
            clip_active = self._clipboard_watcher.start(self._hwnd)
            self._media_audio.start()

            self._proto.write_event(
                "ready",
                {
                    "pid": os.getpid(),
                    "hookActive": hook_active,
                    "clipboardActive": clip_active,
                    "smtcSupported": self._media_audio.smtc_supported,
                },
            )

            stdin_thread = threading.Thread(target=self._stdin_loop, name="NookBridgeStdin", daemon=True)
            stdin_thread.start()

            msg = MSG()
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                user32.TranslateMessage(ctypes.byref(msg))
                user32.DispatchMessageW(ctypes.byref(msg))
            return 0
        finally:
            self._cleanup()
            gdiplus_shutdown()
            ole32.CoUninitialize()

    def _create_message_window(self) -> int:
        hinst = kernel32.GetModuleHandleW(None)
        cls_name = f"NookBridgeHost_{os.getpid()}"
        wc = WNDCLASSEXW()
        wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
        wc.lpfnWndProc = self._wndproc
        wc.hInstance = hinst
        wc.lpszClassName = cls_name
        user32.RegisterClassExW(ctypes.byref(wc))

        hwnd = user32.CreateWindowExW(
            0, cls_name, "NookBridgeMessageWindow", 0, 0, 0, 0, 0, HWND_MESSAGE, None, hinst, None
        )
        if not hwnd:
            raise OSError(f"CreateWindowExW failed: {ctypes.get_last_error()}")
        return int(hwnd)

    def _wnd_proc(self, hwnd, msg, wparam, lparam) -> int:
        if msg == WM_CLIPBOARDUPDATE:
            self._clipboard_watcher.on_clipboard_update()
            return 0
        if msg == WM_TIMER and wparam == TIMER_CLIP_RETRY:
            self._clipboard_watcher.on_retry_timer()
            return 0
        if msg == WM_APP_INVOKE:
            self._drain_invoke_queue()
            return 0
        if msg == WM_APP_QUIT:
            user32.PostQuitMessage(0)
            return 0
        return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

    def _drain_invoke_queue(self) -> None:
        while True:
            try:
                fn, done, box = self._invoke_q.get_nowait()
            except queue.Empty:
                return
            try:
                box["result"] = fn()
            except Exception as ex:
                box["error"] = ex
            finally:
                done.set()

    def invoke_on_main(self, fn):
        if self._shutting_down.is_set() or not self._hwnd:
            return None
        done = threading.Event()
        box: dict = {}
        self._invoke_q.put((fn, done, box))
        user32.PostMessageW(self._hwnd, WM_APP_INVOKE, 0, 0)
        done.wait(5.0)
        if "error" in box:
            raise box["error"]
        return box.get("result")

    def request_exit(self) -> None:
        if self._shutting_down.is_set():
            return
        self._shutting_down.set()
        if self._hwnd:
            user32.PostMessageW(self._hwnd, WM_APP_QUIT, 0, 0)

    def _stdin_loop(self) -> None:
        raw_in = sys.stdin.buffer
        try:
            while not self._shutting_down.is_set():
                raw_line = raw_in.readline()
                if not raw_line:
                    # EOF: parent Electron process exited or crashed
                    break
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                self._process_command_line(line)
        except Exception as ex:
            if not self._shutting_down.is_set():
                Protocol.log_stderr(f"stdin loop error: {ex}")
        finally:
            self.request_exit()

    def _process_command_line(self, line: str) -> None:
        req_id = None
        cmd = ""
        try:
            msg = json.loads(line)
            if not isinstance(msg, dict):
                self._proto.write_response(None, None, False, error="Invalid JSON command")
                return
            req_id = msg.get("id")
            cmd = Protocol.get_cmd(msg)
            if not cmd:
                self._proto.write_response(req_id, None, False, error="Missing cmd field")
                return

            if cmd == "shutdown":
                self._proto.write_response(req_id, cmd, True, {"shuttingDown": True})
                self.request_exit()
                return

            if cmd == "ping":
                uptime_ms = int((time.monotonic() - self._start_time) * 1000)
                self._proto.write_response(
                    req_id, cmd, True, {"pong": True, "pid": os.getpid(), "uptimeMs": uptime_ms}
                )
                return

            if cmd == "set-hotkeys":
                hk = Protocol.get_dict(msg, "hotkeys") or msg
                toggle = Protocol.get_str(hk, "toggleChord", None) if Protocol.has_key(hk, "toggleChord") else None
                m1 = Protocol.get_str(hk, "mode1", None) if Protocol.has_key(hk, "mode1") else None
                m2 = Protocol.get_str(hk, "mode2", None) if Protocol.has_key(hk, "mode2") else None
                m3 = Protocol.get_str(hk, "mode3", None) if Protocol.has_key(hk, "mode3") else None
                m4 = Protocol.get_str(hk, "mode4", None) if Protocol.has_key(hk, "mode4") else None
                p1 = Protocol.get_str(hk, "paste1", None) if Protocol.has_key(hk, "paste1") else None
                p2 = Protocol.get_str(hk, "paste2", None) if Protocol.has_key(hk, "paste2") else None
                p3 = Protocol.get_str(hk, "paste3", None) if Protocol.has_key(hk, "paste3") else None
                pos_l = Protocol.get_str(hk, "positionLeft", None) if Protocol.has_key(hk, "positionLeft") else None
                pos_t = Protocol.get_str(hk, "positionTop", None) if Protocol.has_key(hk, "positionTop") else None
                pos_r = Protocol.get_str(hk, "positionRight", None) if Protocol.has_key(hk, "positionRight") else None
                paused = Protocol.get_bool(hk, "paused", False)
                summary = self._keyboard_hook.update_config(
                    toggle, m1, m2, m3, paused, p1, p2, p3, m4, pos_l, pos_t, pos_r
                )
                self._proto.write_response(req_id, cmd, True, summary)
                return

            if cmd == "get-media":
                self._proto.write_response(req_id, cmd, True, self._media_audio.get_media_state())
                return

            if cmd == "media-control":
                action = Protocol.get_str(msg, "action", "play-pause") or "play-pause"
                self._proto.write_response(req_id, cmd, True, self._media_audio.media_control(action))
                return

            if cmd == "get-audio":
                self._proto.write_response(req_id, cmd, True, self._media_audio.get_audio_state())
                return

            if cmd == "set-volume":
                vol = Protocol.get_int(msg, "volume", 50) if Protocol.has_key(msg, "volume") else Protocol.get_int(msg, "level", 50)
                unmute = Protocol.get_bool(msg, "unmute", False) if Protocol.has_key(msg, "unmute") else None
                self._proto.write_response(req_id, cmd, True, self._media_audio.set_volume(vol, unmute))
                return

            if cmd == "toggle-speaker-mute":
                explicit = Protocol.get_bool(msg, "muted", False) if Protocol.has_key(msg, "muted") else None
                self._proto.write_response(req_id, cmd, True, self._media_audio.toggle_speaker_mute(explicit))
                return

            if cmd == "toggle-mic-mute":
                explicit = Protocol.get_bool(msg, "muted", False) if Protocol.has_key(msg, "muted") else None
                self._proto.write_response(req_id, cmd, True, self._media_audio.toggle_mic_mute(explicit))
                return

            if cmd == "lock-screen":
                locked = self._window_manager.lock_screen()
                self._proto.write_response(req_id, cmd, True, {"locked": locked})
                return

            if cmd == "sample-pixel":
                x = Protocol.get_int(msg, "x", 0)
                y = Protocol.get_int(msg, "y", 0)
                self._proto.write_response(req_id, cmd, True, self._window_manager.sample_pixel(x, y))
                return

            if cmd == "launch-app":
                target = Protocol.get_str(msg, "target", "") or ""
                args = Protocol.get_str(msg, "args", "") or ""
                self._window_manager.launch_app(target, args)
                self._proto.write_response(req_id, cmd, True, {"launched": True, "target": target})
                return

            if cmd == "check-store-update":
                res = check_store_updates()
                self._proto.write_response(req_id, cmd, True, res)
                return

            if cmd == "list-windows":
                windows = self._window_manager.list_open_windows()
                self._proto.write_response(req_id, cmd, True, windows)
                return

            if cmd == "focus-window":
                hwnd_str = Protocol.get_str(msg, "hwnd", "") or ""
                focused = bool(self.invoke_on_main(lambda: self._window_manager.focus_window(hwnd_str)))
                self._proto.write_response(req_id, cmd, True, {"focused": focused, "hwnd": hwnd_str})
                return

            if cmd == "set-clipboard":
                res = self.invoke_on_main(lambda: self._clipboard_watcher.set_clipboard(msg))
                self._proto.write_response(req_id, cmd, True, res)
                return

            if cmd == "configure-overlay-window":
                res = self._window_manager.configure_overlay_window(msg, self._outside_watcher)
                self._proto.write_response(req_id, cmd, True, res)
                return

            if cmd == "set-overlay-hit-rect":
                res = self._window_manager.set_overlay_hit_rect(msg, self._outside_watcher)
                self._proto.write_response(req_id, cmd, True, res)
                return

            if cmd == "set-overlay-input-focus":
                res = self.invoke_on_main(lambda: self._window_manager.set_overlay_input_focus(msg))
                self._proto.write_response(req_id, cmd, True, res)
                return

            if cmd == "set-watch-outside-rect":
                active = Protocol.get_bool(msg, "active", False)
                if not active:
                    res = self.invoke_on_main(lambda: self._outside_watcher.configure_on_main(False))
                else:
                    left, top, right, bottom, scale, is_auto, pad_dip, hwnd = (
                        self._window_manager.resolve_watch_rect(msg)
                    )
                    res = self.invoke_on_main(
                        lambda: self._outside_watcher.configure_on_main(
                            True,
                            left=left,
                            top=top,
                            right=right,
                            bottom=bottom,
                            scale=scale,
                            auto_from_overlay=is_auto,
                            auto_padding_dip=pad_dip,
                            auto_hwnd=hwnd,
                        )
                    )
                self._proto.write_response(req_id, cmd, True, res)
                return

            self._proto.write_response(req_id, cmd, False, error=f"Unknown command: {cmd}")
        except Exception as ex:
            self._proto.write_response(req_id, cmd or None, False, error=str(ex))

    def _cleanup(self) -> None:
        try:
            self._media_audio.dispose()
        except Exception:
            pass
        try:
            self._clipboard_watcher.dispose()
        except Exception:
            pass
        try:
            self._window_manager.dispose()
        except Exception:
            pass
        try:
            self._outside_watcher.dispose()
        except Exception:
            pass
        try:
            self._keyboard_hook.dispose()
        except Exception:
            pass
        if self._hwnd:
            try:
                user32.DestroyWindow(self._hwnd)
            except Exception:
                pass
            self._hwnd = None


def check_store_updates() -> dict:
    """Detect MSIX package identity cleanly; unpackaged Python runs return packaged=False."""
    ERROR_SUCCESS = 0
    ERROR_INSUFFICIENT_BUFFER = 122
    APPMODEL_ERROR_NO_PACKAGE = 15700

    try:
        fn = getattr(kernel32, "GetCurrentPackageFullName", None)
        if fn is None:
            return {
                "packaged": False,
                "updateAvailable": False,
                "mandatory": False,
                "updateCount": 0,
            }

        length = wintypes.UINT(0)
        rc = int(fn(ctypes.byref(length), None))
        if rc == APPMODEL_ERROR_NO_PACKAGE:
            return {
                "packaged": False,
                "updateAvailable": False,
                "mandatory": False,
                "updateCount": 0,
            }

        package_version = None
        if rc == ERROR_INSUFFICIENT_BUFFER and length.value > 0:
            buf = ctypes.create_unicode_buffer(length.value)
            rc = int(fn(ctypes.byref(length), buf))
            if rc == APPMODEL_ERROR_NO_PACKAGE:
                return {
                    "packaged": False,
                    "updateAvailable": False,
                    "mandatory": False,
                    "updateCount": 0,
                }
            if rc == ERROR_SUCCESS and buf.value:
                parts = buf.value.split("_")
                if len(parts) >= 2 and parts[1]:
                    package_version = parts[1]

        if rc == ERROR_SUCCESS:
            result = {
                "packaged": True,
                "updateAvailable": False,
                "mandatory": False,
                "updateCount": 0,
            }
            if package_version:
                result["packageVersion"] = package_version
            return result

        return {
            "packaged": False,
            "updateAvailable": False,
            "mandatory": False,
            "updateCount": 0,
        }
    except Exception as ex:
        return {
            "packaged": False,
            "updateAvailable": False,
            "mandatory": False,
            "updateCount": 0,
            "error": str(ex),
        }


def main() -> int:
    parser = argparse.ArgumentParser(description="Nook Native Windows Bridge")
    parser.add_argument(
        "--cache-dir",
        default=os.path.join(os.environ.get("TEMP", "."), "nook-clipboard-cache"),
        help="Directory for cached clipboard images and thumbnails",
    )
    parser.add_argument("--ignore-pid", type=int, default=0, help="PID to ignore in window tracking")
    args = parser.parse_args()

    host = BridgeHost(cache_dir=args.cache_dir, ignore_pid=args.ignore_pid)
    return host.run()


if __name__ == "__main__":
    sys.exit(main())
