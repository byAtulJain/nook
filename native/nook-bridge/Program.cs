using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace NookBridge
{
    internal sealed class BridgeAppContext : ApplicationContext
    {
        private readonly Control _marshalControl;
        private readonly KeyboardHook _keyboardHook;
        private readonly OutsidePointerWatcher _outsideWatcher;
        private readonly WindowManager _windowManager;
        private readonly ClipboardWatcher _clipboardWatcher;
        private readonly MediaAudioController _mediaAudio;
        private readonly Stopwatch _uptime;
        private readonly Thread _stdinThread;
        private int _shuttingDown;

        public BridgeAppContext(string cacheDir, int ignorePid)
        {
            _uptime = Stopwatch.StartNew();

            // Hidden control on STA thread for cross-thread Invoke marshaling
            _marshalControl = new Control();
            IntPtr _ = _marshalControl.Handle;

            _keyboardHook = new KeyboardHook();
            bool hookActive = _keyboardHook.Start();

            _outsideWatcher = new OutsidePointerWatcher();

            _windowManager = new WindowManager(ignorePid);
            _windowManager.Start();

            _clipboardWatcher = new ClipboardWatcher(cacheDir, _windowManager, _keyboardHook);
            bool clipboardActive = _clipboardWatcher.Start();

            _mediaAudio = new MediaAudioController();
            _mediaAudio.Start();

            Dictionary<string, object> ready = new Dictionary<string, object>();
            ready["pid"] = Process.GetCurrentProcess().Id;
            ready["hookActive"] = hookActive;
            ready["clipboardActive"] = clipboardActive;
            ready["smtcSupported"] = _mediaAudio.SmtcSupported;
            Protocol.WriteEvent("ready", ready);

            _stdinThread = new Thread(StdinLoop);
            _stdinThread.IsBackground = true;
            _stdinThread.Name = "NookBridgeStdinReader";
            _stdinThread.Start();
        }

        private void StdinLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    if (Volatile.Read(ref _shuttingDown) != 0)
                    {
                        break;
                    }
                    if (string.IsNullOrWhiteSpace(line))
                    {
                        continue;
                    }
                    ProcessCommandLine(line);
                }
            }
            catch (Exception ex)
            {
                if (Volatile.Read(ref _shuttingDown) == 0)
                {
                    Protocol.LogStderr("StdinLoop error: " + ex.Message);
                }
            }
            finally
            {
                // Clean auto-exit when stdin hits EOF (parent Electron process closed/crashed)
                RequestExit();
            }
        }

        private void ProcessCommandLine(string line)
        {
            object id = null;
            string cmd = string.Empty;
            try
            {
                Dictionary<string, object> msg = Protocol.DeserializeLine(line);
                if (msg == null)
                {
                    Protocol.WriteResponse(null, null, false, null, "Invalid JSON command");
                    return;
                }

                id = Protocol.GetId(msg);
                cmd = Protocol.GetCommandName(msg).Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(cmd))
                {
                    Protocol.WriteResponse(id, null, false, null, "Missing cmd field");
                    return;
                }

                if (cmd == "shutdown")
                {
                    Dictionary<string, object> data = new Dictionary<string, object>();
                    data["shuttingDown"] = true;
                    Protocol.WriteResponse(id, cmd, true, data, null);
                    RequestExit();
                    return;
                }

                // Thread-safe commands that run directly on background thread (no STA stall)
                if (cmd == "ping")
                {
                    Dictionary<string, object> pong = new Dictionary<string, object>();
                    pong["pong"] = true;
                    pong["pid"] = Process.GetCurrentProcess().Id;
                    pong["uptimeMs"] = _uptime.ElapsedMilliseconds;
                    Protocol.WriteResponse(id, cmd, true, pong, null);
                    return;
                }

                if (cmd == "set-hotkeys")
                {
                    Dictionary<string, object> hkSource = Protocol.GetDict(msg, "hotkeys") ?? msg;
                    string toggleChord = Protocol.HasKey(hkSource, "toggleChord") ? Protocol.GetString(hkSource, "toggleChord", null) : null;
                    string mode1 = Protocol.HasKey(hkSource, "mode1") ? Protocol.GetString(hkSource, "mode1", null) : null;
                    string mode2 = Protocol.HasKey(hkSource, "mode2") ? Protocol.GetString(hkSource, "mode2", null) : null;
                    string mode3 = Protocol.HasKey(hkSource, "mode3") ? Protocol.GetString(hkSource, "mode3", null) : null;
                    string mode4 = Protocol.HasKey(hkSource, "mode4") ? Protocol.GetString(hkSource, "mode4", null) : null;
                    string paste1 = Protocol.HasKey(hkSource, "paste1") ? Protocol.GetString(hkSource, "paste1", null) : null;
                    string paste2 = Protocol.HasKey(hkSource, "paste2") ? Protocol.GetString(hkSource, "paste2", null) : null;
                    string paste3 = Protocol.HasKey(hkSource, "paste3") ? Protocol.GetString(hkSource, "paste3", null) : null;
                    string positionLeft = Protocol.HasKey(hkSource, "positionLeft") ? Protocol.GetString(hkSource, "positionLeft", null) : null;
                    string positionTop = Protocol.HasKey(hkSource, "positionTop") ? Protocol.GetString(hkSource, "positionTop", null) : null;
                    string positionRight = Protocol.HasKey(hkSource, "positionRight") ? Protocol.GetString(hkSource, "positionRight", null) : null;
                    bool paused = Protocol.GetBool(hkSource, "paused", false);
                    Dictionary<string, object> summary = _keyboardHook.UpdateConfig(
                        toggleChord,
                        mode1,
                        mode2,
                        mode3,
                        paused,
                        paste1,
                        paste2,
                        paste3,
                        mode4,
                        positionLeft,
                        positionTop,
                        positionRight);
                    Protocol.WriteResponse(id, cmd, true, summary, null);
                    return;
                }

                if (cmd == "get-media")
                {
                    Dictionary<string, object> media = _mediaAudio.GetMediaState();
                    Protocol.WriteResponse(id, cmd, true, media, null);
                    return;
                }

                if (cmd == "media-control")
                {
                    string action = Protocol.GetString(msg, "action", "play-pause");
                    Dictionary<string, object> res = _mediaAudio.MediaControl(action);
                    Protocol.WriteResponse(id, cmd, true, res, null);
                    return;
                }

                if (cmd == "get-audio")
                {
                    Dictionary<string, object> audio = _mediaAudio.GetAudioState();
                    Protocol.WriteResponse(id, cmd, true, audio, null);
                    return;
                }

                if (cmd == "set-volume")
                {
                    int volume = Protocol.HasKey(msg, "volume")
                        ? Protocol.GetInt(msg, "volume", 50)
                        : Protocol.GetInt(msg, "level", 50);
                    bool? unmute = Protocol.HasKey(msg, "unmute")
                        ? (bool?)Protocol.GetBool(msg, "unmute", false)
                        : null;
                    Dictionary<string, object> audio = _mediaAudio.SetVolume(volume, unmute);
                    Protocol.WriteResponse(id, cmd, true, audio, null);
                    return;
                }

                if (cmd == "toggle-speaker-mute")
                {
                    bool? explicitMute = Protocol.HasKey(msg, "muted")
                        ? (bool?)Protocol.GetBool(msg, "muted", false)
                        : null;
                    Dictionary<string, object> audio = _mediaAudio.ToggleSpeakerMute(explicitMute);
                    Protocol.WriteResponse(id, cmd, true, audio, null);
                    return;
                }

                if (cmd == "toggle-mic-mute")
                {
                    bool? explicitMute = Protocol.HasKey(msg, "muted")
                        ? (bool?)Protocol.GetBool(msg, "muted", false)
                        : null;
                    Dictionary<string, object> audio = _mediaAudio.ToggleMicMute(explicitMute);
                    Protocol.WriteResponse(id, cmd, true, audio, null);
                    return;
                }

                if (cmd == "lock-screen")
                {
                    bool locked = _windowManager.LockScreen();
                    Dictionary<string, object> data = new Dictionary<string, object>();
                    data["locked"] = locked;
                    Protocol.WriteResponse(id, cmd, true, data, null);
                    return;
                }

                if (cmd == "sample-pixel")
                {
                    int x = Protocol.GetInt(msg, "x", 0);
                    int y = Protocol.GetInt(msg, "y", 0);
                    Dictionary<string, object> sample = _windowManager.SamplePixel(x, y);
                    Protocol.WriteResponse(id, cmd, true, sample, null);
                    return;
                }

                if (cmd == "launch-app")
                {
                    string target = Protocol.GetString(msg, "target", string.Empty);
                    string arguments = Protocol.GetString(msg, "args", string.Empty);
                    _windowManager.LaunchApp(target, arguments);
                    Dictionary<string, object> data = new Dictionary<string, object>();
                    data["launched"] = true;
                    data["target"] = target;
                    Protocol.WriteResponse(id, cmd, true, data, null);
                    return;
                }

                if (cmd == "check-store-update")
                {
                    object reqId = id;
                    string reqCmd = cmd;
                    ThreadPool.QueueUserWorkItem(delegate(object state)
                    {
                        try
                        {
                            Dictionary<string, object> res = StoreUpdateController.CheckForStoreUpdates();
                            Protocol.WriteResponse(reqId, reqCmd, true, res, null);
                        }
                        catch (Exception ex)
                        {
                            Protocol.WriteResponse(reqId, reqCmd, false, null, ex.Message);
                        }
                    });
                    return;
                }

                if (cmd == "list-windows")
                {
                    List<Dictionary<string, object>> windows = _windowManager.ListOpenWindows();
                    Protocol.WriteResponse(id, cmd, true, windows, null);
                    return;
                }

                if (cmd == "focus-window")
                {
                    string hwnd = Protocol.GetString(msg, "hwnd", string.Empty);
                    bool focused = false;
                    InvokeOnSta(delegate()
                    {
                        focused = _windowManager.FocusWindow(hwnd);
                    });
                    Dictionary<string, object> data = new Dictionary<string, object>();
                    data["focused"] = focused;
                    data["hwnd"] = hwnd;
                    Protocol.WriteResponse(id, cmd, true, data, null);
                    return;
                }

                if (cmd == "set-clipboard")
                {
                    Dictionary<string, object> res = null;
                    Exception staEx = null;
                    InvokeOnSta(delegate()
                    {
                        try
                        {
                            res = _clipboardWatcher.SetClipboard(msg);
                        }
                        catch (Exception ex)
                        {
                            staEx = ex;
                        }
                    });
                    if (staEx != null)
                    {
                        Protocol.WriteResponse(id, cmd, false, null, staEx.Message);
                    }
                    else
                    {
                        Protocol.WriteResponse(id, cmd, true, res, null);
                    }
                    return;
                }

                if (cmd == "configure-overlay-window")
                {
                    Dictionary<string, object> res = _windowManager.ConfigureOverlayWindow(msg, _outsideWatcher);
                    Protocol.WriteResponse(id, cmd, true, res, null);
                    return;
                }

                if (cmd == "set-overlay-hit-rect")
                {
                    Dictionary<string, object> res = _windowManager.SetOverlayHitRect(msg, _outsideWatcher);
                    Protocol.WriteResponse(id, cmd, true, res, null);
                    return;
                }

                if (cmd == "set-overlay-input-focus")
                {
                    Dictionary<string, object> res = null;
                    Exception staEx = null;
                    InvokeOnSta(delegate()
                    {
                        try
                        {
                            res = _windowManager.SetOverlayInputFocus(msg);
                        }
                        catch (Exception ex)
                        {
                            staEx = ex;
                        }
                    });
                    if (staEx != null)
                    {
                        Protocol.WriteResponse(id, cmd, false, null, staEx.Message);
                    }
                    else
                    {
                        Protocol.WriteResponse(id, cmd, true, res, null);
                    }
                    return;
                }

                if (cmd == "set-watch-outside-rect")
                {
                    bool active = Protocol.GetBool(msg, "active", false);
                    Dictionary<string, object> res = null;
                    Exception staEx = null;
                    if (!active)
                    {
                        InvokeOnSta(delegate()
                        {
                            try
                            {
                                res = _outsideWatcher.ConfigureOnSta(false, 0, 0, 0, 0, 1.0, false, 0.0, IntPtr.Zero);
                            }
                            catch (Exception ex)
                            {
                                staEx = ex;
                            }
                        });
                    }
                    else
                    {
                        int left, top, right, bottom;
                        double scale, paddingDip;
                        bool autoFromOverlay;
                        IntPtr hwnd;
                        _windowManager.ResolveWatchRect(
                            msg,
                            out left,
                            out top,
                            out right,
                            out bottom,
                            out scale,
                            out autoFromOverlay,
                            out paddingDip,
                            out hwnd);

                        InvokeOnSta(delegate()
                        {
                            try
                            {
                                res = _outsideWatcher.ConfigureOnSta(
                                    true,
                                    left,
                                    top,
                                    right,
                                    bottom,
                                    scale,
                                    autoFromOverlay,
                                    paddingDip,
                                    hwnd);
                            }
                            catch (Exception ex)
                            {
                                staEx = ex;
                            }
                        });
                    }
                    if (staEx != null)
                    {
                        Protocol.WriteResponse(id, cmd, false, null, staEx.Message);
                    }
                    else
                    {
                        Protocol.WriteResponse(id, cmd, true, res, null);
                    }
                    return;
                }

                Protocol.WriteResponse(id, cmd, false, null, "Unknown command: " + cmd);
            }
            catch (Exception ex)
            {
                Protocol.WriteResponse(id, cmd, false, null, ex.Message);
            }
        }

        private void InvokeOnSta(Action action)
        {
            if (Volatile.Read(ref _shuttingDown) != 0)
            {
                return;
            }
            if (!_marshalControl.IsDisposed && _marshalControl.IsHandleCreated)
            {
                _marshalControl.Invoke(action);
            }
        }

        private void RequestExit()
        {
            if (Interlocked.Exchange(ref _shuttingDown, 1) != 0)
            {
                return;
            }

            try
            {
                if (!_marshalControl.IsDisposed && _marshalControl.IsHandleCreated)
                {
                    _marshalControl.BeginInvoke((Action)delegate()
                    {
                        ExitThread();
                    });
                    return;
                }
            }
            catch
            {
                // Fall back to direct exit
            }

            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                try { _mediaAudio.Dispose(); } catch { }
                try { _clipboardWatcher.Dispose(); } catch { }
                try { _windowManager.Dispose(); } catch { }
                try { _outsideWatcher.Dispose(); } catch { }
                try { _keyboardHook.Dispose(); } catch { }
                try { _marshalControl.Dispose(); } catch { }
            }
            base.Dispose(disposing);
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            WindowManager.EnablePerMonitorDpiAwareness();
            Protocol.Initialize();

            string cacheDir = Path.Combine(Path.GetTempPath(), "nook-clipboard-cache");
            int ignorePid = 0;

            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                if (string.Equals(arg, "--cache-dir", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    cacheDir = args[++i];
                }
                else if (string.Equals(arg, "--ignore-pid", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[++i], out parsed))
                    {
                        ignorePid = parsed;
                    }
                }
            }

            try
            {
                if (!Directory.Exists(cacheDir))
                {
                    Directory.CreateDirectory(cacheDir);
                }
            }
            catch (Exception ex)
            {
                Protocol.WriteErrorEvent("startup", "Failed to create cache dir: " + ex.Message);
            }

            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs e)
            {
                Protocol.WriteErrorEvent("sta-thread", e.Exception != null ? e.Exception.Message : "Unknown thread exception");
            };
            AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e)
            {
                Exception ex = e.ExceptionObject as Exception;
                Protocol.WriteErrorEvent("unhandled", ex != null ? ex.Message : "Unhandled domain exception");
            };

            try
            {
                using (BridgeAppContext context = new BridgeAppContext(cacheDir, ignorePid))
                {
                    Application.Run(context);
                }
                return 0;
            }
            catch (Exception ex)
            {
                Protocol.WriteErrorEvent("fatal", ex.Message);
                return 1;
            }
        }
    }
}
