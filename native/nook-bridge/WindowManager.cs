using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace NookBridge
{
    internal sealed class WindowManager : IDisposable
    {
        private const uint EVENT_SYSTEM_FOREGROUND = 0x0003;
        private const uint WINEVENT_OUTOFCONTEXT = 0x0000;
        private const uint WINEVENT_SKIPOWNPROCESS = 0x0002;

        private const int GWL_STYLE = -16;
        private const int GWL_EXSTYLE = -20;
        private const uint WS_POPUP = 0x80000000u;
        private const uint WS_VISIBLE = 0x10000000u;
        private const uint WS_CLIPSIBLINGS = 0x04000000u;
        private const uint WS_CAPTION = 0x00C00000u;
        private const uint WS_THICKFRAME = 0x00040000u;
        private const uint WS_BORDER = 0x00800000u;
        private const uint WS_DLGFRAME = 0x00400000u;
        private const uint WS_SYSMENU = 0x00080000u;
        private const uint WS_MINIMIZEBOX = 0x00020000u;
        private const uint WS_MAXIMIZEBOX = 0x00010000u;
        private const uint OVERLAY_STRIP_STYLE =
            WS_CAPTION | WS_THICKFRAME | WS_BORDER | WS_DLGFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;

        private const uint WS_EX_TOPMOST = 0x00000008u;
        private const uint WS_EX_TRANSPARENT = 0x00000020u;
        private const long WS_EX_TOOLWINDOW = 0x00000080L;
        private const long WS_EX_APPWINDOW = 0x00040000L;
        private const long WS_EX_NOACTIVATE = 0x08000000L;

        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        private const uint SWP_NOSIZE = 0x0001u;
        private const uint SWP_NOMOVE = 0x0002u;
        private const uint SWP_NOACTIVATE = 0x0010u;
        private const uint SWP_FRAMECHANGED = 0x0020u;

        private const int RGN_OR = 2;

        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWA_BORDER_COLOR = 34;
        private const uint DWMWCP_DONOTROUND = 1u;
        private const uint DWMWA_COLOR_NONE = 0xFFFFFFFEu;

        private const uint GW_OWNER = 4;
        private const int SW_SHOW = 5;
        private const int SW_SHOWNA = 8;
        private const int SW_RESTORE = 9;

        private const uint WM_GETICON = 0x007F;
        private const int ICON_SMALL = 0;
        private const int ICON_BIG = 1;
        private const int ICON_SMALL2 = 2;
        private const uint SMTO_ABORTIFHUNG = 0x0002;

        private const int GCLP_HICON = -14;
        private const int GCLP_HICONSM = -34;

        private const int DWMWA_CLOAKED = 14;
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        private const uint CLR_INVALID = 0xFFFFFFFF;
        private const uint ASFW_ANY = 0xFFFFFFFF;

        private static readonly IntPtr DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = new IntPtr(-4);

        private delegate void WinEventDelegate(
            IntPtr hWinEventHook,
            uint eventType,
            IntPtr hwnd,
            int idObject,
            int idChild,
            uint dwEventThread,
            uint dwmsEventTime);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern IntPtr SetWinEventHook(
            uint eventMin,
            uint eventMax,
            IntPtr hmodWinEventProc,
            WinEventDelegate lpfnWinEventProc,
            uint idProcess,
            uint idThread,
            uint dwFlags);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UnhookWinEvent(IntPtr hWinEventHook);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindowEnabled(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool EnableWindow(IntPtr hWnd, [MarshalAs(UnmanagedType.Bool)] bool bEnable);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetFocus(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, [MarshalAs(UnmanagedType.Bool)] bool fAttach);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool AllowSetForegroundWindow(uint dwProcessId);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool LockWorkStation();

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        private sealed class OverlayPhysRegion
        {
            public int X;
            public int Y;
            public int Width;
            public int Height;
            public int Radius;
            public string FlatEdge;
        }

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        private static extern IntPtr GetWindowLong32(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
        private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
        private static extern IntPtr SetWindowLong32(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetWindowText(IntPtr hWnd, string lpString);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, [MarshalAs(UnmanagedType.Bool)] bool bRedraw);

        [DllImport("user32.dll")]
        private static extern uint GetDpiForWindow(IntPtr hwnd);

        [DllImport("user32.dll")]
        private static extern uint GetDpiForSystem();

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRoundRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect, int nWidthEllipse, int nHeightEllipse);

        [DllImport("gdi32.dll")]
        private static extern int CombineRgn(IntPtr hrgnDest, IntPtr hrgnSrc1, IntPtr hrgnSrc2, int fnCombineMode);

        [DllImport("gdi32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool DeleteObject(IntPtr hObject);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref uint pvAttribute, int cbAttribute);

        [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")]
        private static extern IntPtr GetClassLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "GetClassLongW")]
        private static extern IntPtr GetClassLong32(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr SendMessageTimeout(
            IntPtr hWnd,
            uint msg,
            IntPtr wParam,
            IntPtr lParam,
            uint fuFlags,
            uint uTimeout,
            out IntPtr lpdwResult);

        [DllImport("user32.dll")]
        private static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern uint GetPixel(IntPtr hdc, int nXPos, int nYPos);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint processAccess, [MarshalAs(UnmanagedType.Bool)] bool bInheritHandle, uint processId);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetProcessDPIAware();

        private readonly uint _selfPid;
        private readonly uint _ignorePid;
        private readonly WinEventDelegate _winEventProc;
        private IntPtr _winEventHook = IntPtr.Zero;
        private long _lastExternalHwnd;

        private readonly object _iconCacheLock = new object();
        private readonly Dictionary<string, string> _iconCache = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        private readonly object _overlayLock = new object();
        private IntPtr _overlayHwnd = IntPtr.Zero;
        private OverlayPhysRegion _overlayPhysRegion;

        public IntPtr LastExternalHwnd
        {
            get { return new IntPtr(Interlocked.Read(ref _lastExternalHwnd)); }
        }

        public WindowManager(int ignorePid)
        {
            _selfPid = (uint)Process.GetCurrentProcess().Id;
            _ignorePid = ignorePid > 0 ? (uint)ignorePid : 0u;
            _winEventProc = new WinEventDelegate(OnForegroundEvent);
        }

        public static void EnablePerMonitorDpiAwareness()
        {
            try
            {
                if (!SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2))
                {
                    SetProcessDPIAware();
                }
            }
            catch
            {
                try
                {
                    SetProcessDPIAware();
                }
                catch
                {
                    // Ignore on older OS
                }
            }
        }

        public void Start()
        {
            // Seed initial foreground window
            IntPtr initialFg = GetForegroundWindow();
            if (IsTrackableExternalWindow(initialFg))
            {
                Interlocked.Exchange(ref _lastExternalHwnd, initialFg.ToInt64());
            }

            _winEventHook = SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                IntPtr.Zero,
                _winEventProc,
                0,
                0,
                WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
        }

        private void OnForegroundEvent(
            IntPtr hWinEventHook,
            uint eventType,
            IntPtr hwnd,
            int idObject,
            int idChild,
            uint dwEventThread,
            uint dwmsEventTime)
        {
            try
            {
                if (!IsTrackableExternalWindow(hwnd))
                {
                    return;
                }

                Interlocked.Exchange(ref _lastExternalHwnd, hwnd.ToInt64());

                string title = GetWindowTitle(hwnd);
                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                string exePath = GetProcessExePath(pid);
                string processName = GetProcessDisplayName(pid, exePath);

                Dictionary<string, object> fields = new Dictionary<string, object>();
                fields["hwnd"] = hwnd.ToInt64().ToString();
                fields["title"] = title;
                fields["processName"] = processName;
                fields["exePath"] = exePath;
                Protocol.WriteEvent("foreground-changed", fields);
            }
            catch (Exception ex)
            {
                Protocol.LogStderr("OnForegroundEvent error: " + ex.Message);
            }
        }

        private bool IsTrackableExternalWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd) || !IsWindowVisible(hwnd))
            {
                return false;
            }

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if (pid == 0 || pid == _selfPid || (_ignorePid > 0 && pid == _ignorePid))
            {
                return false;
            }

            long exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
            if ((exStyle & WS_EX_NOACTIVATE) != 0)
            {
                return false;
            }
            if ((exStyle & WS_EX_TOOLWINDOW) != 0 && (exStyle & WS_EX_APPWINDOW) == 0)
            {
                return false;
            }

            string cls = GetWindowClassName(hwnd);
            if (IsShellSystemClass(cls))
            {
                return false;
            }

            string title = GetWindowTitle(hwnd);
            if (string.IsNullOrWhiteSpace(title) || IsIgnoredTitle(title))
            {
                return false;
            }

            return true;
        }

        private static bool IsShellSystemClass(string cls)
        {
            if (string.IsNullOrEmpty(cls)) return false;
            return cls == "Shell_TrayWnd"
                || cls == "Shell_SecondaryTrayWnd"
                || cls == "NotifyIconOverflowWindow"
                || cls == "Progman"
                || cls == "WorkerW"
                || cls == "Windows.UI.Core.CoreWindow"
                || cls == "ForegroundStaging"
                || cls == "MultitaskingViewFrame";
        }

        private static bool IsIgnoredTitle(string title)
        {
            return title == "Program Manager"
                || title == "Windows Input Experience"
                || title == "Microsoft Text Input Application"
                || title == "Nook Notch"
                || title == "Nook Capture";
        }

        public List<Dictionary<string, object>> ListOpenWindows()
        {
            List<Dictionary<string, object>> results = new List<Dictionary<string, object>>();

            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (results.Count >= 16)
                {
                    return false;
                }

                try
                {
                    if (!IsWindowVisible(hwnd))
                    {
                        return true;
                    }

                    int cloaked = 0;
                    if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                    {
                        return true;
                    }

                    long exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
                    if ((exStyle & WS_EX_NOACTIVATE) != 0)
                    {
                        return true;
                    }
                    if ((exStyle & WS_EX_TOOLWINDOW) != 0 && (exStyle & WS_EX_APPWINDOW) == 0)
                    {
                        return true;
                    }
                    if (GetWindow(hwnd, GW_OWNER) != IntPtr.Zero && (exStyle & WS_EX_APPWINDOW) == 0)
                    {
                        return true;
                    }

                    string title = GetWindowTitle(hwnd);
                    if (string.IsNullOrWhiteSpace(title) || IsIgnoredTitle(title))
                    {
                        return true;
                    }

                    uint pid;
                    GetWindowThreadProcessId(hwnd, out pid);
                    if (pid == 0 || pid == _selfPid || (_ignorePid > 0 && pid == _ignorePid))
                    {
                        return true;
                    }

                    string cls = GetWindowClassName(hwnd);
                    if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd")
                    {
                        return true;
                    }

                    uint effectivePid = ResolveEffectivePid(hwnd, pid);
                    if (effectivePid == _selfPid || (_ignorePid > 0 && effectivePid == _ignorePid))
                    {
                        return true;
                    }

                    string exePath = GetProcessExePath(effectivePid);
                    string processName = GetProcessDisplayName(effectivePid, exePath);
                    string iconDataUrl = GetWindowIconDataUrl(hwnd, exePath);

                    Dictionary<string, object> item = new Dictionary<string, object>();
                    item["hwnd"] = hwnd.ToInt64().ToString();
                    item["title"] = title;
                    item["processName"] = processName;
                    item["exePath"] = exePath;
                    if (!string.IsNullOrEmpty(iconDataUrl))
                    {
                        item["iconDataUrl"] = iconDataUrl;
                    }
                    results.Add(item);
                }
                catch
                {
                    // Skip problematic window gracefully
                }

                return true;
            }, IntPtr.Zero);

            return results;
        }

        private uint ResolveEffectivePid(IntPtr hwnd, uint pid)
        {
            string exePath = GetProcessExePath(pid);
            if (!string.IsNullOrEmpty(exePath) &&
                string.Equals(Path.GetFileName(exePath), "ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase))
            {
                uint childPid = pid;
                EnumChildWindows(hwnd, delegate(IntPtr child, IntPtr lParam)
                {
                    uint cPid;
                    GetWindowThreadProcessId(child, out cPid);
                    if (cPid != 0 && cPid != pid)
                    {
                        childPid = cPid;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
                return childPid;
            }
            return pid;
        }

        public bool FocusWindow(string hwndStr)
        {
            if (string.IsNullOrWhiteSpace(hwndStr))
            {
                return false;
            }
            long raw;
            if (!long.TryParse(hwndStr.Trim(), out raw) || raw == 0)
            {
                return false;
            }
            return FocusWindowHandle(new IntPtr(raw));
        }

        public bool HasValidExternalForegroundWindow()
        {
            IntPtr fg = GetForegroundWindow();
            if (fg == IntPtr.Zero || !IsWindow(fg) || !IsWindowVisible(fg) || IsIconic(fg))
            {
                return false;
            }

            uint pid;
            GetWindowThreadProcessId(fg, out pid);
            if (pid == 0 || pid == _selfPid || (_ignorePid > 0 && pid == _ignorePid))
            {
                return false;
            }

            uint effPid = ResolveEffectivePid(fg, pid);
            if (effPid == _selfPid || (_ignorePid > 0 && effPid == _ignorePid))
            {
                return false;
            }

            long exStyle = GetWindowLongPtr(fg, GWL_EXSTYLE).ToInt64();
            if ((exStyle & WS_EX_NOACTIVATE) != 0)
            {
                return false;
            }

            string cls = GetWindowClassName(fg);
            if (cls == "Shell_TrayWnd"
                || cls == "Shell_SecondaryTrayWnd"
                || cls == "NotifyIconOverflowWindow"
                || cls == "Progman"
                || cls == "WorkerW"
                || cls == "ForegroundStaging"
                || cls == "MultitaskingViewFrame")
            {
                return false;
            }

            string title = GetWindowTitle(fg);
            if (!string.IsNullOrEmpty(title) && IsIgnoredTitle(title))
            {
                return false;
            }

            return true;
        }

        public bool RestoreLastForegroundWindow()
        {
            IntPtr target = LastExternalHwnd;
            if (target == IntPtr.Zero || !IsWindow(target))
            {
                return false;
            }
            return FocusWindowHandle(target);
        }

        public bool FocusWindowHandle(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return false;
            }

            if (IsIconic(hwnd))
            {
                ShowWindow(hwnd, SW_RESTORE);
            }

            uint curTid = GetCurrentThreadId();
            IntPtr fgHwnd = GetForegroundWindow();
            uint unusedPid;
            uint fgTid = fgHwnd != IntPtr.Zero ? GetWindowThreadProcessId(fgHwnd, out unusedPid) : 0u;
            uint targetTid = GetWindowThreadProcessId(hwnd, out unusedPid);

            bool attachedFg = false;
            bool attachedTarget = false;

            try
            {
                AllowSetForegroundWindow(ASFW_ANY);

                if (fgTid != 0 && fgTid != curTid)
                {
                    attachedFg = AttachThreadInput(curTid, fgTid, true);
                }
                if (targetTid != 0 && targetTid != curTid && targetTid != fgTid)
                {
                    attachedTarget = AttachThreadInput(curTid, targetTid, true);
                }

                BringWindowToTop(hwnd);
                bool ok = SetForegroundWindow(hwnd);
                if (!ok)
                {
                    ShowWindow(hwnd, SW_SHOW);
                    ok = SetForegroundWindow(hwnd);
                }
                return ok || GetForegroundWindow() == hwnd;
            }
            finally
            {
                if (attachedTarget)
                {
                    AttachThreadInput(curTid, targetTid, false);
                }
                if (attachedFg)
                {
                    AttachThreadInput(curTid, fgTid, false);
                }
            }
        }

        public bool LockScreen()
        {
            return LockWorkStation();
        }

        public Dictionary<string, object> SamplePixel(int x, int y)
        {
            int r = 0;
            int g = 0;
            int b = 0;
            bool sampled = false;

            IntPtr hdc = GetDC(IntPtr.Zero);
            if (hdc != IntPtr.Zero)
            {
                try
                {
                    uint pixel = GetPixel(hdc, x, y);
                    if (pixel != CLR_INVALID)
                    {
                        r = (int)(pixel & 0xFF);
                        g = (int)((pixel >> 8) & 0xFF);
                        b = (int)((pixel >> 16) & 0xFF);
                        sampled = true;
                    }
                }
                finally
                {
                    ReleaseDC(IntPtr.Zero, hdc);
                }
            }

            if (!sampled)
            {
                using (Bitmap bmp = new Bitmap(1, 1, PixelFormat.Format32bppArgb))
                {
                    using (Graphics gr = Graphics.FromImage(bmp))
                    {
                        gr.CopyFromScreen(x, y, 0, 0, new Size(1, 1), CopyPixelOperation.SourceCopy);
                    }
                    Color c = bmp.GetPixel(0, 0);
                    r = c.R;
                    g = c.G;
                    b = c.B;
                }
            }

            string hex = string.Format("#{0:X2}{1:X2}{2:X2}", r, g, b);
            Dictionary<string, object> result = new Dictionary<string, object>();
            result["hex"] = hex;
            result["r"] = r;
            result["g"] = g;
            result["b"] = b;
            result["x"] = x;
            result["y"] = y;
            return result;
        }

        public void LaunchApp(string target, string arguments)
        {
            if (string.IsNullOrWhiteSpace(target))
            {
                throw new ArgumentException("target is required");
            }

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = target.Trim();
            psi.UseShellExecute = true;
            if (!string.IsNullOrWhiteSpace(arguments))
            {
                psi.Arguments = arguments;
            }
            Process.Start(psi);
        }

        private string GetWindowIconDataUrl(IntPtr hwnd, string exePath)
        {
            string cacheKey = !string.IsNullOrEmpty(exePath) ? exePath : ("hwnd:" + hwnd.ToInt64().ToString());
            lock (_iconCacheLock)
            {
                string cached;
                if (_iconCache.TryGetValue(cacheKey, out cached))
                {
                    return cached;
                }
            }

            string dataUrl = null;
            IntPtr hIcon = QueryWindowHIcon(hwnd);
            if (hIcon != IntPtr.Zero)
            {
                dataUrl = RenderIconHandleToPngDataUrl(hIcon);
            }

            if (string.IsNullOrEmpty(dataUrl) && !string.IsNullOrEmpty(exePath) && File.Exists(exePath))
            {
                try
                {
                    using (Icon assoc = Icon.ExtractAssociatedIcon(exePath))
                    {
                        if (assoc != null)
                        {
                            dataUrl = RenderManagedIconToPngDataUrl(assoc);
                        }
                    }
                }
                catch
                {
                    // Ignore icon extraction errors
                }
            }

            if (!string.IsNullOrEmpty(dataUrl))
            {
                lock (_iconCacheLock)
                {
                    if (_iconCache.Count > 256)
                    {
                        _iconCache.Clear();
                    }
                    _iconCache[cacheKey] = dataUrl;
                }
            }

            return dataUrl;
        }

        private static IntPtr QueryWindowHIcon(IntPtr hwnd)
        {
            IntPtr hIcon = IntPtr.Zero;

            if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_BIG), IntPtr.Zero, SMTO_ABORTIFHUNG, 100, out hIcon) != IntPtr.Zero && hIcon != IntPtr.Zero)
            {
                return hIcon;
            }
            if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL2), IntPtr.Zero, SMTO_ABORTIFHUNG, 100, out hIcon) != IntPtr.Zero && hIcon != IntPtr.Zero)
            {
                return hIcon;
            }
            if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL), IntPtr.Zero, SMTO_ABORTIFHUNG, 100, out hIcon) != IntPtr.Zero && hIcon != IntPtr.Zero)
            {
                return hIcon;
            }

            hIcon = GetClassLongPtr(hwnd, GCLP_HICON);
            if (hIcon != IntPtr.Zero)
            {
                return hIcon;
            }

            return GetClassLongPtr(hwnd, GCLP_HICONSM);
        }

        private static string RenderIconHandleToPngDataUrl(IntPtr hIcon)
        {
            try
            {
                using (Icon icon = Icon.FromHandle(hIcon))
                {
                    return RenderManagedIconToPngDataUrl(icon);
                }
            }
            catch
            {
                return null;
            }
        }

        private static string RenderManagedIconToPngDataUrl(Icon icon)
        {
            try
            {
                using (Bitmap bmp = new Bitmap(32, 32, PixelFormat.Format32bppArgb))
                {
                    using (Graphics g = Graphics.FromImage(bmp))
                    {
                        g.Clear(Color.Transparent);
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.SmoothingMode = SmoothingMode.HighQuality;
                        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        g.DrawIcon(icon, new Rectangle(0, 0, 32, 32));
                    }
                    using (MemoryStream ms = new MemoryStream())
                    {
                        bmp.Save(ms, ImageFormat.Png);
                        return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
                    }
                }
            }
            catch
            {
                return null;
            }
        }

        private static string GetWindowTitle(IntPtr hwnd)
        {
            int len = GetWindowTextLength(hwnd);
            if (len <= 0) return string.Empty;
            StringBuilder sb = new StringBuilder(len + 1);
            GetWindowText(hwnd, sb, sb.Capacity);
            return sb.ToString().Trim();
        }

        private static string GetWindowClassName(IntPtr hwnd)
        {
            StringBuilder sb = new StringBuilder(256);
            int len = GetClassName(hwnd, sb, sb.Capacity);
            return len > 0 ? sb.ToString() : string.Empty;
        }

        private static string GetProcessExePath(uint pid)
        {
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero)
            {
                return string.Empty;
            }
            try
            {
                StringBuilder sb = new StringBuilder(1024);
                int size = sb.Capacity;
                if (QueryFullProcessImageName(hProc, 0, sb, ref size))
                {
                    return sb.ToString();
                }
                return string.Empty;
            }
            finally
            {
                CloseHandle(hProc);
            }
        }

        private static string GetProcessDisplayName(uint pid, string exePath)
        {
            if (!string.IsNullOrEmpty(exePath))
            {
                return Path.GetFileNameWithoutExtension(exePath);
            }
            try
            {
                using (Process p = Process.GetProcessById((int)pid))
                {
                    return p.ProcessName;
                }
            }
            catch
            {
                return string.Empty;
            }
        }

        private static IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex)
        {
            if (IntPtr.Size == 8)
            {
                return GetWindowLongPtr64(hWnd, nIndex);
            }
            return GetWindowLong32(hWnd, nIndex);
        }

        private static IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, uint value)
        {
            if (IntPtr.Size == 8)
            {
                return SetWindowLongPtr64(hWnd, nIndex, new IntPtr((long)value));
            }
            return SetWindowLong32(hWnd, nIndex, new IntPtr(unchecked((int)value)));
        }

        private static IntPtr ParseHwnd(string hwndStr)
        {
            if (string.IsNullOrWhiteSpace(hwndStr))
            {
                return IntPtr.Zero;
            }
            string s = hwndStr.Trim();
            long raw;
            if (s.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            {
                if (long.TryParse(s.Substring(2), System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out raw) && raw != 0)
                {
                    return new IntPtr(raw);
                }
                return IntPtr.Zero;
            }
            if (long.TryParse(s, out raw) && raw != 0)
            {
                return new IntPtr(raw);
            }
            return IntPtr.Zero;
        }

        private static int GetWindowDpiSafe(IntPtr hwnd)
        {
            try
            {
                if (hwnd != IntPtr.Zero)
                {
                    uint dpi = GetDpiForWindow(hwnd);
                    if (dpi > 0) return (int)dpi;
                }
            }
            catch
            {
                // Fall back to system DPI
            }
            try
            {
                uint sysDpi = GetDpiForSystem();
                if (sysDpi > 0) return (int)sysDpi;
            }
            catch
            {
                // Older OS fallback
            }
            return 96;
        }

        private static string NormalizeFlatEdge(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw))
            {
                return null;
            }
            string normalized = raw.Trim().ToLowerInvariant();
            if (normalized == "top" || normalized == "left" || normalized == "right" || normalized == "none")
            {
                return normalized;
            }
            return null;
        }

        private static string ResolveFlatEdge(Dictionary<string, object> region, Dictionary<string, object> outerMsg, int ry)
        {
            string rawFlatEdge = null;
            if (region != null && Protocol.HasKey(region, "flatEdge"))
            {
                rawFlatEdge = Protocol.GetString(region, "flatEdge", null);
            }
            else if (outerMsg != null && Protocol.HasKey(outerMsg, "flatEdge"))
            {
                rawFlatEdge = Protocol.GetString(outerMsg, "flatEdge", null);
            }

            string normalized = NormalizeFlatEdge(rawFlatEdge);
            if (normalized != null)
            {
                return normalized;
            }

            bool defaultTopFlat = (ry == 0);
            bool topFlat;
            if (region != null && Protocol.HasKey(region, "topFlat"))
            {
                topFlat = Protocol.GetBool(region, "topFlat", defaultTopFlat);
            }
            else if (outerMsg != null && Protocol.HasKey(outerMsg, "topFlat"))
            {
                topFlat = Protocol.GetBool(outerMsg, "topFlat", defaultTopFlat);
            }
            else
            {
                topFlat = defaultTopFlat;
            }
            return topFlat ? "top" : "none";
        }

        private static IntPtr BuildRegionHandle(int rx, int ry, int rw, int rh, int rad, string flatEdge)
        {
            if (rw <= 0 || rh <= 0)
            {
                return IntPtr.Zero;
            }
            int left = rx;
            int top = ry;
            int right = rx + rw;
            int bottom = ry + rh;

            if (rad <= 0)
            {
                return CreateRectRgn(left, top, right, bottom);
            }

            IntPtr rgn = CreateRoundRectRgn(left, top, right + 1, bottom + 1, rad * 2, rad * 2);
            if (rgn == IntPtr.Zero)
            {
                return IntPtr.Zero;
            }

            string edge = NormalizeFlatEdge(flatEdge) ?? "none";
            IntPtr strip = IntPtr.Zero;
            if (edge == "top")
            {
                strip = CreateRectRgn(left, top, right, Math.Min(bottom, top + rad));
            }
            else if (edge == "left")
            {
                strip = CreateRectRgn(left, top, Math.Min(right, left + rad), bottom);
            }
            else if (edge == "right")
            {
                strip = CreateRectRgn(Math.Max(left, right - rad), top, right, bottom);
            }

            if (strip != IntPtr.Zero)
            {
                CombineRgn(rgn, rgn, strip, RGN_OR);
                DeleteObject(strip);
            }

            return rgn;
        }

        private static OverlayPhysRegion ApplyRegionDict(IntPtr hwnd, Dictionary<string, object> region, double scale, Dictionary<string, object> outerMsg = null)
        {
            string coordSpace = (Protocol.GetString(region, "coordinateSpace", "dip") ?? "dip").Trim().ToLowerInvariant();
            double rScale = (coordSpace == "physical") ? 1.0 : scale;

            int rx = (int)Math.Round(Protocol.GetDouble(region, "x", 0.0) * rScale);
            int ry = (int)Math.Round(Protocol.GetDouble(region, "y", 0.0) * rScale);
            int rw = Math.Max(1, (int)Math.Round(Protocol.GetDouble(region, "width", 0.0) * rScale));
            int rh = Math.Max(1, (int)Math.Round(Protocol.GetDouble(region, "height", 0.0) * rScale));
            int rad = Math.Max(0, (int)Math.Round(Protocol.GetDouble(region, "radius", 0.0) * rScale));
            string flatEdge = ResolveFlatEdge(region, outerMsg, ry);

            IntPtr hRgn = BuildRegionHandle(rx, ry, rw, rh, rad, flatEdge);
            if (hRgn == IntPtr.Zero)
            {
                throw new InvalidOperationException("Failed to create Win32 HRGN for overlay region");
            }
            int res = SetWindowRgn(hwnd, hRgn, true);
            if (res == 0)
            {
                int err = Marshal.GetLastWin32Error();
                DeleteObject(hRgn);
                throw new InvalidOperationException("SetWindowRgn failed with Win32 error " + err);
            }

            OverlayPhysRegion phys = new OverlayPhysRegion();
            phys.X = rx;
            phys.Y = ry;
            phys.Width = rw;
            phys.Height = rh;
            phys.Radius = rad;
            phys.FlatEdge = flatEdge;
            return phys;
        }

        private static Dictionary<string, object> RegionToDict(OverlayPhysRegion phys)
        {
            if (phys == null) return null;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["x"] = phys.X;
            d["y"] = phys.Y;
            d["width"] = phys.Width;
            d["height"] = phys.Height;
            d["radius"] = phys.Radius;
            d["flatEdge"] = phys.FlatEdge ?? "none";
            return d;
        }

        private void RefreshWatcherIfAuto(IntPtr hwnd, OutsidePointerWatcher watcher)
        {
            if (watcher == null) return;
            double padDip;
            if (!watcher.ShouldAutoRefresh(hwnd, out padDip)) return;
            int left, top, right, bottom;
            double scale;
            if (ComputeWatchRectForOverlay(hwnd, padDip, out left, out top, out right, out bottom, out scale))
            {
                watcher.UpdateBoundsOnly(left, top, right, bottom, scale);
            }
        }

        private static bool EnsureRenderWidgetHostInteractive(IntPtr hwnd)
        {
            IntPtr unusedRwh;
            return EnsureRenderWidgetHostInteractive(hwnd, out unusedRwh);
        }

        private static bool EnsureRenderWidgetHostInteractive(IntPtr hwnd, out IntPtr rwhHwnd)
        {
            rwhHwnd = IntPtr.Zero;
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return false;
            }

            bool isParentVisible = IsWindowVisible(hwnd);
            bool restored = false;
            if (isParentVisible && !IsWindowEnabled(hwnd))
            {
                EnableWindow(hwnd, true);
                restored = true;
            }

            IntPtr foundRwh = IntPtr.Zero;
            EnumChildWindows(hwnd, delegate(IntPtr child, IntPtr lParam)
            {
                try
                {
                    if (string.Equals(GetWindowClassName(child), "Chrome_RenderWidgetHostHWND", StringComparison.Ordinal))
                    {
                        if (foundRwh == IntPtr.Zero)
                        {
                            foundRwh = child;
                        }
                        if (isParentVisible)
                        {
                            if (!IsWindowVisible(child))
                            {
                                ShowWindow(child, SW_SHOWNA);
                                restored = true;
                            }
                            if (!IsWindowEnabled(child))
                            {
                                EnableWindow(child, true);
                                restored = true;
                            }
                        }
                    }
                }
                catch
                {
                    // Ignore transient child handle errors
                }
                return true;
            }, IntPtr.Zero);

            rwhHwnd = foundRwh;
            return restored;
        }

        public Dictionary<string, object> ConfigureOverlayWindow(Dictionary<string, object> msg, OutsidePointerWatcher watcher)
        {
            string hwndRaw = Protocol.GetString(msg, "hwnd", string.Empty);
            IntPtr hwnd = ParseHwnd(hwndRaw);
            if (hwnd == IntPtr.Zero)
            {
                lock (_overlayLock)
                {
                    hwnd = _overlayHwnd;
                }
            }
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                throw new ArgumentException("Invalid overlay hwnd: " + hwndRaw);
            }

            int dpi = GetWindowDpiSafe(hwnd);
            double scale = dpi / 96.0;

            uint curStyle = unchecked((uint)GetWindowLongPtr(hwnd, GWL_STYLE).ToInt64());
            uint newStyle = (curStyle & ~OVERLAY_STRIP_STYLE) | WS_POPUP;
            SetWindowLongPtr(hwnd, GWL_STYLE, newStyle);

            uint curEx = unchecked((uint)GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64());
            uint newEx = (curEx & ~(WS_EX_TRANSPARENT | (uint)WS_EX_APPWINDOW))
                | (uint)WS_EX_TOOLWINDOW
                | (uint)WS_EX_NOACTIVATE
                | WS_EX_TOPMOST;
            SetWindowLongPtr(hwnd, GWL_EXSTYLE, newEx);

            SetWindowText(hwnd, string.Empty);

            uint cornerPref = DWMWCP_DONOTROUND;
            DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref cornerPref, sizeof(uint));
            uint borderColor = DWMWA_COLOR_NONE;
            DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref borderColor, sizeof(uint));

            bool hasBounds = Protocol.HasKey(msg, "x")
                && Protocol.HasKey(msg, "y")
                && Protocol.HasKey(msg, "width")
                && Protocol.HasKey(msg, "height");
            uint swpFlags = SWP_NOACTIVATE | SWP_FRAMECHANGED;
            if (hasBounds)
            {
                string coordSpace = (Protocol.GetString(msg, "coordinateSpace", "dip") ?? "dip").Trim().ToLowerInvariant();
                double bScale = (coordSpace == "physical") ? 1.0 : scale;
                int bx = (int)Math.Round(Protocol.GetDouble(msg, "x", 0.0) * bScale);
                int by = (int)Math.Round(Protocol.GetDouble(msg, "y", 0.0) * bScale);
                int bw = Math.Max(1, (int)Math.Round(Protocol.GetDouble(msg, "width", 1.0) * bScale));
                int bh = Math.Max(1, (int)Math.Round(Protocol.GetDouble(msg, "height", 1.0) * bScale));
                SetWindowPos(hwnd, HWND_TOPMOST, bx, by, bw, bh, swpFlags);
            }
            else
            {
                SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, swpFlags | SWP_NOMOVE | SWP_NOSIZE);
            }

            bool regionApplied = false;
            OverlayPhysRegion physRegion = null;
            bool clearRegion = Protocol.GetBool(msg, "clearRegion", false) || Protocol.IsExplicitNull(msg, "region");
            Dictionary<string, object> regionDict = Protocol.GetDict(msg, "region");

            if (clearRegion)
            {
                SetWindowRgn(hwnd, IntPtr.Zero, true);
                lock (_overlayLock)
                {
                    _overlayHwnd = hwnd;
                    _overlayPhysRegion = null;
                }
                regionApplied = true;
            }
            else if (regionDict != null)
            {
                physRegion = ApplyRegionDict(hwnd, regionDict, scale, msg);
                lock (_overlayLock)
                {
                    _overlayHwnd = hwnd;
                    _overlayPhysRegion = physRegion;
                }
                regionApplied = true;
            }
            else
            {
                lock (_overlayLock)
                {
                    _overlayHwnd = hwnd;
                }
            }

            bool rwhRestored = EnsureRenderWidgetHostInteractive(hwnd);
            RefreshWatcherIfAuto(hwnd, watcher);

            uint actualStyle = unchecked((uint)GetWindowLongPtr(hwnd, GWL_STYLE).ToInt64());
            uint actualEx = unchecked((uint)GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64());

            Dictionary<string, object> result = new Dictionary<string, object>();
            result["hwnd"] = hwnd.ToInt64().ToString();
            result["dpi"] = dpi;
            result["scale"] = Math.Round(scale, 4);
            result["style"] = string.Format("0x{0:x8}", actualStyle);
            result["exStyle"] = string.Format("0x{0:x8}", actualEx);
            result["regionApplied"] = regionApplied;
            result["rwhRestored"] = rwhRestored;
            if (physRegion != null)
            {
                result["physRegion"] = RegionToDict(physRegion);
            }
            return result;
        }

        public Dictionary<string, object> SetOverlayHitRect(Dictionary<string, object> msg, OutsidePointerWatcher watcher)
        {
            string hwndRaw = Protocol.GetString(msg, "hwnd", string.Empty);
            IntPtr hwnd = ParseHwnd(hwndRaw);
            if (hwnd == IntPtr.Zero)
            {
                lock (_overlayLock)
                {
                    hwnd = _overlayHwnd;
                }
            }
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                throw new ArgumentException("Invalid overlay hwnd: " + hwndRaw);
            }

            int dpi = GetWindowDpiSafe(hwnd);
            double scale = dpi / 96.0;

            uint curEx = unchecked((uint)GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64());
            if ((curEx & WS_EX_TRANSPARENT) != 0)
            {
                SetWindowLongPtr(hwnd, GWL_EXSTYLE, curEx & ~WS_EX_TRANSPARENT);
            }

            bool clearRegion = Protocol.GetBool(msg, "clearRegion", false) || Protocol.IsExplicitNull(msg, "region");
            Dictionary<string, object> regionDict = Protocol.GetDict(msg, "region");
            OverlayPhysRegion physRegion = null;

            if (clearRegion)
            {
                SetWindowRgn(hwnd, IntPtr.Zero, true);
                lock (_overlayLock)
                {
                    _overlayHwnd = hwnd;
                    _overlayPhysRegion = null;
                }
            }
            else
            {
                Dictionary<string, object> src = regionDict ?? msg;
                if (!Protocol.HasKey(src, "width") || !Protocol.HasKey(src, "height"))
                {
                    throw new ArgumentException("set-overlay-hit-rect requires width and height (or clearRegion: true)");
                }
                physRegion = ApplyRegionDict(hwnd, src, scale, msg);
                lock (_overlayLock)
                {
                    _overlayHwnd = hwnd;
                    _overlayPhysRegion = physRegion;
                }
            }

            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            bool rwhRestored = EnsureRenderWidgetHostInteractive(hwnd);
            RefreshWatcherIfAuto(hwnd, watcher);

            Dictionary<string, object> result = new Dictionary<string, object>();
            result["hwnd"] = hwnd.ToInt64().ToString();
            result["dpi"] = dpi;
            result["scale"] = Math.Round(scale, 4);
            result["physRegion"] = RegionToDict(physRegion);
            result["rwhRestored"] = rwhRestored;
            return result;
        }

        public Dictionary<string, object> SetOverlayInputFocus(Dictionary<string, object> msg)
        {
            string hwndRaw = Protocol.GetString(msg, "hwnd", string.Empty);
            IntPtr hwnd = ParseHwnd(hwndRaw);
            if (hwnd == IntPtr.Zero)
            {
                lock (_overlayLock)
                {
                    hwnd = _overlayHwnd;
                }
            }
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                throw new ArgumentException("Invalid overlay hwnd: " + hwndRaw);
            }

            lock (_overlayLock)
            {
                _overlayHwnd = hwnd;
            }

            bool focused = Protocol.GetBool(msg, "focused", false);
            bool restoreExternal = Protocol.GetBool(msg, "restoreExternal", false);

            // Keep GWL_STYLE strictly WS_POPUP | WS_CLIPSIBLINGS (plus WS_VISIBLE when focused or already visible)
            // with ZERO WS_CAPTION / WS_THICKFRAME / WS_BORDER / WS_DLGFRAME / WS_SYSMENU.
            uint curStyle = unchecked((uint)GetWindowLongPtr(hwnd, GWL_STYLE).ToInt64());
            bool keepVisible = focused || ((curStyle & WS_VISIBLE) != 0);
            uint newStyle = WS_POPUP | WS_CLIPSIBLINGS | (keepVisible ? WS_VISIBLE : 0u);
            SetWindowLongPtr(hwnd, GWL_STYLE, newStyle);

            // Toggle ONLY WS_EX_NOACTIVATE while keeping WS_EX_TOOLWINDOW | WS_EX_TOPMOST
            // and ensuring ZERO WS_EX_TRANSPARENT / WS_EX_APPWINDOW.
            uint curEx = unchecked((uint)GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64());
            uint newEx;
            if (focused)
            {
                newEx = (curEx & ~((uint)WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | (uint)WS_EX_APPWINDOW))
                    | (uint)WS_EX_TOOLWINDOW
                    | WS_EX_TOPMOST;
            }
            else
            {
                newEx = (curEx & ~(WS_EX_TRANSPARENT | (uint)WS_EX_APPWINDOW))
                    | (uint)WS_EX_TOOLWINDOW
                    | WS_EX_TOPMOST
                    | (uint)WS_EX_NOACTIVATE;
            }
            SetWindowLongPtr(hwnd, GWL_EXSTYLE, newEx);

            // Clear window title and disable Win11 DWM rounded corner & border chrome.
            SetWindowText(hwnd, string.Empty);
            uint cornerPref = DWMWCP_DONOTROUND;
            DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref cornerPref, sizeof(uint));
            uint borderColor = DWMWA_COLOR_NONE;
            DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref borderColor, sizeof(uint));

            IntPtr rwhHwnd;
            bool rwhRestored = EnsureRenderWidgetHostInteractive(hwnd, out rwhHwnd);
            bool restoredExternal = false;

            if (focused)
            {
                // Commit style change (cleared WS_EX_NOACTIVATE) before activating.
                SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED);

                uint curTid = GetCurrentThreadId();
                IntPtr fgHwnd = GetForegroundWindow();
                uint unusedPid;
                uint fgTid = fgHwnd != IntPtr.Zero ? GetWindowThreadProcessId(fgHwnd, out unusedPid) : 0u;
                uint targetTid = GetWindowThreadProcessId(hwnd, out unusedPid);

                bool attachedFg = false;
                bool attachedTarget = false;
                try
                {
                    AllowSetForegroundWindow(ASFW_ANY);
                    if (fgTid != 0 && fgTid != curTid)
                    {
                        attachedFg = AttachThreadInput(curTid, fgTid, true);
                    }
                    if (targetTid != 0 && targetTid != curTid && targetTid != fgTid)
                    {
                        attachedTarget = AttachThreadInput(curTid, targetTid, true);
                    }
                    BringWindowToTop(hwnd);
                    SetForegroundWindow(hwnd);
                    SetFocus(rwhHwnd != IntPtr.Zero ? rwhHwnd : hwnd);
                }
                finally
                {
                    if (attachedTarget)
                    {
                        AttachThreadInput(curTid, targetTid, false);
                    }
                    if (attachedFg)
                    {
                        AttachThreadInput(curTid, fgTid, false);
                    }
                }

                SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED);
            }
            else
            {
                SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED);
                if (restoreExternal)
                {
                    restoredExternal = RestoreLastForegroundWindow();
                }
            }

            uint actualStyle = unchecked((uint)GetWindowLongPtr(hwnd, GWL_STYLE).ToInt64());
            uint actualEx = unchecked((uint)GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64());
            bool isForeground = GetForegroundWindow() == hwnd;

            Dictionary<string, object> result = new Dictionary<string, object>();
            result["hwnd"] = hwnd.ToInt64().ToString();
            result["focused"] = focused;
            result["isForeground"] = isForeground;
            result["restoredExternal"] = restoredExternal;
            result["style"] = string.Format("0x{0:x8}", actualStyle);
            result["exStyle"] = string.Format("0x{0:x8}", actualEx);
            result["rwhRestored"] = rwhRestored;
            return result;
        }

        public bool ComputeWatchRectForOverlay(
            IntPtr hwnd,
            double paddingDip,
            out int left,
            out int top,
            out int right,
            out int bottom,
            out double scale)
        {
            left = top = right = bottom = 0;
            scale = 1.0;
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd))
            {
                return false;
            }
            RECT rect;
            if (!GetWindowRect(hwnd, out rect))
            {
                return false;
            }
            int dpi = GetWindowDpiSafe(hwnd);
            scale = dpi / 96.0;
            int padPx = (int)Math.Round(paddingDip * scale);

            OverlayPhysRegion physRgn;
            lock (_overlayLock)
            {
                physRgn = (_overlayHwnd == hwnd) ? _overlayPhysRegion : null;
            }

            if (physRgn != null)
            {
                left = rect.Left + physRgn.X - padPx;
                top = rect.Top + physRgn.Y - padPx;
                right = rect.Left + physRgn.X + physRgn.Width + padPx;
                bottom = rect.Top + physRgn.Y + physRgn.Height + padPx;
            }
            else
            {
                left = rect.Left - padPx;
                top = rect.Top - padPx;
                right = rect.Right + padPx;
                bottom = rect.Bottom + padPx;
            }
            return true;
        }

        public void ResolveWatchRect(
            Dictionary<string, object> msg,
            out int left,
            out int top,
            out int right,
            out int bottom,
            out double scale,
            out bool autoFromOverlay,
            out double paddingDip,
            out IntPtr hwnd)
        {
            string hwndRaw = Protocol.GetString(msg, "hwnd", string.Empty);
            hwnd = ParseHwnd(hwndRaw);
            if (hwnd == IntPtr.Zero)
            {
                lock (_overlayLock)
                {
                    hwnd = _overlayHwnd;
                }
            }

            paddingDip = Protocol.GetDouble(msg, "padding", 0.0);
            int dpi = GetWindowDpiSafe(hwnd);
            scale = dpi / 96.0;
            int padPx = (int)Math.Round(paddingDip * scale);

            bool hasExplicit = Protocol.HasKey(msg, "x")
                && Protocol.HasKey(msg, "y")
                && Protocol.HasKey(msg, "width")
                && Protocol.HasKey(msg, "height");
            if (hasExplicit)
            {
                string coordSpace = (Protocol.GetString(msg, "coordinateSpace", "dip") ?? "dip").Trim().ToLowerInvariant();
                double rScale = (coordSpace == "physical") ? 1.0 : scale;
                int x = (int)Math.Round(Protocol.GetDouble(msg, "x", 0.0) * rScale);
                int y = (int)Math.Round(Protocol.GetDouble(msg, "y", 0.0) * rScale);
                int w = Math.Max(0, (int)Math.Round(Protocol.GetDouble(msg, "width", 0.0) * rScale));
                int h = Math.Max(0, (int)Math.Round(Protocol.GetDouble(msg, "height", 0.0) * rScale));
                left = x - padPx;
                top = y - padPx;
                right = x + w + padPx;
                bottom = y + h + padPx;
                autoFromOverlay = false;
                return;
            }

            if (!ComputeWatchRectForOverlay(hwnd, paddingDip, out left, out top, out right, out bottom, out scale))
            {
                throw new ArgumentException("set-watch-outside-rect requires either (x, y, width, height) or a valid configured hwnd");
            }
            autoFromOverlay = true;
        }

        private static IntPtr GetClassLongPtr(IntPtr hWnd, int nIndex)
        {
            if (IntPtr.Size == 8)
            {
                return GetClassLongPtr64(hWnd, nIndex);
            }
            return GetClassLong32(hWnd, nIndex);
        }

        public void Dispose()
        {
            if (_winEventHook != IntPtr.Zero)
            {
                UnhookWinEvent(_winEventHook);
                _winEventHook = IntPtr.Zero;
            }
        }
    }
}
