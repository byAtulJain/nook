using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace NookBridge
{
    internal sealed class MediaAudioController : IDisposable
    {
        // Core Audio COM enums & interfaces
        private enum EDataFlow
        {
            eRender = 0,
            eCapture = 1,
            eAll = 2
        }

        private enum ERole
        {
            eConsole = 0,
            eMultimedia = 1,
            eCommunications = 2
        }

        private const uint CLSCTX_ALL = 23;
        private static readonly Guid CLSID_MMDeviceEnumerator = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
        private static readonly Guid IID_IAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");

        [ComImport]
        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceEnumerator
        {
            [PreserveSig]
            int EnumAudioEndpoints(EDataFlow dataFlow, uint dwStateMask, out IntPtr ppDevices);

            [PreserveSig]
            int GetDefaultAudioEndpoint(EDataFlow dataFlow, ERole role, out IMMDevice ppEndpoint);
        }

        [ComImport]
        [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDevice
        {
            [PreserveSig]
            int Activate(
                ref Guid iid,
                uint dwClsCtx,
                IntPtr pActivationParams,
                [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        }

        [ComImport]
        [Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioEndpointVolume
        {
            [PreserveSig]
            int RegisterControlChangeNotify(IntPtr pNotify);

            [PreserveSig]
            int UnregisterControlChangeNotify(IntPtr pNotify);

            [PreserveSig]
            int GetChannelCount(out uint pnChannelCount);

            [PreserveSig]
            int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);

            [PreserveSig]
            int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);

            [PreserveSig]
            int GetMasterVolumeLevel(out float pfLevelDB);

            [PreserveSig]
            int GetMasterVolumeLevelScalar(out float pfLevel);

            [PreserveSig]
            int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);

            [PreserveSig]
            int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);

            [PreserveSig]
            int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);

            [PreserveSig]
            int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);

            [PreserveSig]
            int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);

            [PreserveSig]
            int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
        }

        // SendInput fallback for media keys
        private const uint INPUT_KEYBOARD = 1;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const ushort VK_MEDIA_NEXT_TRACK = 0xB0;
        private const ushort VK_MEDIA_PREV_TRACK = 0xB1;
        private const ushort VK_MEDIA_PLAY_PAUSE = 0xB3;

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
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        private readonly object _audioLock = new object();
        private readonly object _mediaLock = new object();

        private GlobalSystemMediaTransportControlsSessionManager _sessionManager;
        private GlobalSystemMediaTransportControlsSession _attachedSession;
        private bool _smtcSupported;

        private const int ThumbDecodeMaxRetries = 4;
        private const ulong MaxThumbStreamBytes = 5UL * 1024UL * 1024UL;
        private const int MaxThumbPassthroughBytes = 512 * 1024;
        private const uint ThumbReadChunkBytes = 65536;

        private string _lastMediaSig = string.Empty;
        private string _lastAudioSig = string.Empty;
        private string _cachedThumbKey = string.Empty;
        private string _cachedThumbDataUrl;
        private int _cachedThumbFailCount;

        private int _mediaPollBusy;
        private int _audioPollBusy;
        private volatile bool _disposed;

        private System.Threading.Timer _mediaPollTimer;
        private System.Threading.Timer _audioPollTimer;

        public bool SmtcSupported
        {
            get { return _smtcSupported; }
        }

        public void Start()
        {
            // Initialize WinRT SMTC on an MTA worker thread so STA never deadlocks
            ManualResetEventSlim initDone = new ManualResetEventSlim(false);
            Thread initThread = new Thread(delegate()
            {
                try
                {
                    InitializeSmtcOnMta();
                }
                catch (Exception ex)
                {
                    Protocol.LogStderr("SMTC init failed: " + ex.Message);
                    _smtcSupported = false;
                }
                finally
                {
                    initDone.Set();
                }
            });
            initThread.IsBackground = true;
            initThread.SetApartmentState(ApartmentState.MTA);
            initThread.Start();
            initDone.Wait(2500);

            // Seed initial signatures without emitting spurious startup change events
            try
            {
                Dictionary<string, object> audio = GetAudioState();
                _lastAudioSig = BuildAudioSignature(audio);
            }
            catch (Exception ex)
            {
                Protocol.LogStderr("Initial audio read error: " + ex.Message);
            }

            if (_smtcSupported)
            {
                try
                {
                    Dictionary<string, object> media = GetMediaState();
                    _lastMediaSig = BuildMediaSignature(media);
                }
                catch (Exception ex)
                {
                    Protocol.LogStderr("Initial media read error: " + ex.Message);
                }
            }

            _audioPollTimer = new System.Threading.Timer(OnAudioPollTick, null, 1200, 1200);
            _mediaPollTimer = new System.Threading.Timer(OnMediaPollTick, null, 1500, 1500);
        }

        private void InitializeSmtcOnMta()
        {
            IAsyncOperation<GlobalSystemMediaTransportControlsSessionManager> op =
                GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
            GlobalSystemMediaTransportControlsSessionManager mgr;
            if (TryAwaitWinRT(op, 2000, out mgr) && mgr != null)
            {
                lock (_mediaLock)
                {
                    _sessionManager = mgr;
                    _smtcSupported = true;
                }
                try
                {
                    mgr.CurrentSessionChanged += OnCurrentSessionChanged;
                    AttachCurrentSession();
                }
                catch (Exception ex)
                {
                    Protocol.LogStderr("SMTC event attach error: " + ex.Message);
                }
            }
        }

        private void AttachCurrentSession()
        {
            lock (_mediaLock)
            {
                if (_attachedSession != null)
                {
                    try
                    {
                        _attachedSession.PlaybackInfoChanged -= OnSessionPlaybackInfoChanged;
                        _attachedSession.MediaPropertiesChanged -= OnSessionMediaPropertiesChanged;
                    }
                    catch
                    {
                        // Session may already be closed
                    }
                    _attachedSession = null;
                }

                if (_sessionManager != null)
                {
                    try
                    {
                        GlobalSystemMediaTransportControlsSession current = _sessionManager.GetCurrentSession();
                        if (current != null)
                        {
                            _attachedSession = current;
                            _attachedSession.PlaybackInfoChanged += OnSessionPlaybackInfoChanged;
                            _attachedSession.MediaPropertiesChanged += OnSessionMediaPropertiesChanged;
                        }
                    }
                    catch
                    {
                        // Ignore session query failure
                    }
                }
            }
        }

        private void OnCurrentSessionChanged(
            GlobalSystemMediaTransportControlsSessionManager sender,
            CurrentSessionChangedEventArgs args)
        {
            if (_disposed) return;
            ThreadPool.QueueUserWorkItem(delegate(object state)
            {
                AttachCurrentSession();
                PollMediaAndEmitIfChanged();
            });
        }

        private void OnSessionPlaybackInfoChanged(
            GlobalSystemMediaTransportControlsSession sender,
            PlaybackInfoChangedEventArgs args)
        {
            if (_disposed) return;
            ThreadPool.QueueUserWorkItem(delegate(object state)
            {
                PollMediaAndEmitIfChanged();
            });
        }

        private void OnSessionMediaPropertiesChanged(
            GlobalSystemMediaTransportControlsSession sender,
            MediaPropertiesChangedEventArgs args)
        {
            if (_disposed) return;
            ThreadPool.QueueUserWorkItem(delegate(object state)
            {
                PollMediaAndEmitIfChanged();
            });
        }

        private void OnMediaPollTick(object state)
        {
            if (_disposed || !_smtcSupported) return;
            PollMediaAndEmitIfChanged();
        }

        private void PollMediaAndEmitIfChanged()
        {
            if (_disposed || !_smtcSupported) return;
            if (Interlocked.CompareExchange(ref _mediaPollBusy, 1, 0) != 0)
            {
                return;
            }
            try
            {
                Dictionary<string, object> media = GetMediaState();
                string sig = BuildMediaSignature(media);
                if (!string.Equals(sig, _lastMediaSig, StringComparison.Ordinal))
                {
                    _lastMediaSig = sig;
                    Protocol.WriteEvent("media-changed", media);
                }
            }
            catch (Exception ex)
            {
                Protocol.LogStderr("Media poll error: " + ex.Message);
            }
            finally
            {
                Interlocked.Exchange(ref _mediaPollBusy, 0);
            }
        }

        public Dictionary<string, object> GetMediaState()
        {
            if (Thread.CurrentThread.GetApartmentState() == ApartmentState.STA)
            {
                Dictionary<string, object> result = null;
                ManualResetEventSlim done = new ManualResetEventSlim(false);
                ThreadPool.QueueUserWorkItem(delegate(object state)
                {
                    try
                    {
                        result = ReadMediaStateOnMta();
                    }
                    finally
                    {
                        done.Set();
                    }
                });
                done.Wait(2200);
                return result ?? EmptyMediaState();
            }

            return ReadMediaStateOnMta();
        }

        private Dictionary<string, object> ReadMediaStateOnMta()
        {
            GlobalSystemMediaTransportControlsSessionManager mgr;
            lock (_mediaLock)
            {
                mgr = _sessionManager;
            }

            if (mgr == null)
            {
                return EmptyMediaState();
            }

            try
            {
                GlobalSystemMediaTransportControlsSession session = GetBestSession(mgr);
                if (session == null)
                {
                    lock (_mediaLock)
                    {
                        _cachedThumbKey = string.Empty;
                        _cachedThumbDataUrl = null;
                        _cachedThumbFailCount = 0;
                    }
                    return EmptyMediaState();
                }

                string rawAppId = string.Empty;
                try { rawAppId = session.SourceAppUserModelId ?? string.Empty; } catch { }
                string appName = CleanAppName(rawAppId);

                string status = "stopped";
                try
                {
                    GlobalSystemMediaTransportControlsSessionPlaybackInfo playback = session.GetPlaybackInfo();
                    if (playback != null)
                    {
                        if (playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
                        {
                            status = "playing";
                        }
                        else if (playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused)
                        {
                            status = "paused";
                        }
                        else
                        {
                            status = "stopped";
                        }
                    }
                }
                catch
                {
                    status = "stopped";
                }

                string title = string.Empty;
                string artist = string.Empty;
                string thumbnailDataUrl = null;

                GlobalSystemMediaTransportControlsSessionMediaProperties props;
                if (TryAwaitWinRT(session.TryGetMediaPropertiesAsync(), 1500, out props) && props != null)
                {
                    title = (props.Title ?? string.Empty).Trim();
                    artist = (props.Artist ?? string.Empty).Trim();
                    if (string.IsNullOrEmpty(artist))
                    {
                        artist = (props.AlbumArtist ?? string.Empty).Trim();
                    }

                    string thumbKey = appName + "\n" + title + "\n" + artist;
                    bool shouldTryReadThumb = false;
                    lock (_mediaLock)
                    {
                        if (!string.Equals(_cachedThumbKey, thumbKey, StringComparison.Ordinal))
                        {
                            _cachedThumbKey = thumbKey;
                            _cachedThumbDataUrl = null;
                            _cachedThumbFailCount = 0;
                        }

                        if (!string.IsNullOrEmpty(_cachedThumbDataUrl))
                        {
                            thumbnailDataUrl = _cachedThumbDataUrl;
                        }
                        else if (_cachedThumbFailCount < ThumbDecodeMaxRetries)
                        {
                            shouldTryReadThumb = true;
                        }
                    }

                    if (shouldTryReadThumb)
                    {
                        IRandomAccessStreamReference thumbRef = null;
                        try
                        {
                            thumbRef = props.Thumbnail;
                        }
                        catch
                        {
                            thumbRef = null;
                        }

                        if (thumbRef != null)
                        {
                            thumbnailDataUrl = ReadThumbnailDataUrl(thumbRef);
                            lock (_mediaLock)
                            {
                                if (string.Equals(_cachedThumbKey, thumbKey, StringComparison.Ordinal))
                                {
                                    if (!string.IsNullOrEmpty(thumbnailDataUrl))
                                    {
                                        _cachedThumbDataUrl = thumbnailDataUrl;
                                        _cachedThumbFailCount = 0;
                                    }
                                    else
                                    {
                                        _cachedThumbFailCount++;
                                    }
                                }
                            }
                        }
                    }
                }

                bool hasInfo = !string.IsNullOrEmpty(title) || !string.IsNullOrEmpty(artist) || status == "playing" || status == "paused";
                Dictionary<string, object> state = new Dictionary<string, object>();
                state["available"] = hasInfo;
                state["title"] = title;
                state["artist"] = artist;
                state["appName"] = appName;
                state["status"] = status;
                if (!string.IsNullOrEmpty(thumbnailDataUrl))
                {
                    state["thumbnailDataUrl"] = thumbnailDataUrl;
                }
                return state;
            }
            catch (Exception ex)
            {
                Protocol.LogStderr("ReadMediaStateOnMta error: " + ex.Message);
                return EmptyMediaState();
            }
        }

        private static GlobalSystemMediaTransportControlsSession GetBestSession(GlobalSystemMediaTransportControlsSessionManager mgr)
        {
            GlobalSystemMediaTransportControlsSession current = null;
            try
            {
                current = mgr.GetCurrentSession();
            }
            catch
            {
                current = null;
            }

            if (current != null)
            {
                return current;
            }

            try
            {
                IReadOnlyList<GlobalSystemMediaTransportControlsSession> sessions = mgr.GetSessions();
                if (sessions != null && sessions.Count > 0)
                {
                    for (int i = 0; i < sessions.Count; i++)
                    {
                        GlobalSystemMediaTransportControlsSession s = sessions[i];
                        try
                        {
                            GlobalSystemMediaTransportControlsSessionPlaybackInfo p = s.GetPlaybackInfo();
                            if (p != null && p.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
                            {
                                return s;
                            }
                        }
                        catch
                        {
                            // Ignore closed session
                        }
                    }
                    return sessions[0];
                }
            }
            catch
            {
                // Ignore
            }

            return null;
        }

        private static string ReadThumbnailDataUrl(IRandomAccessStreamReference thumbRef)
        {
            if (thumbRef == null) return null;
            try
            {
                IRandomAccessStreamWithContentType winrtStream;
                if (!TryAwaitWinRT(thumbRef.OpenReadAsync(), 1500, out winrtStream) || winrtStream == null)
                {
                    return null;
                }

                byte[] bytes;
                using (winrtStream)
                {
                    ulong streamSize = winrtStream.Size;
                    if (streamSize > MaxThumbStreamBytes)
                    {
                        return null;
                    }

                    uint targetBytes = streamSize > 0 ? (uint)streamSize : (uint)MaxThumbStreamBytes;
                    int initialCap = streamSize > 0 ? (int)Math.Min(streamSize, 262144UL) : (int)ThumbReadChunkBytes;
                    using (DataReader reader = new DataReader(winrtStream.GetInputStreamAt(0)))
                    using (MemoryStream acc = new MemoryStream(initialCap))
                    {
                        DateTime deadline = DateTime.UtcNow.AddMilliseconds(1500);
                        while ((uint)acc.Length < targetBytes)
                        {
                            int remainingMs = (int)(deadline - DateTime.UtcNow).TotalMilliseconds;
                            if (remainingMs <= 0)
                            {
                                return null;
                            }

                            uint toRead = Math.Min(ThumbReadChunkBytes, targetBytes - (uint)acc.Length);
                            uint loaded;
                            if (!TryAwaitWinRT<uint>(reader.LoadAsync(toRead), remainingMs, out loaded))
                            {
                                return null;
                            }
                            if (loaded == 0)
                            {
                                break;
                            }

                            byte[] chunk = new byte[loaded];
                            reader.ReadBytes(chunk);
                            acc.Write(chunk, 0, chunk.Length);
                        }

                        if (acc.Length == 0 || (streamSize == 0 && (ulong)acc.Length >= MaxThumbStreamBytes))
                        {
                            return null;
                        }
                        bytes = acc.ToArray();
                    }
                }

                return RenderImageBytesToThumbnailDataUrl(bytes, 128);
            }
            catch
            {
                return null;
            }
        }

        private static string DetectImageMime(byte[] raw)
        {
            if (raw == null || raw.Length < 2) return null;
            if (raw.Length >= 8
                && raw[0] == 0x89 && raw[1] == 0x50 && raw[2] == 0x4E && raw[3] == 0x47
                && raw[4] == 0x0D && raw[5] == 0x0A && raw[6] == 0x1A && raw[7] == 0x0A)
            {
                return "image/png";
            }
            if (raw.Length >= 3 && raw[0] == 0xFF && raw[1] == 0xD8 && raw[2] == 0xFF)
            {
                return "image/jpeg";
            }
            if (raw.Length >= 12
                && raw[0] == (byte)'R' && raw[1] == (byte)'I' && raw[2] == (byte)'F' && raw[3] == (byte)'F'
                && raw[8] == (byte)'W' && raw[9] == (byte)'E' && raw[10] == (byte)'B' && raw[11] == (byte)'P')
            {
                return "image/webp";
            }
            if (raw.Length >= 4
                && raw[0] == (byte)'G' && raw[1] == (byte)'I' && raw[2] == (byte)'F' && raw[3] == (byte)'8')
            {
                return "image/gif";
            }
            if (raw[0] == (byte)'B' && raw[1] == (byte)'M')
            {
                return "image/bmp";
            }
            return null;
        }

        private static string TryEncodeRawThumbnailFallback(byte[] raw)
        {
            if (raw == null || raw.Length == 0 || raw.Length > MaxThumbPassthroughBytes)
            {
                return null;
            }
            string mime = DetectImageMime(raw);
            if (mime == null)
            {
                return null;
            }
            return "data:" + mime + ";base64," + Convert.ToBase64String(raw);
        }

        internal static string RenderImageBytesToThumbnailDataUrl(byte[] bytes, int maxDim = 128)
        {
            if (bytes == null || bytes.Length == 0) return null;
            try
            {
                using (MemoryStream ms = new MemoryStream(bytes))
                using (Image img = Image.FromStream(ms))
                {
                    int w = img.Width;
                    int h = img.Height;
                    if (w > 0 && h > 0)
                    {
                        int outW = w;
                        int outH = h;
                        if (w > maxDim || h > maxDim)
                        {
                            double scale = Math.Min((double)maxDim / (double)w, (double)maxDim / (double)h);
                            outW = Math.Max(1, (int)Math.Round(w * scale));
                            outH = Math.Max(1, (int)Math.Round(h * scale));
                        }

                        using (Bitmap resized = new Bitmap(outW, outH, PixelFormat.Format32bppArgb))
                        {
                            using (Graphics g = Graphics.FromImage(resized))
                            {
                                g.Clear(Color.Transparent);
                                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                                g.SmoothingMode = SmoothingMode.HighQuality;
                                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                                g.DrawImage(img, 0, 0, outW, outH);
                            }
                            using (MemoryStream outMs = new MemoryStream())
                            {
                                resized.Save(outMs, ImageFormat.Png);
                                return "data:image/png;base64," + Convert.ToBase64String(outMs.ToArray());
                            }
                        }
                    }
                }
            }
            catch
            {
                // GDI+ cannot decode WebP (frequently served by YouTube/Chrome/Edge SMTC);
                // fall through to safe magic-byte passthrough below.
            }

            return TryEncodeRawThumbnailFallback(bytes);
        }

        public Dictionary<string, object> MediaControl(string action)
        {
            string normalized = (action ?? string.Empty).Trim().ToLowerInvariant();
            bool usedSmtc = false;

            if (Thread.CurrentThread.GetApartmentState() == ApartmentState.STA)
            {
                ManualResetEventSlim done = new ManualResetEventSlim(false);
                ThreadPool.QueueUserWorkItem(delegate(object state)
                {
                    try
                    {
                        usedSmtc = TryExecuteSmtcControl(normalized);
                    }
                    finally
                    {
                        done.Set();
                    }
                });
                done.Wait(1800);
            }
            else
            {
                usedSmtc = TryExecuteSmtcControl(normalized);
            }

            if (!usedSmtc)
            {
                SendMediaKeyFallback(normalized);
            }

            // Trigger a quick delayed poll so media-changed event reflects new state rapidly
            ThreadPool.QueueUserWorkItem(delegate(object state)
            {
                Thread.Sleep(180);
                PollMediaAndEmitIfChanged();
            });

            Dictionary<string, object> res = new Dictionary<string, object>();
            res["action"] = normalized;
            res["usedSmtc"] = usedSmtc;
            return res;
        }

        private bool TryExecuteSmtcControl(string action)
        {
            GlobalSystemMediaTransportControlsSessionManager mgr;
            lock (_mediaLock)
            {
                mgr = _sessionManager;
            }
            if (mgr == null) return false;

            try
            {
                GlobalSystemMediaTransportControlsSession session = GetBestSession(mgr);
                if (session == null) return false;

                bool ok = false;
                if (action == "play-pause" || action == "toggle" || action == "playpause")
                {
                    TryAwaitWinRT(session.TryTogglePlayPauseAsync(), 1200, out ok);
                }
                else if (action == "play")
                {
                    TryAwaitWinRT(session.TryPlayAsync(), 1200, out ok);
                }
                else if (action == "pause")
                {
                    TryAwaitWinRT(session.TryPauseAsync(), 1200, out ok);
                }
                else if (action == "next" || action == "skip-next")
                {
                    TryAwaitWinRT(session.TrySkipNextAsync(), 1200, out ok);
                }
                else if (action == "previous" || action == "prev" || action == "skip-previous")
                {
                    TryAwaitWinRT(session.TrySkipPreviousAsync(), 1200, out ok);
                }
                return ok;
            }
            catch
            {
                return false;
            }
        }

        private static void SendMediaKeyFallback(string action)
        {
            ushort vk = 0;
            if (action == "play-pause" || action == "toggle" || action == "playpause" || action == "play" || action == "pause")
            {
                vk = VK_MEDIA_PLAY_PAUSE;
            }
            else if (action == "next" || action == "skip-next")
            {
                vk = VK_MEDIA_NEXT_TRACK;
            }
            else if (action == "previous" || action == "prev" || action == "skip-previous")
            {
                vk = VK_MEDIA_PREV_TRACK;
            }

            if (vk == 0) return;

            INPUT[] inputs = new INPUT[2];
            inputs[0].type = INPUT_KEYBOARD;
            inputs[0].u.ki.wVk = vk;
            inputs[0].u.ki.dwFlags = 0;

            inputs[1].type = INPUT_KEYBOARD;
            inputs[1].u.ki.wVk = vk;
            inputs[1].u.ki.dwFlags = KEYEVENTF_KEYUP;

            SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
        }

        private static Dictionary<string, object> EmptyMediaState()
        {
            Dictionary<string, object> state = new Dictionary<string, object>();
            state["available"] = false;
            state["title"] = string.Empty;
            state["artist"] = string.Empty;
            state["appName"] = string.Empty;
            state["status"] = "stopped";
            return state;
        }

        private static string CleanAppName(string aumid)
        {
            if (string.IsNullOrWhiteSpace(aumid)) return string.Empty;
            string lower = aumid.ToLowerInvariant();
            if (lower.IndexOf("spotify", StringComparison.Ordinal) >= 0) return "Spotify";
            if (lower.IndexOf("chrome", StringComparison.Ordinal) >= 0) return "Chrome";
            if (lower.IndexOf("msedge", StringComparison.Ordinal) >= 0 || lower.IndexOf("microsoftedge", StringComparison.Ordinal) >= 0) return "Edge";
            if (lower.IndexOf("firefox", StringComparison.Ordinal) >= 0) return "Firefox";
            if (lower.IndexOf("brave", StringComparison.Ordinal) >= 0) return "Brave";
            if (lower.IndexOf("opera", StringComparison.Ordinal) >= 0) return "Opera";
            if (lower.IndexOf("vlc", StringComparison.Ordinal) >= 0) return "VLC";
            if (lower.IndexOf("zunemusic", StringComparison.Ordinal) >= 0 || lower.IndexOf("windowsmedia", StringComparison.Ordinal) >= 0) return "Media Player";
            if (lower.IndexOf("applemusic", StringComparison.Ordinal) >= 0 || lower.IndexOf("itunes", StringComparison.Ordinal) >= 0) return "Apple Music";
            if (lower.IndexOf("youtube", StringComparison.Ordinal) >= 0) return "YouTube";
            if (lower.IndexOf("foobar", StringComparison.Ordinal) >= 0) return "foobar2000";
            if (lower.IndexOf("tidal", StringComparison.Ordinal) >= 0) return "TIDAL";

            string cleaned = aumid;
            int bang = cleaned.IndexOf('!');
            if (bang > 0) cleaned = cleaned.Substring(0, bang);
            int underscore = cleaned.IndexOf('_');
            if (underscore > 0) cleaned = cleaned.Substring(0, underscore);
            if (cleaned.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            {
                cleaned = cleaned.Substring(0, cleaned.Length - 4);
            }
            int lastDot = cleaned.LastIndexOf('.');
            if (lastDot >= 0 && lastDot < cleaned.Length - 1)
            {
                cleaned = cleaned.Substring(lastDot + 1);
            }
            if (cleaned.Length > 0)
            {
                return char.ToUpperInvariant(cleaned[0]) + cleaned.Substring(1);
            }
            return aumid;
        }

        private static string BuildMediaSignature(Dictionary<string, object> media)
        {
            if (media == null) return string.Empty;
            object av, t, a, app, st, th;
            media.TryGetValue("available", out av);
            media.TryGetValue("title", out t);
            media.TryGetValue("artist", out a);
            media.TryGetValue("appName", out app);
            media.TryGetValue("status", out st);
            media.TryGetValue("thumbnailDataUrl", out th);
            string thSig = "0";
            string thStr = th as string;
            if (!string.IsNullOrEmpty(thStr))
            {
                using (SHA256 sha = SHA256.Create())
                {
                    byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(thStr));
                    thSig = thStr.Length.ToString() + ":" + BitConverter.ToString(hash, 0, 8).Replace("-", "").ToLowerInvariant();
                }
            }
            return string.Format("{0}|{1}|{2}|{3}|{4}|{5}", av, t, a, app, st, thSig);
        }

        private static bool TryAwaitWinRT<T>(IAsyncOperation<T> op, int timeoutMs, out T result)
        {
            result = default(T);
            if (op == null) return false;

            AsyncStatus initialStatus = op.Status;
            if (initialStatus == AsyncStatus.Completed)
            {
                result = op.GetResults();
                return true;
            }
            if (initialStatus == AsyncStatus.Error || initialStatus == AsyncStatus.Canceled)
            {
                return false;
            }

            object gate = new object();
            bool disposed = false;
            using (ManualResetEventSlim mre = new ManualResetEventSlim(false))
            {
                op.Completed = delegate(IAsyncOperation<T> asyncInfo, AsyncStatus status)
                {
                    lock (gate)
                    {
                        if (!disposed)
                        {
                            mre.Set();
                        }
                    }
                };

                bool signaled = mre.Wait(timeoutMs);
                lock (gate)
                {
                    disposed = true;
                }

                if (!signaled)
                {
                    return false;
                }

                if (op.Status == AsyncStatus.Completed)
                {
                    result = op.GetResults();
                    return true;
                }
                return false;
            }
        }

        // ==================== Windows Core Audio COM ====================

        private void OnAudioPollTick(object state)
        {
            if (_disposed) return;
            if (Interlocked.CompareExchange(ref _audioPollBusy, 1, 0) != 0)
            {
                return;
            }
            try
            {
                Dictionary<string, object> audio = GetAudioState();
                string sig = BuildAudioSignature(audio);
                if (!string.Equals(sig, _lastAudioSig, StringComparison.Ordinal))
                {
                    _lastAudioSig = sig;
                    Protocol.WriteEvent("audio-changed", audio);
                }
            }
            catch (Exception ex)
            {
                Protocol.LogStderr("Audio poll error: " + ex.Message);
            }
            finally
            {
                Interlocked.Exchange(ref _audioPollBusy, 0);
            }
        }

        public Dictionary<string, object> GetAudioState()
        {
            lock (_audioLock)
            {
                int volume = 0;
                bool speakerMuted = false;
                bool micMuted = false;
                bool hasMic = false;

                IMMDeviceEnumerator enumerator = CreateDeviceEnumerator();
                if (enumerator != null)
                {
                    try
                    {
                        IAudioEndpointVolume renderVol = ActivateEndpointVolume(enumerator, EDataFlow.eRender, ERole.eConsole);
                        if (renderVol == null)
                        {
                            renderVol = ActivateEndpointVolume(enumerator, EDataFlow.eRender, ERole.eMultimedia);
                        }
                        if (renderVol != null)
                        {
                            try
                            {
                                float scalar;
                                if (renderVol.GetMasterVolumeLevelScalar(out scalar) == 0)
                                {
                                    volume = Math.Max(0, Math.Min(100, (int)Math.Round(scalar * 100.0f)));
                                }
                                bool muted;
                                if (renderVol.GetMute(out muted) == 0)
                                {
                                    speakerMuted = muted;
                                }
                            }
                            finally
                            {
                                Marshal.ReleaseComObject(renderVol);
                            }
                        }

                        IAudioEndpointVolume captureVol = ActivateEndpointVolume(enumerator, EDataFlow.eCapture, ERole.eCommunications);
                        if (captureVol == null)
                        {
                            captureVol = ActivateEndpointVolume(enumerator, EDataFlow.eCapture, ERole.eConsole);
                        }
                        if (captureVol != null)
                        {
                            try
                            {
                                hasMic = true;
                                bool muted;
                                if (captureVol.GetMute(out muted) == 0)
                                {
                                    micMuted = muted;
                                }
                            }
                            finally
                            {
                                Marshal.ReleaseComObject(captureVol);
                            }
                        }
                    }
                    finally
                    {
                        Marshal.ReleaseComObject(enumerator);
                    }
                }

                Dictionary<string, object> state = new Dictionary<string, object>();
                state["volume"] = volume;
                state["speakerMuted"] = speakerMuted;
                state["micMuted"] = micMuted;
                state["hasMic"] = hasMic;
                return state;
            }
        }

        public Dictionary<string, object> SetVolume(int volume, bool? unmute)
        {
            int clamped = Math.Max(0, Math.Min(100, volume));
            lock (_audioLock)
            {
                IMMDeviceEnumerator enumerator = CreateDeviceEnumerator();
                if (enumerator != null)
                {
                    try
                    {
                        IAudioEndpointVolume renderVol = ActivateEndpointVolume(enumerator, EDataFlow.eRender, ERole.eConsole);
                        if (renderVol == null)
                        {
                            renderVol = ActivateEndpointVolume(enumerator, EDataFlow.eRender, ERole.eMultimedia);
                        }
                        if (renderVol != null)
                        {
                            try
                            {
                                Guid ctx = Guid.Empty;
                                renderVol.SetMasterVolumeLevelScalar(clamped / 100.0f, ref ctx);
                                if (unmute.HasValue && unmute.Value)
                                {
                                    renderVol.SetMute(false, ref ctx);
                                }
                            }
                            finally
                            {
                                Marshal.ReleaseComObject(renderVol);
                            }
                        }
                    }
                    finally
                    {
                        Marshal.ReleaseComObject(enumerator);
                    }
                }
            }

            return RefreshAndEmitAudioState();
        }

        public Dictionary<string, object> ToggleSpeakerMute(bool? explicitMute)
        {
            lock (_audioLock)
            {
                IMMDeviceEnumerator enumerator = CreateDeviceEnumerator();
                if (enumerator != null)
                {
                    try
                    {
                        IAudioEndpointVolume renderVol = ActivateEndpointVolume(enumerator, EDataFlow.eRender, ERole.eConsole);
                        if (renderVol == null)
                        {
                            renderVol = ActivateEndpointVolume(enumerator, EDataFlow.eRender, ERole.eMultimedia);
                        }
                        if (renderVol != null)
                        {
                            try
                            {
                                bool nextMute;
                                if (explicitMute.HasValue)
                                {
                                    nextMute = explicitMute.Value;
                                }
                                else
                                {
                                    bool current;
                                    renderVol.GetMute(out current);
                                    nextMute = !current;
                                }
                                Guid ctx = Guid.Empty;
                                renderVol.SetMute(nextMute, ref ctx);
                            }
                            finally
                            {
                                Marshal.ReleaseComObject(renderVol);
                            }
                        }
                    }
                    finally
                    {
                        Marshal.ReleaseComObject(enumerator);
                    }
                }
            }

            return RefreshAndEmitAudioState();
        }

        public Dictionary<string, object> ToggleMicMute(bool? explicitMute)
        {
            lock (_audioLock)
            {
                IMMDeviceEnumerator enumerator = CreateDeviceEnumerator();
                if (enumerator != null)
                {
                    try
                    {
                        IAudioEndpointVolume captureVol = ActivateEndpointVolume(enumerator, EDataFlow.eCapture, ERole.eCommunications);
                        if (captureVol == null)
                        {
                            captureVol = ActivateEndpointVolume(enumerator, EDataFlow.eCapture, ERole.eConsole);
                        }
                        if (captureVol != null)
                        {
                            try
                            {
                                bool nextMute;
                                if (explicitMute.HasValue)
                                {
                                    nextMute = explicitMute.Value;
                                }
                                else
                                {
                                    bool current;
                                    captureVol.GetMute(out current);
                                    nextMute = !current;
                                }
                                Guid ctx = Guid.Empty;
                                captureVol.SetMute(nextMute, ref ctx);
                            }
                            finally
                            {
                                Marshal.ReleaseComObject(captureVol);
                            }
                        }
                    }
                    finally
                    {
                        Marshal.ReleaseComObject(enumerator);
                    }
                }
            }

            return RefreshAndEmitAudioState();
        }

        private Dictionary<string, object> RefreshAndEmitAudioState()
        {
            Dictionary<string, object> audio = GetAudioState();
            string sig = BuildAudioSignature(audio);
            if (!string.Equals(sig, _lastAudioSig, StringComparison.Ordinal))
            {
                _lastAudioSig = sig;
                Protocol.WriteEvent("audio-changed", audio);
            }
            return audio;
        }

        private static string BuildAudioSignature(Dictionary<string, object> audio)
        {
            if (audio == null) return string.Empty;
            return string.Format("{0}|{1}|{2}|{3}",
                audio["volume"], audio["speakerMuted"], audio["micMuted"], audio["hasMic"]);
        }

        private static IMMDeviceEnumerator CreateDeviceEnumerator()
        {
            try
            {
                Type enumeratorType = Type.GetTypeFromCLSID(CLSID_MMDeviceEnumerator);
                if (enumeratorType == null) return null;
                return Activator.CreateInstance(enumeratorType) as IMMDeviceEnumerator;
            }
            catch
            {
                return null;
            }
        }

        private static IAudioEndpointVolume ActivateEndpointVolume(IMMDeviceEnumerator enumerator, EDataFlow flow, ERole role)
        {
            IMMDevice device = null;
            try
            {
                int hr = enumerator.GetDefaultAudioEndpoint(flow, role, out device);
                if (hr != 0 || device == null)
                {
                    return null;
                }

                Guid iid = IID_IAudioEndpointVolume;
                object raw;
                hr = device.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out raw);
                if (hr != 0 || raw == null)
                {
                    return null;
                }
                return raw as IAudioEndpointVolume;
            }
            catch
            {
                return null;
            }
            finally
            {
                if (device != null)
                {
                    Marshal.ReleaseComObject(device);
                }
            }
        }

        public void Dispose()
        {
            _disposed = true;
            if (_mediaPollTimer != null)
            {
                _mediaPollTimer.Dispose();
                _mediaPollTimer = null;
            }
            if (_audioPollTimer != null)
            {
                _audioPollTimer.Dispose();
                _audioPollTimer = null;
            }
            lock (_mediaLock)
            {
                if (_attachedSession != null)
                {
                    try
                    {
                        _attachedSession.PlaybackInfoChanged -= OnSessionPlaybackInfoChanged;
                        _attachedSession.MediaPropertiesChanged -= OnSessionMediaPropertiesChanged;
                    }
                    catch { }
                    _attachedSession = null;
                }
                if (_sessionManager != null)
                {
                    try
                    {
                        _sessionManager.CurrentSessionChanged -= OnCurrentSessionChanged;
                    }
                    catch { }
                    _sessionManager = null;
                }
            }
        }
    }
}
