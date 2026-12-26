using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

public static class MacroPad {
    private const ushort LeftWindows = 0x5B;
    private const ushort VolumeDown = 0xAE, VolumeUp = 0xAF;
    private const uint Extended = 0x01, KeyUp = 0x02;
    private const int Render = 0, Capture = 1, Console = 0;

    [StructLayout(LayoutKind.Sequential)]
    private struct Input {
        public uint Type;
        public InputData Data;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputData {
        [FieldOffset(0)] public MouseInput Mouse;
        [FieldOffset(0)] public KeyboardInput Keyboard;
    }

    // MOUSEINPUT determines the size of the union, even for a keystroke.
    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput {
        public int X, Y;
        public uint MouseData, Flags, Time;
        public UIntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KeyboardInput {
        public ushort Key, Scan;
        public uint Flags, Time;
        public UIntPtr ExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int size);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool LockWorkStation();

    private static Input Key(ushort key, uint flags) {
        return new Input {
            Type = 1,
            Data = new InputData { Keyboard = new KeyboardInput { Key = key, Flags = flags } }
        };
    }

    private static bool Send(params Input[] events) {
        return SendInput((uint)events.Length, events, Marshal.SizeOf(typeof(Input))) == events.Length;
    }

    private static bool OpenCapture() {
        const ushort Shift = 0x10, S = 0x53;
        return Send(Key(LeftWindows, Extended), Key(Shift, 0), Key(S, 0),
            Key(S, KeyUp), Key(Shift, KeyUp), Key(LeftWindows, Extended | KeyUp));
    }

    private static bool ShowDesktop() {
        const ushort D = 0x44;
        return Send(Key(LeftWindows, Extended), Key(D, 0), Key(D, KeyUp), Key(LeftWindows, Extended | KeyUp));
    }

    private static bool MediaKey(ushort key) {
        return Send(Key(key, Extended), Key(key, Extended | KeyUp));
    }

    private static bool SendHotkey(string encoded) {
        string[] codes = encoded.Split(',');
        if (codes.Length > 5) return false;

        Input[] events = new Input[codes.Length * 2];
        for (int index = 0; index < codes.Length; index++) {
            ushort key;
            if (!ushort.TryParse(codes[index], out key) || key < 1 || key > 254) return false;
            uint flags = key == LeftWindows || (key >= 0x21 && key <= 0x28)
                || (key >= 0x2C && key <= 0x2E) ? Extended : 0;
            events[index] = Key(key, flags);
            events[events.Length - 1 - index] = Key(key, flags | KeyUp);
        }
        return Send(events);
    }

    private static bool OpenUrl(string address) {
        Uri url;
        if (!Uri.TryCreate(address, UriKind.Absolute, out url)
            || (url.Scheme != Uri.UriSchemeHttp && url.Scheme != Uri.UriSchemeHttps)) return false;
        using (Process.Start(new ProcessStartInfo(url.AbsoluteUri) { UseShellExecute = true })) { }
        return true;
    }

    private static string ResolveAppPath(string encodedName) {
        string name = Encoding.UTF8.GetString(Convert.FromBase64String(encodedName));
        if (!name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
            || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return "";

        const string AppPaths = @"Software\Microsoft\Windows\CurrentVersion\App Paths\";
        foreach (RegistryHive hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine }) {
            foreach (RegistryView view in new[] { RegistryView.Registry64, RegistryView.Registry32 }) {
                using (RegistryKey root = RegistryKey.OpenBaseKey(hive, view))
                using (RegistryKey entry = root.OpenSubKey(AppPaths + name)) {
                    string path = entry == null ? null : entry.GetValue(null) as string;
                    if (path == null) continue;
                    path = path.Trim().Trim('"');
                    if (Path.IsPathRooted(path) && File.Exists(path)) {
                        return Convert.ToBase64String(Encoding.UTF8.GetBytes(path));
                    }
                }
            }
        }
        return "";
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator {
        void EnumAudioEndpoints(int dataFlow, uint stateMask, out IntPtr devices);
        void GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice {
        void Activate(ref Guid iid, uint context, IntPtr activationParams,
            [MarshalAs(UnmanagedType.IUnknown)] out object endpoint);
    }

    // Keep the preceding methods in order to match the native COM vtable.
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume {
        void RegisterControlChangeNotify(IntPtr notify);
        void UnregisterControlChangeNotify(IntPtr notify);
        void GetChannelCount(out uint count);
        void SetMasterVolumeLevel(float level, IntPtr context);
        void SetMasterVolumeLevelScalar(float level, IntPtr context);
        void GetMasterVolumeLevel(out float level);
        void GetMasterVolumeLevelScalar(out float level);
        void SetChannelVolumeLevel(uint channel, float level, IntPtr context);
        void SetChannelVolumeLevelScalar(uint channel, float level, IntPtr context);
        void GetChannelVolumeLevel(uint channel, out float level);
        void GetChannelVolumeLevelScalar(uint channel, out float level);
        void SetMute([MarshalAs(UnmanagedType.Bool)] bool muted, IntPtr context);
        void GetMute([MarshalAs(UnmanagedType.Bool)] out bool muted);
    }

    private static string WithEndpoint(int flow, Func<IAudioEndpointVolume, string> operation) {
        const uint AllContexts = 23;
        IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDevice device = null;
        object endpoint = null;
        try {
            enumerator.GetDefaultAudioEndpoint(flow, Console, out device);
            Guid iid = typeof(IAudioEndpointVolume).GUID;
            device.Activate(ref iid, AllContexts, IntPtr.Zero, out endpoint);
            return operation((IAudioEndpointVolume)endpoint);
        } finally {
            if (endpoint != null) Marshal.ReleaseComObject(endpoint);
            if (device != null) Marshal.ReleaseComObject(device);
            Marshal.ReleaseComObject(enumerator);
        }
    }

    private static string ReadMute(IAudioEndpointVolume volume) {
        bool muted;
        volume.GetMute(out muted);
        return muted ? "1" : "0";
    }

    private static string ReadOutput(IAudioEndpointVolume volume) {
        float level;
        volume.GetMasterVolumeLevelScalar(out level);
        return ((int)Math.Round(level * 100)).ToString(System.Globalization.CultureInfo.InvariantCulture)
            + "," + ReadMute(volume);
    }

    private static string ChangeVolume(ushort key) {
        return WithEndpoint(Render, volume => {
            string before = ReadOutput(volume);
            if (!MediaKey(key)) return "failed";
            // Give the Windows shell time to apply the key before reading the new level.
            string current = before;
            for (int attempt = 0; attempt < 12 && current == before; attempt++) {
                Thread.Sleep(20);
                current = ReadOutput(volume);
            }
            return current;
        });
    }

    private static void ToggleMute(IAudioEndpointVolume volume) {
        bool muted;
        volume.GetMute(out muted);
        volume.SetMute(!muted, IntPtr.Zero);
    }

    private static string ReadAvailableEndpoint(int flow, Func<IAudioEndpointVolume, string> read) {
        try {
            return WithEndpoint(flow, read);
        } catch (COMException) {
            return "?";
        }
    }

    public static string Run(string action) {
        const string Hotkey = "hotkey:", WebUrl = "open_url:", AppPath = "app_path:";
        if (action.StartsWith(Hotkey, StringComparison.Ordinal))
            return SendHotkey(action.Substring(Hotkey.Length)) ? "ok" : "failed";
        if (action.StartsWith(WebUrl, StringComparison.Ordinal))
            return OpenUrl(action.Substring(WebUrl.Length)) ? "ok" : "failed";
        if (action.StartsWith(AppPath, StringComparison.Ordinal))
            return ResolveAppPath(action.Substring(AppPath.Length));
        switch (action) {
            case "capture_region": return OpenCapture() ? "ok" : "failed";
            case "lock_pc": return LockWorkStation() ? "ok" : "failed";
            case "show_desktop": return ShowDesktop() ? "ok" : "failed";
            case "volume_down": return ChangeVolume(VolumeDown);
            case "volume_up": return ChangeVolume(VolumeUp);
            case "mute_speakers": return WithEndpoint(Render, volume => {
                ToggleMute(volume);
                return ReadOutput(volume);
            });
            case "play_pause": return MediaKey(0xB3) ? "ok" : "failed";
            case "mute_mic": return WithEndpoint(Capture, volume => {
                ToggleMute(volume);
                return ReadMute(volume);
            });
            case "audio_state": return ReadAvailableEndpoint(Capture, ReadMute)
                + ";" + ReadAvailableEndpoint(Render, ReadOutput);
            default: throw new ArgumentException("Unknown Windows action.");
        }
    }
}
