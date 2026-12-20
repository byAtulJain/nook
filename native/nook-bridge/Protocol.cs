using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace NookBridge
{
    internal static class Protocol
    {
        private static readonly object WriteLock = new object();
        private static StreamWriter _stdout;
        private static JavaScriptSerializer _writerSerializer;
        private static JavaScriptSerializer _readerSerializer;

        public static void Initialize()
        {
            UTF8Encoding utf8NoBom = new UTF8Encoding(false);
            Stream rawOut = Console.OpenStandardOutput();
            _stdout = new StreamWriter(rawOut, utf8NoBom, 65536);
            _stdout.AutoFlush = true;

            // Prevent accidental Console.WriteLine calls from corrupting NDJSON stdout
            Console.SetOut(TextWriter.Null);
            Console.InputEncoding = utf8NoBom;

            _writerSerializer = new JavaScriptSerializer();
            _writerSerializer.MaxJsonLength = int.MaxValue;

            _readerSerializer = new JavaScriptSerializer();
            _readerSerializer.MaxJsonLength = int.MaxValue;
        }

        public static void WriteRaw(object payload)
        {
            lock (WriteLock)
            {
                if (_stdout == null)
                {
                    return;
                }
                try
                {
                    string json = _writerSerializer.Serialize(payload);
                    _stdout.WriteLine(json);
                }
                catch (Exception ex)
                {
                    LogStderr("Protocol.WriteRaw failed: " + ex.Message);
                }
            }
        }

        public static void WriteEvent(string eventName, Dictionary<string, object> fields)
        {
            Dictionary<string, object> envelope = new Dictionary<string, object>();
            envelope["event"] = eventName;
            if (fields != null)
            {
                foreach (KeyValuePair<string, object> kv in fields)
                {
                    envelope[kv.Key] = kv.Value;
                }
            }
            WriteRaw(envelope);
        }

        public static void WriteResponse(object id, string cmd, bool ok, object data, string error)
        {
            Dictionary<string, object> envelope = new Dictionary<string, object>();
            if (id != null)
            {
                envelope["id"] = id;
            }
            if (!string.IsNullOrEmpty(cmd))
            {
                envelope["cmd"] = cmd;
            }
            envelope["ok"] = ok;
            if (ok)
            {
                if (data != null)
                {
                    envelope["data"] = data;
                }
            }
            else
            {
                envelope["error"] = error ?? "Unknown error";
            }
            WriteRaw(envelope);
        }

        public static void WriteErrorEvent(string source, string message)
        {
            Dictionary<string, object> fields = new Dictionary<string, object>();
            fields["source"] = source ?? "bridge";
            fields["message"] = message ?? "Unknown error";
            WriteEvent("error", fields);
        }

        public static Dictionary<string, object> DeserializeLine(string line)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                return null;
            }
            object parsed = _readerSerializer.DeserializeObject(line);
            return parsed as Dictionary<string, object>;
        }

        public static string GetCommandName(Dictionary<string, object> msg)
        {
            if (msg == null) return string.Empty;
            string cmd = GetDirectString(msg, "cmd");
            if (!string.IsNullOrEmpty(cmd)) return cmd;
            cmd = GetDirectString(msg, "command");
            if (!string.IsNullOrEmpty(cmd)) return cmd;
            cmd = GetDirectString(msg, "type");
            return cmd ?? string.Empty;
        }

        public static object GetId(Dictionary<string, object> msg)
        {
            if (msg == null) return null;
            object val;
            if (msg.TryGetValue("id", out val))
            {
                return val;
            }
            return null;
        }

        private static bool TryGetValueNested(Dictionary<string, object> msg, string key, out object value)
        {
            value = null;
            if (msg == null) return false;
            if (msg.TryGetValue(key, out value) && value != null)
            {
                return true;
            }

            string[] containers = new string[] { "payload", "params", "data", "args" };
            for (int i = 0; i < containers.Length; i++)
            {
                object sub;
                if (msg.TryGetValue(containers[i], out sub))
                {
                    Dictionary<string, object> subDict = sub as Dictionary<string, object>;
                    if (subDict != null && subDict.TryGetValue(key, out value) && value != null)
                    {
                        return true;
                    }
                }
            }
            return false;
        }

        private static string GetDirectString(Dictionary<string, object> msg, string key)
        {
            object val;
            if (msg != null && msg.TryGetValue(key, out val) && val != null)
            {
                return Convert.ToString(val);
            }
            return null;
        }

        public static string GetString(Dictionary<string, object> msg, string key, string fallback)
        {
            object val;
            if (TryGetValueNested(msg, key, out val) && val != null)
            {
                return Convert.ToString(val);
            }
            return fallback;
        }

        public static bool HasKey(Dictionary<string, object> msg, string key)
        {
            object val;
            return TryGetValueNested(msg, key, out val);
        }

        public static bool GetBool(Dictionary<string, object> msg, string key, bool fallback)
        {
            object val;
            if (!TryGetValueNested(msg, key, out val) || val == null)
            {
                return fallback;
            }
            if (val is bool)
            {
                return (bool)val;
            }
            bool parsed;
            if (bool.TryParse(Convert.ToString(val), out parsed))
            {
                return parsed;
            }
            return fallback;
        }

        public static int GetInt(Dictionary<string, object> msg, string key, int fallback)
        {
            object val;
            if (!TryGetValueNested(msg, key, out val) || val == null)
            {
                return fallback;
            }
            if (val is int) return (int)val;
            if (val is long) return (int)(long)val;
            if (val is double) return (int)Math.Round((double)val);
            if (val is decimal) return (int)Math.Round((decimal)val);
            int parsed;
            if (int.TryParse(Convert.ToString(val), out parsed))
            {
                return parsed;
            }
            return fallback;
        }

        public static double GetDouble(Dictionary<string, object> msg, string key, double fallback)
        {
            object val;
            if (!TryGetValueNested(msg, key, out val) || val == null)
            {
                return fallback;
            }
            if (val is double) return (double)val;
            if (val is int) return (double)(int)val;
            if (val is long) return (double)(long)val;
            if (val is decimal) return (double)(decimal)val;
            if (val is float) return (double)(float)val;
            double parsed;
            if (double.TryParse(Convert.ToString(val), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out parsed))
            {
                return parsed;
            }
            return fallback;
        }

        public static bool IsExplicitNull(Dictionary<string, object> msg, string key)
        {
            if (msg == null) return false;
            object val;
            if (msg.TryGetValue(key, out val) && val == null)
            {
                return true;
            }
            string[] containers = new string[] { "payload", "params", "data", "args" };
            for (int i = 0; i < containers.Length; i++)
            {
                object sub;
                if (msg.TryGetValue(containers[i], out sub))
                {
                    Dictionary<string, object> subDict = sub as Dictionary<string, object>;
                    if (subDict != null && subDict.TryGetValue(key, out val) && val == null)
                    {
                        return true;
                    }
                }
            }
            return false;
        }

        public static Dictionary<string, object> GetDict(Dictionary<string, object> msg, string key)
        {
            object val;
            if (TryGetValueNested(msg, key, out val))
            {
                return val as Dictionary<string, object>;
            }
            return null;
        }

        public static IList GetList(Dictionary<string, object> msg, string key)
        {
            object val;
            if (TryGetValueNested(msg, key, out val))
            {
                return val as IList;
            }
            return null;
        }

        public static void LogStderr(string message)
        {
            try
            {
                Console.Error.WriteLine("[nook-bridge] " + message);
            }
            catch
            {
                // Ignore stderr failures
            }
        }
    }
}
