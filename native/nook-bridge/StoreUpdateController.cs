using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Windows.Foundation;
using Windows.Services.Store;

namespace NookBridge
{
    [ComImport]
    [Guid("3E68D4BD-7135-4D10-8018-9FB6D9F33FA1")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IInitializeWithWindow
    {
        void Initialize(IntPtr hwnd);
    }

    internal static class StoreUpdateController
    {
        private const int ERROR_SUCCESS = 0;
        private const int ERROR_INSUFFICIENT_BUFFER = 122;
        private const int APPMODEL_ERROR_NO_PACKAGE = 15700;
        private const int StoreQueryTimeoutMs = 12000;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern int GetCurrentPackageFullName(ref uint packageFullNameLength, StringBuilder packageFullName);

        public static Dictionary<string, object> CheckForStoreUpdates()
        {
            string packageVersion;
            if (!TryGetCurrentPackageInfo(out packageVersion))
            {
                return BuildResult(false, false, false, 0, null, null);
            }

            Dictionary<string, object> result = null;
            ManualResetEventSlim done = new ManualResetEventSlim(false);

            Thread staThread = new Thread(delegate()
            {
                try
                {
                    result = QueryStoreUpdatesOnSta(packageVersion);
                }
                catch (Exception ex)
                {
                    result = BuildResult(true, false, false, 0, packageVersion, FormatExceptionMessage(ex));
                }
                finally
                {
                    done.Set();
                }
            });

            staThread.IsBackground = true;
            staThread.Name = "NookStoreUpdateCheck";
            staThread.SetApartmentState(ApartmentState.STA);
            staThread.Start();

            if (!done.Wait(StoreQueryTimeoutMs + 2000))
            {
                return BuildResult(
                    true,
                    false,
                    false,
                    0,
                    packageVersion,
                    "Microsoft Store update check timed out.");
            }

            return result ?? BuildResult(true, false, false, 0, packageVersion, "Store update check returned no result.");
        }

        private static bool TryGetCurrentPackageInfo(out string packageVersion)
        {
            packageVersion = null;
            try
            {
                uint length = 0;
                int rc = GetCurrentPackageFullName(ref length, null);
                if (rc == APPMODEL_ERROR_NO_PACKAGE)
                {
                    return false;
                }

                if (rc == ERROR_INSUFFICIENT_BUFFER && length > 0)
                {
                    StringBuilder sb = new StringBuilder((int)length);
                    rc = GetCurrentPackageFullName(ref length, sb);
                    if (rc == ERROR_SUCCESS)
                    {
                        packageVersion = ExtractPackageVersion(sb.ToString());
                        return true;
                    }
                    if (rc == APPMODEL_ERROR_NO_PACKAGE)
                    {
                        return false;
                    }
                }

                return rc == ERROR_SUCCESS;
            }
            catch
            {
                return false;
            }
        }

        private static string ExtractPackageVersion(string packageFullName)
        {
            if (string.IsNullOrEmpty(packageFullName))
            {
                return null;
            }
            string[] parts = packageFullName.Split('_');
            if (parts.Length >= 2 && !string.IsNullOrEmpty(parts[1]))
            {
                return parts[1];
            }
            return null;
        }

        private static Dictionary<string, object> QueryStoreUpdatesOnSta(string packageVersion)
        {
            Dictionary<string, object> result = null;
            int completed = 0;

            using (Form ownerForm = new Form())
            using (ApplicationContext loopContext = new ApplicationContext())
            using (System.Windows.Forms.Timer timeoutTimer = new System.Windows.Forms.Timer())
            {
                ownerForm.ShowInTaskbar = false;
                ownerForm.FormBorderStyle = FormBorderStyle.None;
                ownerForm.StartPosition = FormStartPosition.Manual;
                ownerForm.Location = new System.Drawing.Point(-32000, -32000);
                ownerForm.Size = new System.Drawing.Size(1, 1);

                // Force creation of a valid top-level HWND owned by this process without showing it.
                IntPtr ownerHwnd = ownerForm.Handle;

                Action<Dictionary<string, object>> finishOnSta = delegate(Dictionary<string, object> finalResult)
                {
                    if (Interlocked.Exchange(ref completed, 1) != 0)
                    {
                        return;
                    }
                    result = finalResult;
                    try
                    {
                        timeoutTimer.Stop();
                    }
                    catch
                    {
                    }
                    loopContext.ExitThread();
                };

                timeoutTimer.Interval = StoreQueryTimeoutMs;
                timeoutTimer.Tick += delegate(object sender, EventArgs e)
                {
                    finishOnSta(BuildResult(
                        true,
                        false,
                        false,
                        0,
                        packageVersion,
                        "Microsoft Store update check timed out."));
                };

                ownerForm.BeginInvoke((Action)delegate()
                {
                    try
                    {
                        timeoutTimer.Start();

                        StoreContext ctx = StoreContext.GetDefault();
                        if (ctx == null)
                        {
                            finishOnSta(BuildResult(true, false, false, 0, packageVersion, "StoreContext.GetDefault() returned null."));
                            return;
                        }

                        ((IInitializeWithWindow)(object)ctx).Initialize(ownerHwnd);

                        IAsyncOperation<IReadOnlyList<StorePackageUpdate>> op =
                            ctx.GetAppAndOptionalStorePackageUpdatesAsync();

                        if (op == null)
                        {
                            finishOnSta(BuildResult(true, false, false, 0, packageVersion, "Store update query returned null operation."));
                            return;
                        }

                        op.Completed = delegate(IAsyncOperation<IReadOnlyList<StorePackageUpdate>> asyncInfo, AsyncStatus status)
                        {
                            Dictionary<string, object> computed;
                            try
                            {
                                if (status == AsyncStatus.Completed)
                                {
                                    IReadOnlyList<StorePackageUpdate> updates = asyncInfo.GetResults();
                                    int count = updates != null ? updates.Count : 0;
                                    bool mandatory = false;
                                    if (updates != null)
                                    {
                                        for (int i = 0; i < count; i++)
                                        {
                                            StorePackageUpdate item = updates[i];
                                            if (item != null && item.Mandatory)
                                            {
                                                mandatory = true;
                                                break;
                                            }
                                        }
                                    }
                                    computed = BuildResult(
                                        true,
                                        count > 0,
                                        mandatory,
                                        count,
                                        packageVersion,
                                        null);
                                }
                                else if (status == AsyncStatus.Canceled)
                                {
                                    computed = BuildResult(
                                        true,
                                        false,
                                        false,
                                        0,
                                        packageVersion,
                                        "Microsoft Store update check was canceled.");
                                }
                                else
                                {
                                    computed = BuildResult(
                                        true,
                                        false,
                                        false,
                                        0,
                                        packageVersion,
                                        FormatExceptionMessage(asyncInfo.ErrorCode));
                                }
                            }
                            catch (Exception ex)
                            {
                                computed = BuildResult(
                                    true,
                                    false,
                                    false,
                                    0,
                                    packageVersion,
                                    FormatExceptionMessage(ex));
                            }

                            try
                            {
                                if (!ownerForm.IsDisposed && ownerForm.IsHandleCreated)
                                {
                                    ownerForm.BeginInvoke((Action)delegate()
                                    {
                                        finishOnSta(computed);
                                    });
                                    return;
                                }
                            }
                            catch
                            {
                            }

                            if (Interlocked.Exchange(ref completed, 1) == 0)
                            {
                                result = computed;
                            }
                        };
                    }
                    catch (Exception ex)
                    {
                        finishOnSta(BuildResult(true, false, false, 0, packageVersion, FormatExceptionMessage(ex)));
                    }
                });

                Application.Run(loopContext);
            }

            return result ?? BuildResult(true, false, false, 0, packageVersion, "Microsoft Store update check timed out.");
        }

        private static string FormatExceptionMessage(Exception ex)
        {
            if (ex == null)
            {
                return "Unknown Store update error.";
            }
            return string.IsNullOrWhiteSpace(ex.Message) ? ex.GetType().Name : ex.Message;
        }

        private static Dictionary<string, object> BuildResult(
            bool packaged,
            bool updateAvailable,
            bool mandatory,
            int updateCount,
            string packageVersion,
            string error)
        {
            Dictionary<string, object> data = new Dictionary<string, object>();
            data["packaged"] = packaged;
            data["updateAvailable"] = updateAvailable;
            data["mandatory"] = mandatory;
            data["updateCount"] = updateCount;
            if (!string.IsNullOrEmpty(packageVersion))
            {
                data["packageVersion"] = packageVersion;
            }
            if (!string.IsNullOrEmpty(error))
            {
                data["error"] = error;
            }
            return data;
        }
    }
}
