using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

namespace NookBridge
{
    [Flags]
    internal enum HotkeyModifiers
    {
        None = 0,
        Ctrl = 1,
        Alt = 2,
        Shift = 4,
        Win = 8
    }

    internal sealed class HotkeySpec
    {
        public HotkeyModifiers Modifiers;
        public int TriggerVk;
        public bool IsValid;
        public bool IsModifierOnly;
        public string Raw;

        public static HotkeySpec Parse(string raw)
        {
            HotkeySpec spec = new HotkeySpec();
            spec.Raw = raw ?? string.Empty;
            if (string.IsNullOrWhiteSpace(raw))
            {
                return spec;
            }

            string[] parts = raw.Split(new char[] { '+' }, StringSplitOptions.RemoveEmptyEntries);
            HotkeyModifiers mods = HotkeyModifiers.None;
            int vk = 0;

            for (int i = 0; i < parts.Length; i++)
            {
                string token = parts[i].Trim();
                if (token.Length == 0) continue;
                string upper = token.ToUpperInvariant();

                if (upper == "CTRL" || upper == "CONTROL" || upper == "COMMANDORCONTROL")
                {
                    mods |= HotkeyModifiers.Ctrl;
                }
                else if (upper == "ALT" || upper == "MENU" || upper == "OPTION")
                {
                    mods |= HotkeyModifiers.Alt;
                }
                else if (upper == "SHIFT")
                {
                    mods |= HotkeyModifiers.Shift;
                }
                else if (upper == "WIN" || upper == "SUPER" || upper == "META" || upper == "CMD" || upper == "COMMAND")
                {
                    mods |= HotkeyModifiers.Win;
                }
                else
                {
                    int parsedVk = ParseKeyToken(upper);
                    if (parsedVk == 0)
                    {
                        return spec; // invalid token
                    }
                    vk = parsedVk;
                }
            }

            if (vk == 0)
            {
                if (mods != HotkeyModifiers.None)
                {
                    spec.Modifiers = mods;
                    spec.IsModifierOnly = true;
                    spec.IsValid = true;
                }
                return spec;
            }

            spec.Modifiers = mods;
            spec.TriggerVk = vk;
            spec.IsModifierOnly = false;
            spec.IsValid = true;
            return spec;
        }

        private static int ParseKeyToken(string upper)
        {
            if (upper.Length == 1)
            {
                char ch = upper[0];
                if (ch >= '0' && ch <= '9') return (int)ch; // 0x30..0x39
                if (ch >= 'A' && ch <= 'Z') return (int)ch; // 0x41..0x5A
                if (ch == '`') return 0xC0;
                if (ch == '~') return 0xC0;
                if (ch == '-') return 0xBD;
                if (ch == '=') return 0xBB;
                if (ch == '[') return 0xDB;
                if (ch == ']') return 0xDD;
                if (ch == '\\') return 0xDC;
                if (ch == ';') return 0xBA;
                if (ch == '\'') return 0xDE;
                if (ch == ',') return 0xBC;
                if (ch == '.') return 0xBE;
                if (ch == '/') return 0xBF;
            }

            if (upper.Length >= 2 && upper[0] == 'F')
            {
                int fNum;
                if (int.TryParse(upper.Substring(1), out fNum) && fNum >= 1 && fNum <= 24)
                {
                    return 0x70 + (fNum - 1);
                }
            }

            if (upper.Length == 7 && upper.StartsWith("NUMPAD", StringComparison.Ordinal))
            {
                char digit = upper[6];
                if (digit >= '0' && digit <= '9')
                {
                    return 0x60 + (digit - '0');
                }
            }

            if (upper.Length == 4 && upper.StartsWith("NUM", StringComparison.Ordinal))
            {
                char digit = upper[3];
                if (digit >= '0' && digit <= '9')
                {
                    return 0x60 + (digit - '0');
                }
            }

            switch (upper)
            {
                case "SPACE":
                case "SPACEBAR":
                    return 0x20;
                case "TAB":
                    return 0x09;
                case "ENTER":
                case "RETURN":
                    return 0x0D;
                case "ESC":
                case "ESCAPE":
                    return 0x1B;
                case "BACKSPACE":
                case "BS":
                    return 0x08;
                case "DELETE":
                case "DEL":
                    return 0x2E;
                case "INSERT":
                case "INS":
                    return 0x2D;
                case "HOME":
                    return 0x24;
                case "END":
                    return 0x23;
                case "PAGEUP":
                case "PGUP":
                    return 0x21;
                case "PAGEDOWN":
                case "PGDN":
                    return 0x22;
                case "UP":
                case "ARROWUP":
                    return 0x26;
                case "DOWN":
                case "ARROWDOWN":
                    return 0x28;
                case "LEFT":
                case "ARROWLEFT":
                    return 0x25;
                case "RIGHT":
                case "ARROWRIGHT":
                    return 0x27;
                case "BACKTICK":
                case "GRAVE":
                case "TILDE":
                case "OEM3":
                case "BACKQUOTE":
                    return 0xC0;
                case "MINUS":
                    return 0xBD;
                case "PLUS":
                case "EQUAL":
                case "EQUALS":
                    return 0xBB;
                case "CAPSLOCK":
                    return 0x14;
                default:
                    return 0;
            }
        }
    }

    internal sealed class HotkeyConfigSnapshot
    {
        public HotkeySpec ToggleChord;
        public HotkeySpec Mode1;
        public HotkeySpec Mode2;
        public HotkeySpec Mode3;
        public HotkeySpec Mode4;
        public HotkeySpec Paste1;
        public HotkeySpec Paste2;
        public HotkeySpec Paste3;
        public HotkeySpec PositionLeft;
        public HotkeySpec PositionTop;
        public HotkeySpec PositionRight;
        public bool Paused;
    }

    internal sealed class KeyboardHook : IDisposable
    {
        private const int WH_KEYBOARD_LL = 13;
        private const int WM_KEYDOWN = 0x0100;
        private const int WM_KEYUP = 0x0101;
        private const int WM_SYSKEYDOWN = 0x0104;
        private const int WM_SYSKEYUP = 0x0105;

        private const uint LLKHF_INJECTED = 0x10;
        internal const uint NookInjectedExtraInfo = 0x4E4F4F4Bu;

        private const uint INPUT_KEYBOARD = 1;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const ushort VK_MENU_MASK = 0xE8;

        private const int VK_LSHIFT = 0xA0;
        private const int VK_RSHIFT = 0xA1;
        private const int VK_LCONTROL = 0xA2;
        private const int VK_RCONTROL = 0xA3;
        private const int VK_LMENU = 0xA4;
        private const int VK_RMENU = 0xA5;
        private const int VK_LWIN = 0x5B;
        private const int VK_RWIN = 0x5C;

        private const long MaxChordDurationMs = 900;
        private const int SyntheticReleaseTtlMs = 15000;

        private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public UIntPtr dwExtraInfo;
        }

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

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        private IntPtr _hookHandle = IntPtr.Zero;
        private readonly LowLevelKeyboardProc _proc;
        private volatile HotkeyConfigSnapshot _config;

        // Physical modifier state tracked on the hook thread (STA)
        private bool _lCtrl;
        private bool _rCtrl;
        private bool _lAlt;
        private bool _rAlt;
        private bool _lShift;
        private bool _rShift;
        private bool _lWin;
        private bool _rWin;

        private readonly bool[] _keyDown = new bool[256];
        private readonly bool[] _suppressedKeys = new bool[256];

        // Modifier-only chord state machine
        private bool _chordActive;
        private bool _chordPolluted;
        private long _chordStartMs;

        // Tracks whether an Alt-based Nook hotkey fired during the current Alt hold so
        // releasing Alt never triggers Win32 SC_KEYMENU app menu-bar focus.
        private bool _altComboFired;

        // Self-injection suppression window (used during ClipboardWatcher SendInput Ctrl+V)
        private long _suppressInjectedUntilMs;

        // Modifiers synthetically released by PerformAutoPaste (vk -> expiryMs) so
        // ReconcileStaleModifiers preserves physically held chords across repeated pastes.
        private readonly object _synthLock = new object();
        private readonly Dictionary<int, long> _syntheticallyReleased = new Dictionary<int, long>();

        public bool IsActive
        {
            get { return _hookHandle != IntPtr.Zero; }
        }

        public KeyboardHook()
        {
            _proc = new LowLevelKeyboardProc(HookCallback);
            UpdateConfig(
                "Ctrl+Alt",
                "Ctrl+Alt+1",
                "Ctrl+Alt+2",
                "Ctrl+Alt+3",
                false,
                "Alt+1",
                "Alt+2",
                "Alt+3",
                "Ctrl+Alt+4",
                "Ctrl+Alt+Left",
                "Ctrl+Alt+Up",
                "Ctrl+Alt+Right");
        }

        public bool Start()
        {
            if (_hookHandle != IntPtr.Zero)
            {
                return true;
            }
            IntPtr hMod = GetModuleHandle(null);
            _hookHandle = SetWindowsHookEx(WH_KEYBOARD_LL, _proc, hMod, 0);
            if (_hookHandle == IntPtr.Zero)
            {
                int err = Marshal.GetLastWin32Error();
                Protocol.LogStderr("SetWindowsHookEx(WH_KEYBOARD_LL) failed with Win32 error " + err);
                return false;
            }
            return true;
        }

        public bool IsSuppressingInjected
        {
            get { return GetNowMs() <= Interlocked.Read(ref _suppressInjectedUntilMs); }
        }

        public void SuppressInjectedForMs(int ms)
        {
            long until = GetNowMs() + ms;
            Interlocked.Exchange(ref _suppressInjectedUntilMs, until);
        }

        public void MarkSyntheticallyReleased(IEnumerable<int> vks, int ttlMs = SyntheticReleaseTtlMs)
        {
            if (vks == null)
            {
                return;
            }
            List<int> vkList = new List<int>();
            foreach (int vk in vks)
            {
                vkList.Add(vk);
            }
            if (vkList.Count == 0)
            {
                return;
            }
            long now = GetNowMs();
            long expiry = now + (ttlMs > 0 ? ttlMs : 0);
            lock (_synthLock)
            {
                PruneExpiredSyntheticallyReleasedLocked(now);
                for (int i = 0; i < vkList.Count; i++)
                {
                    _syntheticallyReleased[vkList[i]] = expiry;
                }
            }
        }

        private void ClearSyntheticallyReleased(int vk)
        {
            lock (_synthLock)
            {
                if (_syntheticallyReleased.Count > 0)
                {
                    _syntheticallyReleased.Remove(vk);
                }
            }
        }

        private void RefreshSyntheticallyReleased(int ttlMs = SyntheticReleaseTtlMs)
        {
            lock (_synthLock)
            {
                if (_syntheticallyReleased.Count == 0)
                {
                    return;
                }
                long now = GetNowMs();
                PruneExpiredSyntheticallyReleasedLocked(now);
                if (_syntheticallyReleased.Count == 0)
                {
                    return;
                }
                long newExpiry = now + (ttlMs > 0 ? ttlMs : 0);
                List<int> activeKeys = new List<int>(_syntheticallyReleased.Keys);
                for (int i = 0; i < activeKeys.Count; i++)
                {
                    _syntheticallyReleased[activeKeys[i]] = newExpiry;
                }
            }
        }

        private HashSet<int> GetActiveSyntheticallyReleased(long now)
        {
            lock (_synthLock)
            {
                if (_syntheticallyReleased.Count == 0)
                {
                    return null;
                }
                PruneExpiredSyntheticallyReleasedLocked(now);
                if (_syntheticallyReleased.Count == 0)
                {
                    return null;
                }
                return new HashSet<int>(_syntheticallyReleased.Keys);
            }
        }

        private void PruneExpiredSyntheticallyReleasedLocked(long now)
        {
            if (_syntheticallyReleased.Count == 0)
            {
                return;
            }
            List<int> expired = null;
            foreach (KeyValuePair<int, long> kv in _syntheticallyReleased)
            {
                if (now >= kv.Value)
                {
                    if (expired == null)
                    {
                        expired = new List<int>();
                    }
                    expired.Add(kv.Key);
                }
            }
            if (expired != null)
            {
                for (int i = 0; i < expired.Count; i++)
                {
                    _syntheticallyReleased.Remove(expired[i]);
                }
            }
        }

        public Dictionary<string, object> UpdateConfig(
            string toggleChord,
            string mode1,
            string mode2,
            string mode3,
            bool paused,
            string paste1 = null,
            string paste2 = null,
            string paste3 = null,
            string mode4 = null,
            string positionLeft = null,
            string positionTop = null,
            string positionRight = null)
        {
            HotkeyConfigSnapshot current = _config;
            string effToggle = toggleChord != null ? toggleChord : (current != null && current.ToggleChord != null ? current.ToggleChord.Raw : "Ctrl+Alt");
            string effMode1 = mode1 != null ? mode1 : (current != null && current.Mode1 != null ? current.Mode1.Raw : "Ctrl+Alt+1");
            string effMode2 = mode2 != null ? mode2 : (current != null && current.Mode2 != null ? current.Mode2.Raw : "Ctrl+Alt+2");
            string effMode3 = mode3 != null ? mode3 : (current != null && current.Mode3 != null ? current.Mode3.Raw : "Ctrl+Alt+3");
            string effMode4 = mode4 != null ? mode4 : (current != null && current.Mode4 != null ? current.Mode4.Raw : "Ctrl+Alt+4");
            string effPaste1 = paste1 != null ? paste1 : (current != null && current.Paste1 != null ? current.Paste1.Raw : "Alt+1");
            string effPaste2 = paste2 != null ? paste2 : (current != null && current.Paste2 != null ? current.Paste2.Raw : "Alt+2");
            string effPaste3 = paste3 != null ? paste3 : (current != null && current.Paste3 != null ? current.Paste3.Raw : "Alt+3");
            string effPosLeft = positionLeft != null ? positionLeft : (current != null && current.PositionLeft != null ? current.PositionLeft.Raw : "Ctrl+Alt+Left");
            string effPosTop = positionTop != null ? positionTop : (current != null && current.PositionTop != null ? current.PositionTop.Raw : "Ctrl+Alt+Up");
            string effPosRight = positionRight != null ? positionRight : (current != null && current.PositionRight != null ? current.PositionRight.Raw : "Ctrl+Alt+Right");

            HotkeyConfigSnapshot next = new HotkeyConfigSnapshot();
            next.ToggleChord = HotkeySpec.Parse(effToggle);
            next.Mode1 = HotkeySpec.Parse(effMode1);
            next.Mode2 = HotkeySpec.Parse(effMode2);
            next.Mode3 = HotkeySpec.Parse(effMode3);
            next.Mode4 = HotkeySpec.Parse(effMode4);
            next.Paste1 = HotkeySpec.Parse(effPaste1);
            next.Paste2 = HotkeySpec.Parse(effPaste2);
            next.Paste3 = HotkeySpec.Parse(effPaste3);
            next.PositionLeft = HotkeySpec.Parse(effPosLeft);
            next.PositionTop = HotkeySpec.Parse(effPosTop);
            next.PositionRight = HotkeySpec.Parse(effPosRight);
            next.Paused = paused;

            _config = next;

            Dictionary<string, object> summary = new Dictionary<string, object>();
            summary["toggleChord"] = next.ToggleChord.IsValid ? next.ToggleChord.Raw : string.Empty;
            summary["mode1"] = next.Mode1.IsValid ? next.Mode1.Raw : string.Empty;
            summary["mode2"] = next.Mode2.IsValid ? next.Mode2.Raw : string.Empty;
            summary["mode3"] = next.Mode3.IsValid ? next.Mode3.Raw : string.Empty;
            summary["mode4"] = next.Mode4.IsValid ? next.Mode4.Raw : string.Empty;
            summary["paste1"] = next.Paste1.IsValid ? next.Paste1.Raw : string.Empty;
            summary["paste2"] = next.Paste2.IsValid ? next.Paste2.Raw : string.Empty;
            summary["paste3"] = next.Paste3.IsValid ? next.Paste3.Raw : string.Empty;
            summary["positionLeft"] = next.PositionLeft.IsValid ? next.PositionLeft.Raw : string.Empty;
            summary["positionTop"] = next.PositionTop.IsValid ? next.PositionTop.Raw : string.Empty;
            summary["positionRight"] = next.PositionRight.IsValid ? next.PositionRight.Raw : string.Empty;
            summary["paused"] = next.Paused;
            return summary;
        }

        private static long GetNowMs()
        {
            return (Stopwatch.GetTimestamp() * 1000L) / Stopwatch.Frequency;
        }

        private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                try
                {
                    int msg = wParam.ToInt32();
                    bool isDown = (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN);
                    bool isUp = (msg == WM_KEYUP || msg == WM_SYSKEYUP);

                    if (isDown || isUp)
                    {
                        KBDLLHOOKSTRUCT info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
                        int vk = (int)(info.vkCode & 0xFF);
                        bool isInjected = (info.flags & LLKHF_INJECTED) != 0;

                        // Ignore ONLY Nook's own tagged SendInput keystrokes (never external
                        // RDP/Touch/AHK/StreamDeck/SendInput events whose key-ups must clear state)
                        if (isInjected && info.dwExtraInfo.ToUInt64() == (ulong)NookInjectedExtraInfo)
                        {
                            return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
                        }

                        // Ignore synthetic AltGr LCtrl (scanCode 0x21D = 541) so AltGr alone doesn't mimic Ctrl+Alt
                        if (vk == VK_LCONTROL && info.scanCode == 0x21D)
                        {
                            return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
                        }

                        bool suppress = ProcessKeyEvent(vk, isDown, isUp);
                        if (suppress)
                        {
                            return (IntPtr)1;
                        }
                    }
                }
                catch (Exception ex)
                {
                    Protocol.LogStderr("KeyboardHook callback error: " + ex.Message);
                }
            }

            return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        private bool ProcessKeyEvent(int vk, bool isDown, bool isUp)
        {
            HotkeyConfigSnapshot cfg = _config;

            // Reconcile potentially stale modifier flags (e.g. after Win+L or UAC secure desktop)
            ReconcileStaleModifiers(vk);

            // Track physical modifier states even while paused so unpausing has accurate state
            bool isModifierKey = UpdateModifierState(vk, isDown);

            if (cfg == null || cfg.Paused)
            {
                if (isUp && vk >= 0 && vk < 256)
                {
                    _keyDown[vk] = false;
                    _suppressedKeys[vk] = false;
                }
                else if (isDown && vk >= 0 && vk < 256)
                {
                    _keyDown[vk] = true;
                }
                _chordActive = false;
                _chordPolluted = false;
                _altComboFired = false;
                return false;
            }

            HotkeyModifiers curMods = GetCurrentModifiers();

            if (isDown)
            {
                bool wasAlreadyDown = (vk >= 0 && vk < 256) && _keyDown[vk];
                if (vk >= 0 && vk < 256)
                {
                    _keyDown[vk] = true;
                }

                // 1. Check non-modifier trigger combos (mode1..4, paste1..3, position, and non-modifier toggleChord)
                if (!isModifierKey)
                {
                    // If this key was already suppressed on initial down, keep suppressing auto-repeat
                    if (wasAlreadyDown && vk >= 0 && vk < 256 && _suppressedKeys[vk])
                    {
                        _chordPolluted = true;
                        _chordActive = false;
                        return true;
                    }

                    string matchedAction = null;
                    if (!wasAlreadyDown)
                    {
                        matchedAction = MatchComboHotkey(cfg, curMods, vk);
                    }

                    if (matchedAction != null)
                    {
                        RefreshSyntheticallyReleased();
                        _chordPolluted = true;
                        _chordActive = false;
                        if ((curMods & HotkeyModifiers.Alt) != HotkeyModifiers.None)
                        {
                            _altComboFired = true;
                            if (IsAsyncKeyDown(VK_LMENU) || IsAsyncKeyDown(VK_RMENU))
                            {
                                SendAltMenuMask();
                            }
                        }
                        if (vk >= 0 && vk < 256)
                        {
                            _suppressedKeys[vk] = true;
                        }
                        EmitHotkeyAsync(matchedAction);
                        return true;
                    }

                    // Any non-modifier key pressed while any toggle-chord modifier is held pollutes the chord!
                    if (cfg.ToggleChord != null && cfg.ToggleChord.IsValid && cfg.ToggleChord.IsModifierOnly)
                    {
                        if ((curMods & cfg.ToggleChord.Modifiers) != HotkeyModifiers.None || _chordActive)
                        {
                            _chordPolluted = true;
                            _chordActive = false;
                        }
                    }
                }
                else
                {
                    // Modifier key pressed: update modifier-only toggle chord state
                    if (cfg.ToggleChord != null && cfg.ToggleChord.IsValid && cfg.ToggleChord.IsModifierOnly)
                    {
                        HotkeyModifiers reqMods = cfg.ToggleChord.Modifiers;
                        if ((curMods & ~reqMods) != HotkeyModifiers.None)
                        {
                            // An unrelated modifier (e.g. Shift or Win) was pressed
                            _chordPolluted = true;
                            _chordActive = false;
                        }
                        else if (!_chordPolluted && curMods == reqMods && !_chordActive)
                        {
                            _chordActive = true;
                            _chordStartMs = GetNowMs();
                        }
                    }
                }
            }
            else if (isUp)
            {
                bool wasSuppressed = false;
                if (vk >= 0 && vk < 256)
                {
                    _keyDown[vk] = false;
                    wasSuppressed = _suppressedKeys[vk];
                    _suppressedKeys[vk] = false;
                }

                if ((vk == VK_LMENU || vk == VK_RMENU) && _altComboFired)
                {
                    if (IsAsyncKeyDown(VK_LMENU) || IsAsyncKeyDown(VK_RMENU))
                    {
                        SendAltMenuMask();
                    }
                    if (!_lAlt && !_rAlt)
                    {
                        _altComboFired = false;
                    }
                }

                if (cfg.ToggleChord != null && cfg.ToggleChord.IsValid && cfg.ToggleChord.IsModifierOnly)
                {
                    HotkeyModifiers reqMods = cfg.ToggleChord.Modifiers;
                    // Fire only when ALL required modifiers of the chord have been released
                    if ((curMods & reqMods) == HotkeyModifiers.None)
                    {
                        if (_chordActive && !_chordPolluted)
                        {
                            long elapsed = GetNowMs() - _chordStartMs;
                            if (elapsed >= 0 && elapsed <= MaxChordDurationMs)
                            {
                                EmitHotkeyAsync("toggle-notch");
                            }
                        }
                        _chordActive = false;
                        _chordPolluted = false;
                    }
                }

                if (wasSuppressed)
                {
                    return true;
                }
            }

            return false;
        }

        private string MatchComboHotkey(HotkeyConfigSnapshot cfg, HotkeyModifiers curMods, int vk)
        {
            if (MatchesSpec(cfg.Mode1, curMods, vk)) return "mode-1";
            if (MatchesSpec(cfg.Mode2, curMods, vk)) return "mode-2";
            if (MatchesSpec(cfg.Mode3, curMods, vk)) return "mode-3";
            if (MatchesSpec(cfg.Mode4, curMods, vk)) return "mode-4";
            if (MatchesSpec(cfg.Paste1, curMods, vk)) return "paste-1";
            if (MatchesSpec(cfg.Paste2, curMods, vk)) return "paste-2";
            if (MatchesSpec(cfg.Paste3, curMods, vk)) return "paste-3";
            if (MatchesSpec(cfg.PositionLeft, curMods, vk)) return "position-left";
            if (MatchesSpec(cfg.PositionTop, curMods, vk)) return "position-top";
            if (MatchesSpec(cfg.PositionRight, curMods, vk)) return "position-right";
            if (cfg.ToggleChord != null && cfg.ToggleChord.IsValid && !cfg.ToggleChord.IsModifierOnly)
            {
                if (MatchesSpec(cfg.ToggleChord, curMods, vk)) return "toggle-notch";
            }
            return null;
        }

        private static bool MatchesSpec(HotkeySpec spec, HotkeyModifiers curMods, int vk)
        {
            if (spec == null || !spec.IsValid || spec.IsModifierOnly) return false;
            return spec.TriggerVk == vk && spec.Modifiers == curMods;
        }

        private bool UpdateModifierState(int vk, bool isDown)
        {
            switch (vk)
            {
                case VK_LCONTROL:
                    _lCtrl = isDown;
                    break;
                case VK_RCONTROL:
                    _rCtrl = isDown;
                    break;
                case VK_LMENU:
                    _lAlt = isDown;
                    break;
                case VK_RMENU:
                    _rAlt = isDown;
                    break;
                case VK_LSHIFT:
                    _lShift = isDown;
                    break;
                case VK_RSHIFT:
                    _rShift = isDown;
                    break;
                case VK_LWIN:
                    _lWin = isDown;
                    break;
                case VK_RWIN:
                    _rWin = isDown;
                    break;
                default:
                    return false;
            }
            ClearSyntheticallyReleased(vk);
            return true;
        }

        private void ReconcileStaleModifiers(int currentVk)
        {
            HashSet<int> synthActive = GetActiveSyntheticallyReleased(GetNowMs());

            if (_lCtrl && currentVk != VK_LCONTROL && !IsAsyncKeyDown(VK_LCONTROL) && (synthActive == null || !synthActive.Contains(VK_LCONTROL))) _lCtrl = false;
            if (_rCtrl && currentVk != VK_RCONTROL && !IsAsyncKeyDown(VK_RCONTROL) && (synthActive == null || !synthActive.Contains(VK_RCONTROL))) _rCtrl = false;
            if (_lAlt && currentVk != VK_LMENU && !IsAsyncKeyDown(VK_LMENU) && (synthActive == null || !synthActive.Contains(VK_LMENU))) _lAlt = false;
            if (_rAlt && currentVk != VK_RMENU && !IsAsyncKeyDown(VK_RMENU) && (synthActive == null || !synthActive.Contains(VK_RMENU))) _rAlt = false;
            if (_lShift && currentVk != VK_LSHIFT && !IsAsyncKeyDown(VK_LSHIFT) && (synthActive == null || !synthActive.Contains(VK_LSHIFT))) _lShift = false;
            if (_rShift && currentVk != VK_RSHIFT && !IsAsyncKeyDown(VK_RSHIFT) && (synthActive == null || !synthActive.Contains(VK_RSHIFT))) _rShift = false;
            if (_lWin && currentVk != VK_LWIN && !IsAsyncKeyDown(VK_LWIN) && (synthActive == null || !synthActive.Contains(VK_LWIN))) _lWin = false;
            if (_rWin && currentVk != VK_RWIN && !IsAsyncKeyDown(VK_RWIN) && (synthActive == null || !synthActive.Contains(VK_RWIN))) _rWin = false;
        }

        private static bool IsAsyncKeyDown(int vk)
        {
            return (GetAsyncKeyState(vk) & 0x8000) != 0;
        }

        private void SendAltMenuMask()
        {
            if (_hookHandle == IntPtr.Zero)
            {
                return;
            }
            INPUT[] inputs = new INPUT[2];
            inputs[0].type = INPUT_KEYBOARD;
            inputs[0].u.ki.wVk = VK_MENU_MASK;
            inputs[0].u.ki.wScan = 0;
            inputs[0].u.ki.dwFlags = 0u;
            inputs[0].u.ki.time = 0;
            inputs[0].u.ki.dwExtraInfo = new UIntPtr(NookInjectedExtraInfo);

            inputs[1].type = INPUT_KEYBOARD;
            inputs[1].u.ki.wVk = VK_MENU_MASK;
            inputs[1].u.ki.wScan = 0;
            inputs[1].u.ki.dwFlags = KEYEVENTF_KEYUP;
            inputs[1].u.ki.time = 0;
            inputs[1].u.ki.dwExtraInfo = new UIntPtr(NookInjectedExtraInfo);

            SendInput(2u, inputs, Marshal.SizeOf(typeof(INPUT)));
        }

        private HotkeyModifiers GetCurrentModifiers()
        {
            HotkeyModifiers mods = HotkeyModifiers.None;
            if (_lCtrl || _rCtrl) mods |= HotkeyModifiers.Ctrl;
            if (_lAlt || _rAlt) mods |= HotkeyModifiers.Alt;
            if (_lShift || _rShift) mods |= HotkeyModifiers.Shift;
            if (_lWin || _rWin) mods |= HotkeyModifiers.Win;
            return mods;
        }

        private static void EmitHotkeyAsync(string action)
        {
            ThreadPool.QueueUserWorkItem(delegate(object state)
            {
                Dictionary<string, object> fields = new Dictionary<string, object>();
                fields["action"] = (string)state;
                Protocol.WriteEvent("hotkey", fields);
            }, action);
        }

        public void Dispose()
        {
            if (_hookHandle != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookHandle);
                _hookHandle = IntPtr.Zero;
            }
        }
    }
}
