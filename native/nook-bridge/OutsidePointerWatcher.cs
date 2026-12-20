using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

namespace NookBridge
{
    internal sealed class OutsidePointerWatcher : IDisposable
    {
        private const int WH_MOUSE_LL = 14;
        private const int WM_LBUTTONDOWN = 0x0201;
        private const int WM_RBUTTONDOWN = 0x0204;

        private const uint MI_WP_SIGNATURE = 0xFF515700u;
        private const uint MI_WP_SIGNATURE_MASK = 0xFFFFFF00u;

        private delegate IntPtr LowLevelMouseProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int x;
            public int y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSLLHOOKSTRUCT
        {
            public POINT pt;
            public uint mouseData;
            public uint flags;
            public uint time;
            public UIntPtr dwExtraInfo;
        }

        private sealed class WatchSnapshot
        {
            public readonly bool Active;
            public readonly int Left;
            public readonly int Top;
            public readonly int Right;
            public readonly int Bottom;
            public readonly double Scale;

            public WatchSnapshot(bool active, int left, int top, int right, int bottom, double scale)
            {
                Active = active;
                Left = left;
                Top = top;
                Right = right;
                Bottom = bottom;
                Scale = scale > 0.0 ? scale : 1.0;
            }
        }

        private sealed class PointerDownPayload
        {
            public int X;
            public int Y;
            public int PhysX;
            public int PhysY;
            public string Button;
            public bool IsTouch;
        }

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelMouseProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        private IntPtr _hookHandle = IntPtr.Zero;
        private readonly LowLevelMouseProc _proc;
        private volatile WatchSnapshot _snapshot = new WatchSnapshot(false, 0, 0, 0, 0, 1.0);

        private readonly object _metaLock = new object();
        private bool _autoFromOverlay;
        private double _autoPaddingDip;
        private IntPtr _autoHwnd = IntPtr.Zero;

        public OutsidePointerWatcher()
        {
            _proc = new LowLevelMouseProc(HookCallback);
        }

        public Dictionary<string, object> ConfigureOnSta(
            bool active,
            int left,
            int top,
            int right,
            int bottom,
            double scale,
            bool autoFromOverlay,
            double autoPaddingDip,
            IntPtr autoHwnd)
        {
            if (!active)
            {
                _snapshot = new WatchSnapshot(false, 0, 0, 0, 0, 1.0);
                lock (_metaLock)
                {
                    _autoFromOverlay = false;
                    _autoPaddingDip = 0.0;
                    _autoHwnd = IntPtr.Zero;
                }
                if (_hookHandle != IntPtr.Zero)
                {
                    UnhookWindowsHookEx(_hookHandle);
                    _hookHandle = IntPtr.Zero;
                }

                Dictionary<string, object> offResult = new Dictionary<string, object>();
                offResult["active"] = false;
                offResult["hookActive"] = false;
                offResult["physRect"] = null;
                return offResult;
            }

            lock (_metaLock)
            {
                _autoFromOverlay = autoFromOverlay;
                _autoPaddingDip = autoPaddingDip;
                _autoHwnd = autoHwnd;
            }
            _snapshot = new WatchSnapshot(true, left, top, right, bottom, scale);

            if (_hookHandle == IntPtr.Zero)
            {
                IntPtr hMod = GetModuleHandle(null);
                _hookHandle = SetWindowsHookEx(WH_MOUSE_LL, _proc, hMod, 0);
                if (_hookHandle == IntPtr.Zero)
                {
                    int err = Marshal.GetLastWin32Error();
                    Protocol.LogStderr("SetWindowsHookEx(WH_MOUSE_LL) failed with Win32 error " + err);
                }
            }

            Dictionary<string, object> rectDict = new Dictionary<string, object>();
            rectDict["x"] = left;
            rectDict["y"] = top;
            rectDict["width"] = Math.Max(0, right - left);
            rectDict["height"] = Math.Max(0, bottom - top);

            Dictionary<string, object> onResult = new Dictionary<string, object>();
            onResult["active"] = true;
            onResult["hookActive"] = (_hookHandle != IntPtr.Zero);
            onResult["physRect"] = rectDict;
            return onResult;
        }

        public void UpdateBoundsOnly(int left, int top, int right, int bottom, double scale)
        {
            WatchSnapshot cur = _snapshot;
            if (cur == null || !cur.Active)
            {
                return;
            }
            _snapshot = new WatchSnapshot(true, left, top, right, bottom, scale);
        }

        public bool ShouldAutoRefresh(IntPtr hwnd, out double paddingDip)
        {
            WatchSnapshot cur = _snapshot;
            if (cur == null || !cur.Active)
            {
                paddingDip = 0.0;
                return false;
            }
            lock (_metaLock)
            {
                if (_autoFromOverlay && (_autoHwnd == IntPtr.Zero || _autoHwnd == hwnd))
                {
                    paddingDip = _autoPaddingDip;
                    return true;
                }
            }
            paddingDip = 0.0;
            return false;
        }

        private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                int msg = wParam.ToInt32();
                if (msg == WM_LBUTTONDOWN || msg == WM_RBUTTONDOWN)
                {
                    try
                    {
                        WatchSnapshot snap = _snapshot;
                        if (snap != null && snap.Active)
                        {
                            MSLLHOOKSTRUCT info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                            int px = info.pt.x;
                            int py = info.pt.y;
                            bool inside = (px >= snap.Left && px < snap.Right && py >= snap.Top && py < snap.Bottom);
                            if (!inside)
                            {
                                uint extra = unchecked((uint)info.dwExtraInfo.ToUInt64());
                                bool isTouch = (extra & MI_WP_SIGNATURE_MASK) == MI_WP_SIGNATURE;
                                double inv = 1.0 / snap.Scale;

                                PointerDownPayload payload = new PointerDownPayload();
                                payload.X = (int)Math.Round(px * inv);
                                payload.Y = (int)Math.Round(py * inv);
                                payload.PhysX = px;
                                payload.PhysY = py;
                                payload.Button = (msg == WM_RBUTTONDOWN) ? "right" : "left";
                                payload.IsTouch = isTouch;

                                ThreadPool.QueueUserWorkItem(EmitPointerDownAsync, payload);
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Protocol.LogStderr("OutsidePointerWatcher callback error: " + ex.Message);
                    }
                }
            }

            // Passive observer: NEVER block mouse or touch input!
            return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        private static void EmitPointerDownAsync(object state)
        {
            PointerDownPayload payload = state as PointerDownPayload;
            if (payload == null)
            {
                return;
            }
            Dictionary<string, object> fields = new Dictionary<string, object>();
            fields["x"] = payload.X;
            fields["y"] = payload.Y;
            fields["physX"] = payload.PhysX;
            fields["physY"] = payload.PhysY;
            fields["button"] = payload.Button;
            fields["isTouch"] = payload.IsTouch;
            Protocol.WriteEvent("outside-pointer-down", fields);
        }

        public void Dispose()
        {
            _snapshot = new WatchSnapshot(false, 0, 0, 0, 0, 1.0);
            if (_hookHandle != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookHandle);
                _hookHandle = IntPtr.Zero;
            }
        }
    }
}
