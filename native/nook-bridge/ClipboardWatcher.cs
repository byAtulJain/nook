using System;
using System.Collections;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace NookBridge
{
    internal sealed class ClipboardWatcher : NativeWindow, IDisposable
    {
        private const int WM_CLIPBOARDUPDATE = 0x031D;
        private static readonly IntPtr HWND_MESSAGE = new IntPtr(-3);

        private const uint INPUT_KEYBOARD = 1;
        private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const ushort VK_CONTROL = 0x11;
        private const ushort VK_V = 0x56;

        private const int VK_LSHIFT = 0xA0;
        private const int VK_RSHIFT = 0xA1;
        private const int VK_LCONTROL = 0xA2;
        private const int VK_RCONTROL = 0xA3;
        private const int VK_LMENU = 0xA4;
        private const int VK_RMENU = 0xA5;
        private const int VK_LWIN = 0x5B;
        private const int VK_RWIN = 0x5C;

        [StructLayout(LayoutKind.Sequential)]
        private struct MOUSEINPUT
        {
            public int dx;
            public int dy;
            public uint mouseData;
            public uint dwFlags;
            public uint time;
            public UIntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct KEYBDINPUT
        {
            public ushort wVk;
            public ushort wScan;
            public uint dwFlags;
            public uint time;
            public UIntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct HARDWAREINPUT
        {
            public uint uMsg;
            public ushort wParamL;
            public ushort wParamH;
        }

        [StructLayout(LayoutKind.Explicit)]
        private struct InputUnion
        {
            [FieldOffset(0)]
            public MOUSEINPUT mi;
            [FieldOffset(0)]
            public KEYBDINPUT ki;
            [FieldOffset(0)]
            public HARDWAREINPUT hi;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct INPUT
        {
            public uint type;
            public InputUnion u;
        }

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool AddClipboardFormatListener(IntPtr hwnd);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool RemoveClipboardFormatListener(IntPtr hwnd);

        [DllImport("user32.dll")]
        private static extern uint GetClipboardSequenceNumber();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        private readonly string _cacheDir;
        private readonly WindowManager _windowManager;
        private readonly KeyboardHook _keyboardHook;
        private readonly System.Windows.Forms.Timer _retryTimer;

        private bool _listening;
        private uint _lastProcessedSeq;
        private uint _lastSuppressedSeq;
        private long _suppressUntilMs;
        private int _retryRemaining;
        private uint _pendingSeq;
        private bool _disposed;

        public bool IsActive
        {
            get { return _listening; }
        }

        public ClipboardWatcher(string cacheDir, WindowManager windowManager, KeyboardHook keyboardHook)
        {
            _cacheDir = cacheDir;
            _windowManager = windowManager;
            _keyboardHook = keyboardHook;

            _retryTimer = new System.Windows.Forms.Timer();
            _retryTimer.Interval = 30;
            _retryTimer.Tick += OnRetryTimerTick;
        }

        public bool Start()
        {
            if (_listening)
            {
                return true;
            }

            CreateParams cp = new CreateParams();
            cp.Caption = "NookClipboardSink";
            cp.Parent = HWND_MESSAGE;
            CreateHandle(cp);

            _lastProcessedSeq = GetClipboardSequenceNumber();
            _listening = AddClipboardFormatListener(this.Handle);
            if (!_listening)
            {
                int err = Marshal.GetLastWin32Error();
                Protocol.LogStderr("AddClipboardFormatListener failed with Win32 error " + err);
            }
            return _listening;
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_CLIPBOARDUPDATE)
            {
                HandleClipboardUpdate();
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        private void HandleClipboardUpdate()
        {
            uint seq = GetClipboardSequenceNumber();
            if (seq == _lastProcessedSeq)
            {
                return;
            }

            if (seq == _lastSuppressedSeq || GetNowMs() <= _suppressUntilMs)
            {
                _lastProcessedSeq = seq;
                return;
            }

            // Debounce 45ms so the copying app finishes OleFlushClipboard before we read
            _pendingSeq = seq;
            _retryRemaining = 3;
            _retryTimer.Stop();
            _retryTimer.Interval = 45;
            _retryTimer.Start();
        }

        private void OnRetryTimerTick(object sender, EventArgs e)
        {
            _retryTimer.Stop();
            if (_disposed)
            {
                return;
            }

            uint currentSeq = GetClipboardSequenceNumber();
            if (currentSeq == _lastSuppressedSeq || GetNowMs() <= _suppressUntilMs)
            {
                _lastProcessedSeq = currentSeq;
                return;
            }

            if (TryReadAndEmitClipboard(currentSeq))
            {
                return;
            }

            _retryRemaining--;
            if (_retryRemaining > 0)
            {
                _retryTimer.Start();
            }
            else
            {
                _lastProcessedSeq = _pendingSeq;
            }
        }

        private bool TryReadAndEmitClipboard(uint seq)
        {
            try
            {
                // 1. Files / Documents (highest priority)
                if (Clipboard.ContainsFileDropList())
                {
                    StringCollection dropList = Clipboard.GetFileDropList();
                    if (dropList != null && dropList.Count > 0)
                    {
                        List<Dictionary<string, object>> fileItems = new List<Dictionary<string, object>>();
                        long totalSize = 0L;

                        for (int i = 0; i < dropList.Count; i++)
                        {
                            string path = dropList[i];
                            if (string.IsNullOrWhiteSpace(path)) continue;

                            bool isDir = Directory.Exists(path);
                            long size = 0L;
                            string name;
                            string ext;

                            if (isDir)
                            {
                                string trimmed = path.TrimEnd('\\', '/');
                                name = Path.GetFileName(trimmed);
                                if (string.IsNullOrEmpty(name)) name = path;
                                ext = "FOLDER";
                            }
                            else
                            {
                                name = Path.GetFileName(path);
                                string rawExt = Path.GetExtension(path);
                                ext = !string.IsNullOrEmpty(rawExt) ? rawExt.TrimStart('.').ToUpperInvariant() : "FILE";
                                if (File.Exists(path))
                                {
                                    try
                                    {
                                        size = new FileInfo(path).Length;
                                    }
                                    catch
                                    {
                                        size = 0L;
                                    }
                                }
                            }

                            totalSize += size;

                            Dictionary<string, object> fObj = new Dictionary<string, object>();
                            fObj["path"] = path;
                            fObj["name"] = name;
                            fObj["ext"] = ext;
                            fObj["size"] = size;
                            fObj["isDir"] = isDir;
                            fileItems.Add(fObj);
                        }

                        if (fileItems.Count > 0)
                        {
                            _lastProcessedSeq = seq;
                            Dictionary<string, object> evt = new Dictionary<string, object>();
                            evt["kind"] = "files";
                            evt["files"] = fileItems;
                            evt["totalSize"] = totalSize;
                            Protocol.WriteEvent("clipboard-change", evt);
                            return true;
                        }
                    }
                }

                // 2. Images (PNG stream preferred for alpha transparency, fallback to DIB/Bitmap)
                bool hasPng = Clipboard.ContainsData("PNG");
                bool hasImage = Clipboard.ContainsImage();
                if (hasPng || hasImage)
                {
                    using (Image img = ReadClipboardImage(hasPng))
                    {
                        if (img != null)
                        {
                            Dictionary<string, object> evt = SaveImageAndBuildEvent(img);
                            _lastProcessedSeq = seq;
                            Protocol.WriteEvent("clipboard-change", evt);
                            return true;
                        }
                    }
                }

                // 3. Text
                if (Clipboard.ContainsText(TextDataFormat.UnicodeText) || Clipboard.ContainsText())
                {
                    string text = Clipboard.GetText(TextDataFormat.UnicodeText);
                    if (string.IsNullOrEmpty(text))
                    {
                        text = Clipboard.GetText();
                    }

                    if (!string.IsNullOrEmpty(text))
                    {
                        _lastProcessedSeq = seq;
                        Dictionary<string, object> evt = new Dictionary<string, object>();
                        evt["kind"] = "text";
                        evt["text"] = text;
                        evt["subtype"] = ClassifyTextSubtype(text);
                        evt["charCount"] = text.Length;
                        Protocol.WriteEvent("clipboard-change", evt);
                        return true;
                    }
                }

                _lastProcessedSeq = seq;
                return true;
            }
            catch (ExternalException)
            {
                // Clipboard temporarily locked by another app - allow retry
                return false;
            }
            catch (Exception ex)
            {
                Protocol.LogStderr("Clipboard read error: " + ex.Message);
                _lastProcessedSeq = seq;
                return true;
            }
        }

        private static Image ReadClipboardImage(bool hasPng)
        {
            if (hasPng)
            {
                try
                {
                    object data = Clipboard.GetData("PNG");
                    Stream stream = data as Stream;
                    if (stream != null)
                    {
                        using (stream)
                        {
                            using (Image tmp = Image.FromStream(stream))
                            {
                                return new Bitmap(tmp);
                            }
                        }
                    }
                }
                catch
                {
                    // Fall back to Clipboard.GetImage()
                }
            }
            return Clipboard.GetImage();
        }

        private Dictionary<string, object> SaveImageAndBuildEvent(Image img)
        {
            if (!Directory.Exists(_cacheDir))
            {
                Directory.CreateDirectory(_cacheDir);
            }

            string stamp = DateTime.UtcNow.ToString("yyyyMMdd-HHmmss-fff");
            string token = Guid.NewGuid().ToString("N").Substring(0, 8);
            string imagePath = Path.Combine(_cacheDir, "clip-" + stamp + "-" + token + ".png");
            string thumbPath = Path.Combine(_cacheDir, "thumb-" + stamp + "-" + token + ".png");

            img.Save(imagePath, ImageFormat.Png);

            int width = img.Width;
            int height = img.Height;
            int thumbW = width;
            int thumbH = height;
            if (width > 240)
            {
                thumbW = 240;
                thumbH = Math.Max(1, (int)Math.Round((double)height * 240.0 / (double)width));
            }

            using (Bitmap thumb = new Bitmap(thumbW, thumbH, PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(thumb))
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.CompositingQuality = CompositingQuality.HighQuality;
                    g.DrawImage(img, 0, 0, thumbW, thumbH);
                }
                thumb.Save(thumbPath, ImageFormat.Png);
            }

            long byteSize = new FileInfo(imagePath).Length;

            Dictionary<string, object> evt = new Dictionary<string, object>();
            evt["kind"] = "image";
            evt["imagePath"] = imagePath;
            evt["thumbnailPath"] = thumbPath;
            evt["width"] = width;
            evt["height"] = height;
            evt["byteSize"] = byteSize;
            return evt;
        }

        private static string ClassifyTextSubtype(string text)
        {
            string trimmed = text.Trim();
            if (trimmed.IndexOf('\n') < 0 && trimmed.IndexOf('\r') < 0)
            {
                if ((trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                     trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) &&
                    trimmed.IndexOf(' ') < 0 && trimmed.IndexOf('\t') < 0)
                {
                    return "url";
                }
                return "plain";
            }

            string[] codeTokens = new string[]
            {
                "{", "}", "=>", "function ", "def ", "import ", "const ", "let ", "var ",
                "class ", "public ", "private ", "<div", "<span", "SELECT ", "return ", "#!/", "using "
            };
            for (int i = 0; i < codeTokens.Length; i++)
            {
                if (text.IndexOf(codeTokens[i], StringComparison.Ordinal) >= 0)
                {
                    return "code";
                }
            }
            return "plain";
        }

        public Dictionary<string, object> SetClipboard(Dictionary<string, object> cmd)
        {
            string kind = Protocol.GetString(cmd, "kind", "text").ToLowerInvariant();
            bool autoPaste = Protocol.GetBool(cmd, "autoPaste", false);
            bool preferCurrentForeground = Protocol.GetBool(cmd, "preferCurrentForeground", false);

            // Suppress self-write echo before touching clipboard
            _suppressUntilMs = GetNowMs() + 1200;

            Exception lastErr = null;
            bool written = false;

            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    if (kind == "text")
                    {
                        string text = Protocol.GetString(cmd, "text", string.Empty);
                        if (string.IsNullOrEmpty(text))
                        {
                            Clipboard.Clear();
                        }
                        else
                        {
                            Clipboard.SetText(text, TextDataFormat.UnicodeText);
                        }
                        written = true;
                        break;
                    }
                    else if (kind == "image")
                    {
                        string imagePath = Protocol.GetString(cmd, "imagePath", string.Empty);
                        if (string.IsNullOrWhiteSpace(imagePath) || !File.Exists(imagePath))
                        {
                            throw new FileNotFoundException("Image file not found: " + imagePath);
                        }

                        byte[] pngBytes = File.ReadAllBytes(imagePath);
                        using (MemoryStream ms = new MemoryStream(pngBytes))
                        using (Image loaded = Image.FromStream(ms))
                        using (Bitmap cloned = new Bitmap(loaded))
                        using (MemoryStream pngOut = new MemoryStream(pngBytes))
                        {
                            DataObject dataObj = new DataObject();
                            dataObj.SetData(DataFormats.Bitmap, true, cloned);
                            dataObj.SetData("PNG", false, pngOut);
                            Clipboard.SetDataObject(dataObj, true);
                        }
                        written = true;
                        break;
                    }
                    else if (kind == "files")
                    {
                        IList rawFiles = Protocol.GetList(cmd, "files");
                        if (rawFiles == null)
                        {
                            rawFiles = Protocol.GetList(cmd, "filePaths");
                        }
                        if (rawFiles == null || rawFiles.Count == 0)
                        {
                            throw new ArgumentException("files list is required");
                        }

                        StringCollection sc = new StringCollection();
                        for (int i = 0; i < rawFiles.Count; i++)
                        {
                            string p = ExtractFilePath(rawFiles[i]);
                            if (!string.IsNullOrWhiteSpace(p) && (File.Exists(p) || Directory.Exists(p)))
                            {
                                sc.Add(p);
                            }
                        }

                        if (sc.Count == 0)
                        {
                            throw new FileNotFoundException("None of the specified files exist on disk");
                        }

                        Clipboard.SetFileDropList(sc);
                        written = true;
                        break;
                    }
                    else
                    {
                        throw new ArgumentException("Unsupported clipboard kind: " + kind);
                    }
                }
                catch (ExternalException ex)
                {
                    lastErr = ex;
                    Thread.Sleep(25);
                }
            }

            uint postSeq = GetClipboardSequenceNumber();
            _lastSuppressedSeq = postSeq;
            _lastProcessedSeq = postSeq;
            _suppressUntilMs = GetNowMs() + 450;

            if (!written)
            {
                throw lastErr ?? new InvalidOperationException("Failed to write to Windows clipboard");
            }

            if (autoPaste)
            {
                ThreadPool.QueueUserWorkItem(delegate(object state)
                {
                    PerformAutoPaste((bool)state);
                }, preferCurrentForeground);
            }

            Dictionary<string, object> result = new Dictionary<string, object>();
            result["kind"] = kind;
            result["autoPaste"] = autoPaste;
            result["preferCurrentForeground"] = preferCurrentForeground;
            result["sequenceNumber"] = postSeq;
            return result;
        }

        private static string ExtractFilePath(object item)
        {
            if (item == null) return null;
            string s = item as string;
            if (s != null) return s;
            Dictionary<string, object> dict = item as Dictionary<string, object>;
            if (dict != null)
            {
                object p;
                if (dict.TryGetValue("path", out p) && p != null)
                {
                    return Convert.ToString(p);
                }
            }
            return null;
        }

        private void PerformAutoPaste(bool preferCurrentForeground)
        {
            try
            {
                bool needFocusRestore = true;
                if (preferCurrentForeground && _windowManager != null && _windowManager.HasValidExternalForegroundWindow())
                {
                    needFocusRestore = false;
                }

                if (needFocusRestore)
                {
                    if (_windowManager != null)
                    {
                        _windowManager.RestoreLastForegroundWindow();
                    }
                    Thread.Sleep(45);
                }

                if (_keyboardHook != null)
                {
                    _keyboardHook.SuppressInjectedForMs(300);
                }

                List<int> heldNonCtrl = new List<int>();
                int[] nonCtrlMods = new int[]
                {
                    VK_LMENU, VK_RMENU, VK_LSHIFT, VK_RSHIFT, VK_LWIN, VK_RWIN
                };
                for (int i = 0; i < nonCtrlMods.Length; i++)
                {
                    int modVk = nonCtrlMods[i];
                    if ((GetAsyncKeyState(modVk) & 0x8000) != 0)
                    {
                        heldNonCtrl.Add(modVk);
                    }
                }

                List<int> heldCtrl = new List<int>();
                bool lCtrlHeld = (GetAsyncKeyState(VK_LCONTROL) & 0x8000) != 0;
                bool rCtrlHeld = (GetAsyncKeyState(VK_RCONTROL) & 0x8000) != 0;
                if (lCtrlHeld)
                {
                    heldCtrl.Add(VK_LCONTROL);
                }
                if (rCtrlHeld)
                {
                    heldCtrl.Add(VK_RCONTROL);
                }

                if (_keyboardHook != null && (heldNonCtrl.Count > 0 || heldCtrl.Count > 0))
                {
                    List<int> toMark = new List<int>(heldNonCtrl.Count + heldCtrl.Count);
                    toMark.AddRange(heldNonCtrl);
                    toMark.AddRange(heldCtrl);
                    _keyboardHook.MarkSyntheticallyReleased(toMark);
                }

                // Step A: Press VK_CONTROL down FIRST (neutralizes bare-Alt SC_KEYMENU menu-bar
                // activation and Windows Alt+Shift keyboard layout switching), then release any
                // held non-Ctrl modifiers so the target app receives a pure Ctrl+V.
                List<INPUT> stepA = new List<INPUT>();
                stepA.Add(MakeKeyInput(VK_CONTROL, false));
                for (int i = 0; i < heldNonCtrl.Count; i++)
                {
                    stepA.Add(MakeKeyInput((ushort)heldNonCtrl[i], true));
                }

                INPUT[] arrA = stepA.ToArray();
                SendInput((uint)arrA.Length, arrA, Marshal.SizeOf(typeof(INPUT)));
                Thread.Sleep(15);

                // Step B: Send V down, V up, Ctrl up (plus LCtrl/RCtrl up if physically held)
                List<INPUT> stepB = new List<INPUT>();
                stepB.Add(MakeKeyInput(VK_V, false));
                stepB.Add(MakeKeyInput(VK_V, true));
                stepB.Add(MakeKeyInput(VK_CONTROL, true));
                if (lCtrlHeld)
                {
                    stepB.Add(MakeKeyInput((ushort)VK_LCONTROL, true));
                }
                if (rCtrlHeld)
                {
                    stepB.Add(MakeKeyInput((ushort)VK_RCONTROL, true));
                }

                INPUT[] arrB = stepB.ToArray();
                SendInput((uint)arrB.Length, arrB, Marshal.SizeOf(typeof(INPUT)));
            }
            catch (Exception ex)
            {
                Protocol.LogStderr("PerformAutoPaste error: " + ex.Message);
            }
        }

        private static INPUT MakeKeyInput(ushort vk, bool keyUp)
        {
            INPUT input = new INPUT();
            input.type = INPUT_KEYBOARD;
            input.u.ki.wVk = vk;
            input.u.ki.wScan = 0;
            uint flags = keyUp ? KEYEVENTF_KEYUP : 0u;
            if (vk == VK_RMENU || vk == VK_RCONTROL || vk == VK_LWIN || vk == VK_RWIN)
            {
                flags |= KEYEVENTF_EXTENDEDKEY;
            }
            input.u.ki.dwFlags = flags;
            input.u.ki.time = 0;
            input.u.ki.dwExtraInfo = new UIntPtr(KeyboardHook.NookInjectedExtraInfo);
            return input;
        }

        private static long GetNowMs()
        {
            return (Stopwatch.GetTimestamp() * 1000L) / Stopwatch.Frequency;
        }

        public void Dispose()
        {
            _disposed = true;
            if (_retryTimer != null)
            {
                _retryTimer.Stop();
                _retryTimer.Dispose();
            }
            if (_listening && this.Handle != IntPtr.Zero)
            {
                RemoveClipboardFormatListener(this.Handle);
                _listening = false;
            }
            if (this.Handle != IntPtr.Zero)
            {
                DestroyHandle();
            }
        }
    }
}
