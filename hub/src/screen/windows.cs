// What only a program on Windows can do: read the windows of other programs through UI Automation, press their parts, move the mouse and press keys. windows.js decides what is done.
// Windows PowerShell compiles this when it starts, so it keeps to the C# of 2012.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

namespace BeekoScreen {
  public class Rows : List<Dictionary<string, object>> { }

  /// One line of JSON for each question and one for each answer. Nothing in here is about Windows, so that the tests can run it anywhere.
  public static class Talk {
    static TextWriter output;
    static readonly object gate = new object();
    static readonly Stopwatch clock = Stopwatch.StartNew();

    public static void Run() {
      output = new StreamWriter(Console.OpenStandardOutput(), new ASCIIEncoding());
      for (string line; (line = Console.In.ReadLine()) != null; ) {
        if (line.Trim() == "") continue;
        int at = 0;
        Dictionary<string, object> asked = (Dictionary<string, object>)Read(line, ref at), said = new Dictionary<string, object>();
        said["id"] = asked["id"];
        try { said["ok"] = Answer(asked); } catch (Exception error) { said["wrong"] = error.GetType().Name + ": " + error.Message; }
        Say(said);
      }
      Environment.Exit(0);
    }
    static T Get<T>(Dictionary<string, object> asked, string name, T other) { object value; return asked.TryGetValue(name, out value) && value != null ? (T)Convert.ChangeType(value, typeof(T), CultureInfo.InvariantCulture) : other; }
    static object Answer(Dictionary<string, object> asked) {
      string it = Get<string>(asked, "it", null), text = Get(asked, "text", "");
      int x = Get(asked, "x", 0), y = Get(asked, "y", 0);
      uint process = Get(asked, "pid", 0u);
      long window = Get(asked, "window", 0L);
      switch (Get(asked, "does", "")) {
        case "hello": return Hand.Begin();
        case "windows": return Hand.Windows();
        case "front": return Hand.Front();
        case "line": return Hand.Line(process);
        case "look": return Hand.Look(process);
        case "node": return Hand.NodeNow(it);
        case "text": return Hand.TextNow(it);
        case "do": return Hand.Do(it, Get(asked, "how", ""), text, Get(asked, "value", 0.0));
        case "scroll": return Hand.Scroll(it, window, Get(asked, "down", true));
        case "isAt": return Hand.IsAt(it, x, y);
        case "raise": return Own(Hand.Raise(window, process));
        case "glide": return Own(Hand.Glide(x, y));
        case "click": return Own(Hand.Click(x, y, process));
        case "type": return Own(Hand.Type(text, process));
        case "keys": {
          List<object> held = (List<object>)asked["held"];
          return Own(Hand.Keys(held.ConvertAll<int>(delegate(object one) { return Convert.ToInt32(one, CultureInfo.InvariantCulture); }).ToArray(), Get(asked, "key", 0), Get(asked, "sign", ""), process));
        }
        case "show": return Hand.Show(x, y, Get(asked, "width", 0), Get(asked, "height", 0), Get(asked, "picture", ""));
        case "move": return Hand.Move(x, y);
        case "hide": return Hand.Hide();
      }
      throw new ArgumentException("not known");
    }
    /// What was done with mouse or keys just now has to be told before the answer. Otherwise it would look like the person.
    static string Own(string went) { Thread.Sleep(30); Touched(); return went; }

    static long told = -1;
    /// Says when mouse or keys were touched last, if that is new.
    public static bool Touched() {
      lock (gate) {
        long tick = Hand.LastTouch();
        if (tick == told) return false;
        told = tick;
        long now = clock.ElapsedMilliseconds;
        Write("{\"event\":\"input\",\"at\":" + now + ",\"was\":" + (now - Hand.Since(tick)) + "}");
        return true;
      }
    }
    public static void Event(string name) { lock (gate) Write("{\"event\":\"" + name + "\"}"); }
    static void Say(object value) { StringBuilder line = new StringBuilder(); Put(line, value); lock (gate) Write(line.ToString()); }
    static void Write(string line) { try { output.Write(line + "\n"); output.Flush(); } catch (IOException) { Environment.Exit(0); } }

    /// Only signs of ASCII, so that no language of a terminal changes them on the way.
    static void Put(StringBuilder to, object value) {
      if (value == null) to.Append("null");
      else if (value is bool) to.Append((bool)value ? "true" : "false");
      else if (value is string) {
        to.Append('"');
        foreach (char sign in (string)value) { if (sign < ' ' || sign > '~' || sign == '"' || sign == '\\') to.Append("\\u").Append(((int)sign).ToString("x4")); else to.Append(sign); }
        to.Append('"');
      } else if (value is IDictionary<string, object>) {
        string before = "{";
        foreach (KeyValuePair<string, object> one in (IDictionary<string, object>)value) { to.Append(before); Put(to, one.Key); to.Append(':'); Put(to, one.Value); before = ","; }
        to.Append(before == "{" ? "{}" : "}");
      } else if (value is IEnumerable) {
        string before = "[";
        foreach (object one in (IEnumerable)value) { to.Append(before); Put(to, one); before = ","; }
        to.Append(before == "[" ? "[]" : "]");
      } else {
        double number = Convert.ToDouble(value, CultureInfo.InvariantCulture);
        to.Append(double.IsNaN(number) || double.IsInfinity(number) ? "null" : number.ToString("R", CultureInfo.InvariantCulture));
      }
    }
    static object Read(string line, ref int at) {
      while (char.IsWhiteSpace(line[at])) at++;
      char first = line[at];
      if (first == '{' || first == '[') {
        Dictionary<string, object> named = new Dictionary<string, object>(); List<object> row = new List<object>();
        for (at++; ; ) {
          while (char.IsWhiteSpace(line[at]) || line[at] == ',') at++;
          if (line[at] == '}') { at++; return named; }
          if (line[at] == ']') { at++; return row; }
          object value = Read(line, ref at);
          if (first == '[') { row.Add(value); continue; }
          while (line[at] != ':') at++;
          at++;
          named[(string)value] = Read(line, ref at);
        }
      }
      if (first == '"') {
        StringBuilder text = new StringBuilder();
        for (at++; line[at] != '"'; at++) {
          if (line[at] != '\\') { text.Append(line[at]); continue; }
          char sign = line[++at];
          if (sign == 'u') { text.Append((char)int.Parse(line.Substring(at + 1, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture)); at += 4; }
          else text.Append(sign == 'n' ? '\n' : sign == 'r' ? '\r' : sign == 't' ? '\t' : sign == 'b' ? '\b' : sign == 'f' ? '\f' : sign);
        }
        at++;
        return text.ToString();
      }
      int from = at;
      while (at < line.Length && ",]} ".IndexOf(line[at]) < 0) at++;
      string word = line.Substring(from, at - from);
      return word == "null" ? null : word == "true" ? true : word == "false" ? (object)false : double.Parse(word, CultureInfo.InvariantCulture);
    }
  }

  public static class Hand {
    // ---- Windows itself ----
    delegate bool Each(IntPtr window, IntPtr more);
    [StructLayout(LayoutKind.Sequential)] struct Dot { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint Size, Tick; }
    [StructLayout(LayoutKind.Sequential)] struct MouseInput { public int X, Y; public uint Data, Flags, Time; public IntPtr More; }
    [StructLayout(LayoutKind.Sequential)] struct KeyInput { public ushort Key, Sign; public uint Flags, Time; public IntPtr More; }
    [StructLayout(LayoutKind.Explicit)] struct Either { [FieldOffset(0)] public MouseInput Mouse; [FieldOffset(0)] public KeyInput Key; }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint Kind; public Either What; }

    [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr more);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, Each each, IntPtr more);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int most);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int most);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int what);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Dot at);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint which);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Dot at);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput last);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, Input[] all, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScan(char sign);
    [DllImport("user32.dll")] static extern short GetKeyState(int key);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr how);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int what, out int value, int size);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint rights, bool inherit, uint process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, uint how, StringBuilder path, ref uint size);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr process, out long made, out long ended, out long kernel, out long user);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr process, uint rights, out IntPtr token);
    [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int what, out int value, int size, out int needed);

    const int Most = 1500, Deep = 45, MostBelow = 400, MostMs = 6000;
    static readonly string Me = WindowsIdentity.GetCurrent().User.Value;
    static readonly bool IsHigh = High(WindowsIdentity.GetCurrent().Token);
    static readonly uint Own = (uint)Process.GetCurrentProcess().Id;

    static Dictionary<string, object> Row(params object[] all) {
      Dictionary<string, object> row = new Dictionary<string, object>();
      for (int i = 0; i < all.Length; i += 2) if (all[i + 1] != null && !false.Equals(all[i + 1])) row[(string)all[i]] = all[i + 1];
      return row;
    }
    public static long LastTouch() { LastInput last = new LastInput(); last.Size = (uint)Marshal.SizeOf(typeof(LastInput)); GetLastInputInfo(ref last); return last.Tick; }
    public static long Since(long tick) { return unchecked((uint)Environment.TickCount - (uint)tick); }

    public static object Begin() {
      try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
      Thread watch = new Thread(delegate() { for (int beat = 0; ; Thread.Sleep(25)) if (Talk.Touched()) beat = 0; else if (++beat > 40) { beat = 0; Talk.Event("alive"); } });
      watch.IsBackground = true;
      watch.Start();
      Rectangle all = SystemInformation.VirtualScreen, area = Screen.PrimaryScreen.WorkingArea;
      float dots; using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero)) dots = screen.DpiX;
      return Row("left", all.Left, "top", all.Top, "width", all.Width, "height", all.Height, "scale", dots / 96.0, "area", new int[] { area.Left, area.Top, area.Width, area.Height }, "system", Environment.OSVersion.VersionString);
    }

    // ---- Programs and windows ----
    static string TitleOf(IntPtr window) { StringBuilder text = new StringBuilder(300); GetWindowText(window, text, 300); return text.ToString(); }
    static string ClassOf(IntPtr window) { StringBuilder text = new StringBuilder(200); GetClassName(window, text, 200); return text.ToString(); }
    /// Programs from the store lie in a frame that belongs to another program. The one in it counts.
    static uint OwnerOf(IntPtr window) {
      uint owner; GetWindowThreadProcessId(window, out owner);
      if (ClassOf(window) != "ApplicationFrameWindow") return owner;
      uint inside = owner;
      EnumChildWindows(window, delegate(IntPtr child, IntPtr more) { uint one; GetWindowThreadProcessId(child, out one); if (one == owner) return true; inside = one; return false; }, IntPtr.Zero);
      return inside;
    }
    static bool IsShown(IntPtr window) {
      int hidden = 0;
      if (!IsWindowVisible(window)) return false;
      try { DwmGetWindowAttribute(window, 14, out hidden, 4); } catch (DllNotFoundException) { }
      return hidden == 0;
    }
    static bool High(IntPtr token) { int value, needed; return GetTokenInformation(token, 20, out value, 4, out needed) && value != 0; }
    static List<IntPtr> Shown() { List<IntPtr> all = new List<IntPtr>(); EnumWindows(delegate(IntPtr window, IntPtr more) { if (IsShown(window)) all.Add(window); return true; }, IntPtr.Zero); return all; }

    public static Rows Windows() {
      Rows rows = new Rows();
      foreach (IntPtr window in Shown()) {
        string title = TitleOf(window), kind = ClassOf(window);
        if ((GetWindowLong(window, -20) & 0x80) != 0 || kind == "Progman" || kind == "WorkerW") continue; // A tool window or the desktop itself.
        uint owner = OwnerOf(window);
        string path = "", about = ""; long made = 0, ended, kernel, user; bool mine = false;
        IntPtr process = OpenProcess(0x1000, false, owner), token;
        if (process != IntPtr.Zero) {
          StringBuilder text = new StringBuilder(1024); uint size = 1024;
          if (QueryFullProcessImageName(process, 0, text, ref size)) path = text.ToString();
          GetProcessTimes(process, out made, out ended, out kernel, out user);
          if (OpenProcessToken(process, 8, out token)) {
            using (WindowsIdentity who = new WindowsIdentity(token)) mine = who.User != null && who.User.Value == Me && (IsHigh || !High(token)); // Windows lets nobody press in a program with higher rights.
            CloseHandle(token);
          }
          CloseHandle(process);
        }
        try { if (path != "") about = FileVersionInfo.GetVersionInfo(path).FileDescription; } catch (IOException) { }
        rows.Add(Row("id", window.ToString(), "pid", owner, "started", made.ToString(), "title", title, "kind", kind, "exe", path, "about", about, "mine", mine, "own", owner == Own));
      }
      return rows;
    }
    /// The line with which a program was started.
    public static string Line(uint process) {
      using (ManagementObjectSearcher search = new ManagementObjectSearcher("SELECT CommandLine FROM Win32_Process WHERE ProcessId = " + process)) foreach (ManagementBaseObject one in search.Get()) return one["CommandLine"] as string;
      return null;
    }
    static Dictionary<string, object> At(IntPtr window) { return window == IntPtr.Zero ? null : Row("id", window.ToString(), "pid", OwnerOf(window)); }
    public static object Front() { return At(GetForegroundWindow()); }
    static bool IsFront(uint process) { IntPtr front = GetForegroundWindow(); return front != IntPtr.Zero && OwnerOf(front) == process; }

    public static string Raise(long window, uint process) {
      IntPtr one = new IntPtr(window);
      if (OwnerOf(one) != process) return "lost";
      if (IsIconic(one)) ShowWindow(one, 9);
      Send(new Input[] { new Input() }); // Windows only lets the program that made the last input choose the window in front. This one does nothing else.
      SetForegroundWindow(one);
      return "did";
    }

    // ---- What stands in a window ----
    static readonly Dictionary<string, AutomationElement> known = new Dictionary<string, AutomationElement>();
    static readonly CacheRequest wanted = Wanted();
    static CacheRequest Wanted() {
      CacheRequest all = new CacheRequest();
      foreach (AutomationProperty one in new AutomationProperty[] {
        AutomationElement.NameProperty, AutomationElement.AutomationIdProperty, AutomationElement.ControlTypeProperty, AutomationElement.ClassNameProperty, AutomationElement.HelpTextProperty, AutomationElement.IsEnabledProperty, AutomationElement.IsOffscreenProperty, AutomationElement.HasKeyboardFocusProperty,
        AutomationElement.IsPasswordProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.RuntimeIdProperty, AutomationElement.NativeWindowHandleProperty, ValuePattern.IsReadOnlyProperty, TogglePattern.ToggleStateProperty, SelectionItemPattern.IsSelectedProperty,
        ExpandCollapsePattern.ExpandCollapseStateProperty, RangeValuePattern.ValueProperty, RangeValuePattern.MinimumProperty, RangeValuePattern.MaximumProperty, RangeValuePattern.IsReadOnlyProperty, ScrollPattern.VerticallyScrollableProperty, WindowPattern.IsModalProperty,
        AutomationElement.IsInvokePatternAvailableProperty, AutomationElement.IsTextPatternAvailableProperty }) all.Add(one);
      foreach (AutomationPattern one in new AutomationPattern[] { ValuePattern.Pattern, TogglePattern.Pattern, SelectionItemPattern.Pattern, ExpandCollapsePattern.Pattern, RangeValuePattern.Pattern, ScrollPattern.Pattern, InvokePattern.Pattern, WindowPattern.Pattern }) all.Add(one);
      return all;
    }
    static T Of<T>(AutomationElement one, AutomationProperty what, T other) { object value = one.GetCachedPropertyValue(what, true); return value is T ? (T)value : other; }
    static string IdOf(AutomationElement one) { return String.Join(".", Array.ConvertAll(Of(one, AutomationElement.RuntimeIdProperty, new int[0]), delegate(int part) { return part.ToString(); })); }

    static Dictionary<string, object> Node(AutomationElement one, int deep) {
      string id = IdOf(one), type = Of(one, AutomationElement.ControlTypeProperty, ControlType.Custom).ProgrammaticName.Replace("ControlType.", "");
      bool secret = Of(one, AutomationElement.IsPasswordProperty, false), hasText = Of(one, AutomationElement.IsTextPatternAvailableProperty, false);
      List<string> can = new List<string>();
      object found, on = null, open = null, selected = null, text = null, length = null, at = null, least = null, most = null;
      if (Of(one, AutomationElement.IsInvokePatternAvailableProperty, false)) can.Add("press");
      if (one.TryGetCachedPattern(TogglePattern.Pattern, out found)) { can.Add("turn"); on = Of(one, TogglePattern.ToggleStateProperty, ToggleState.Off) == ToggleState.On; }
      if (one.TryGetCachedPattern(SelectionItemPattern.Pattern, out found)) { can.Add("select"); selected = Of(one, SelectionItemPattern.IsSelectedProperty, false); }
      if (one.TryGetCachedPattern(ExpandCollapsePattern.Pattern, out found)) { ExpandCollapseState state = Of(one, ExpandCollapsePattern.ExpandCollapseStateProperty, ExpandCollapseState.LeafNode); if (state != ExpandCollapseState.LeafNode) can.Add("open"); open = state == ExpandCollapseState.Expanded; }
      if (one.TryGetCachedPattern(ScrollPattern.Pattern, out found) && Of(one, ScrollPattern.VerticallyScrollableProperty, false)) can.Add("scroll");
      if (one.TryGetCachedPattern(RangeValuePattern.Pattern, out found)) { at = Of(one, RangeValuePattern.ValueProperty, 0.0); least = Of(one, RangeValuePattern.MinimumProperty, 0.0); most = Of(one, RangeValuePattern.MaximumProperty, 0.0); if (!Of(one, RangeValuePattern.IsReadOnlyProperty, false)) can.Add("number"); }
      bool hasValue = one.TryGetCachedPattern(ValuePattern.Pattern, out found), writes = hasValue && !Of(one, ValuePattern.IsReadOnlyProperty, true);
      if (writes) can.Add("fill");
      if (!secret && (hasValue || (hasText && type != "Text"))) { string all = TextOf(one, 400, out length); text = all; } // What stands in a password field never leaves this program.
      if (known.Count > 20000) known.Clear();
      known[id] = one;
      System.Windows.Rect place = Of(one, AutomationElement.BoundingRectangleProperty, System.Windows.Rect.Empty);
      if (place.IsEmpty || Double.IsInfinity(place.Width)) place = new System.Windows.Rect(0, 0, 0, 0);
      return Row("id", id, "deep", deep, "type", type, "sub", Of(one, AutomationElement.ClassNameProperty, ""), "name", Of(one, AutomationElement.NameProperty, ""), "mark", Of(one, AutomationElement.AutomationIdProperty, ""), "about", Of(one, AutomationElement.HelpTextProperty, ""), "text", text, "length", length,
        "off", !Of(one, AutomationElement.IsEnabledProperty, true), "focused", Of(one, AutomationElement.HasKeyboardFocusProperty, false), "selected", selected, "on", on, "open", open, "secret", secret, "writes", writes || (hasText && type == "Edit"), "lines", type == "Document" || (type == "Edit" && hasText && HasLines(one)),
        "now", at, "least", least, "most", most, "can", can, "x", place.X, "y", place.Y, "width", place.Width, "height", place.Height);
    }
    /// Only the old kind of field says whether it takes more than one line. In others a line break that is in it says so.
    static bool HasLines(AutomationElement one) {
      try { int window = one.Current.NativeWindowHandle; if (window != 0 && ClassOf(new IntPtr(window)) == "Edit") return (GetWindowLong(new IntPtr(window), -16) & 4) != 0; } catch (ElementNotAvailableException) { }
      object length; return TextOf(one, 400, out length).IndexOfAny(new char[] { '\r', '\n' }) >= 0;
    }
    static string TextOf(AutomationElement one, int most, out object length) {
      object found; string all = "";
      try {
        if (one.TryGetCurrentPattern(ValuePattern.Pattern, out found)) all = ((ValuePattern)found).Current.Value ?? "";
        else if (one.TryGetCurrentPattern(TextPattern.Pattern, out found)) all = ((TextPattern)found).DocumentRange.GetText(20000);
      } catch (InvalidOperationException) { } catch (ElementNotAvailableException) { } catch (COMException) { }
      length = all.Length;
      return all.Length > most ? all.Substring(0, most) : all;
    }

    static void Walk(AutomationElement one, int deep, Rows rows, Stopwatch clock, List<IntPtr> shown, ref bool cut) {
      if (rows.Count >= Most || deep > Deep || clock.ElapsedMilliseconds > MostMs) { cut = true; return; }
      if (deep > 0 && (Of(one, AutomationElement.IsOffscreenProperty, false) || shown.Contains(new IntPtr(Of(one, AutomationElement.NativeWindowHandleProperty, 0))))) return; // A question also hangs below the window that asks it, and it is read as a window of its own.
      try { rows.Add(Node(one, deep)); } catch (ElementNotAvailableException) { return; } catch (COMException) { return; }
      AutomationElementCollection below;
      try { below = one.FindAll(TreeScope.Children, Automation.ControlViewCondition); } catch (ElementNotAvailableException) { return; } catch (COMException) { return; } catch (InvalidOperationException) { return; }
      for (int i = 0; i < below.Count; i++) { if (i >= MostBelow) { cut = true; return; } Walk(below[i], deep + 1, rows, clock, shown, ref cut); }
    }
    public static Rows Look(uint process) {
      Rows windows = new Rows(); Stopwatch clock = Stopwatch.StartNew(); IntPtr front = GetForegroundWindow(); List<IntPtr> shown = Shown();
      foreach (IntPtr window in shown) {
        if (OwnerOf(window) != process) continue;
        Rows rows = new Rows(); bool cut = false, isModal = ClassOf(window) == "#32770";
        using (wanted.Activate()) {
          AutomationElement top;
          try { top = AutomationElement.FromHandle(window); } catch (ElementNotAvailableException) { continue; } catch (COMException) { continue; }
          isModal = isModal || Of(top, WindowPattern.IsModalProperty, false);
          Walk(top, 0, rows, clock, shown, ref cut);
        }
        if (rows.Count < 2) continue; // A frame with nothing in it.
        bool scrolls = rows.Exists(delegate(Dictionary<string, object> row) { return row.ContainsKey("can") && ((List<string>)row["can"]).Contains("scroll"); });
        windows.Add(Row("id", window.ToString(), "title", TitleOf(window), "kind", ClassOf(window), "isActive", window == front, "isModal", isModal, "scrolls", scrolls, "cut", cut, "nodes", rows));
      }
      return windows;
    }
    static AutomationElement Find(string id) { AutomationElement one; return known.TryGetValue(id, out one) ? one : null; }
    public static object NodeNow(string id) {
      AutomationElement one = Find(id);
      try { if (one == null) return null; one = one.GetUpdatedCache(wanted); return Of(one, AutomationElement.IsOffscreenProperty, false) ? null : Node(one, 1); } catch (ElementNotAvailableException) { return null; } catch (COMException) { return null; }
    }
    public static string TextNow(string id) { AutomationElement one = Find(id); object length; try { return one == null || one.Current.IsPassword ? null : TextOf(one, 20000, out length); } catch (ElementNotAvailableException) { return null; } }

    // ---- Doing something without the mouse ----
    static T Pattern<T>(AutomationElement one, AutomationPattern which) where T : class { object found; return one.TryGetCurrentPattern(which, out found) ? found as T : null; }
    static bool Act(AutomationElement one, string how, string text, double value) {
      if (how == "press") { InvokePattern p = Pattern<InvokePattern>(one, InvokePattern.Pattern); if (p == null) return false; p.Invoke(); return true; }
      if (how == "turn") { TogglePattern p = Pattern<TogglePattern>(one, TogglePattern.Pattern); if (p == null) return false; p.Toggle(); return true; }
      if (how == "select") { SelectionItemPattern p = Pattern<SelectionItemPattern>(one, SelectionItemPattern.Pattern); if (p == null) return false; p.Select(); return true; }
      if (how == "open") { ExpandCollapsePattern p = Pattern<ExpandCollapsePattern>(one, ExpandCollapsePattern.Pattern); if (p == null) return false; if (p.Current.ExpandCollapseState == ExpandCollapseState.Expanded) p.Collapse(); else p.Expand(); return true; }
      if (how == "fill") { ValuePattern p = Pattern<ValuePattern>(one, ValuePattern.Pattern); if (p == null || p.Current.IsReadOnly || one.Current.IsPassword) return false; p.SetValue(text.Replace("\n", "\r\n")); return true; }
      if (how == "number") { RangeValuePattern p = Pattern<RangeValuePattern>(one, RangeValuePattern.Pattern); if (p == null || p.Current.IsReadOnly) return false; p.SetValue(value); return true; }
      if (how == "focus") { one.SetFocus(); for (int i = 0; i < 10; i++) { if (one.Current.HasKeyboardFocus) return true; Thread.Sleep(30); } }
      return false;
    }
    /// Some programs answer only when the window that opened is closed again. That is no reason to press twice.
    public static bool Do(string id, string how, string text, double value) {
      AutomationElement one = Find(id); bool did = true, failed = false;
      if (one == null) return false;
      Thread work = new Thread(delegate() { try { did = Act(one, how, text, value); } catch (Exception) { failed = true; } });
      work.IsBackground = true;
      work.Start();
      return work.Join(1500) ? did && !failed : how != "focus" && how != "fill";
    }
    public static bool Scroll(string id, long window, bool down) {
      AutomationElement one = id != null ? Find(id) : null;
      try {
        if (one == null) { using (wanted.Activate()) one = AutomationElement.FromHandle(new IntPtr(window)).FindFirst(TreeScope.Subtree, new PropertyCondition(ScrollPattern.VerticallyScrollableProperty, true)); }
        for (int up = 0; one != null && up < 20; up++, one = TreeWalker.ControlViewWalker.GetParent(one)) {
          ScrollPattern p = Pattern<ScrollPattern>(one, ScrollPattern.Pattern);
          if (p == null || !p.Current.VerticallyScrollable) continue;
          p.ScrollVertical(down ? ScrollAmount.LargeIncrement : ScrollAmount.LargeDecrement);
          return true;
        }
      } catch (InvalidOperationException) { } catch (ElementNotAvailableException) { } catch (COMException) { }
      return false;
    }

    // ---- Mouse and keys ----
    static Input Button(uint flags) { Input one = new Input(); one.What.Mouse.Flags = flags; return one; }
    static Input Key(ushort key, ushort sign, uint flags) { Input one = new Input(); one.Kind = 1; one.What.Key.Key = key; one.What.Key.Sign = sign; one.What.Key.Flags = flags; return one; }
    static bool Send(Input[] all) { return SendInput((uint)all.Length, all, Marshal.SizeOf(typeof(Input))) == all.Length; }
    static bool Near(Dot one, Dot other) { return Math.Abs(one.X - other.X) + Math.Abs(one.Y - other.Y) <= 3; }

    /// Goes there like a hand, so that the person sees what comes. When they move the mouse meanwhile, it stops.
    public static string Glide(int x, int y) {
      Dot from, now, last; GetCursorPos(out from); last = from;
      int steps = Math.Max(1, (int)Math.Min(300, Math.Sqrt(Math.Pow(x - from.X, 2) + Math.Pow(y - from.Y, 2))) / 16);
      for (int n = 1; n <= steps; n++) {
        GetCursorPos(out now);
        if (!Near(now, last)) return "moved";
        double part = 1 - Math.Pow(1 - (double)n / steps, 3);
        last.X = (int)Math.Round(from.X + (x - from.X) * part); last.Y = (int)Math.Round(from.Y + (y - from.Y) * part);
        SetCursorPos(last.X, last.Y);
        if (n < steps) Thread.Sleep(16);
      }
      return "did";
    }
    static bool Lies(int x, int y, uint process) { Dot at; at.X = x; at.Y = y; IntPtr top = GetAncestor(WindowFromPoint(at), 2); return top != IntPtr.Zero && OwnerOf(top) == process; }
    /// Whether the program itself says that this part, or something in it, lies at this point.
    public static bool IsAt(string id, int x, int y) {
      try {
        AutomationElement one = AutomationElement.FromPoint(new System.Windows.Point(x, y)), wantedOne = Find(id);
        for (int up = 0; one != null && wantedOne != null && up < 8; up++, one = TreeWalker.ControlViewWalker.GetParent(one)) if (Automation.Compare(one, wantedOne)) return true;
      } catch (ElementNotAvailableException) { } catch (COMException) { }
      return false;
    }
    public static string Click(int x, int y, uint process) {
      Dot at, now; at.X = x; at.Y = y; GetCursorPos(out now);
      if (!Near(now, at)) return "moved";
      if (!IsFront(process) || !Lies(x, y, process)) return "lost";
      return Send(new Input[] { Button(2), Button(4) }) ? "did" : "lost";
    }
    static uint Far(int key) { return (key >= 0x21 && key <= 0x28) || key == 0x2D || key == 0x2E ? 1u : 0u; }
    /// key: the number of a key, or 0 and then sign says which one it is on this keyboard.
    public static string Keys(int[] held, int key, string sign, uint process) {
      List<int> down = new List<int>(held);
      if (key == 0) { short found = VkKeyScan(sign[0]); if (found == -1) return "none"; if ((found >> 8 & 1) != 0 && !down.Contains(0x10)) down.Add(0x10); if ((found >> 8 & 6) != 0) return "none"; key = found & 0xff; }
      down.Add(key);
      List<Input> all = new List<Input>();
      foreach (int one in down) all.Add(Key((ushort)one, 0, Far(one)));
      down.Reverse();
      foreach (int one in down) all.Add(Key((ushort)one, 0, Far(one) | 2));
      if (!IsFront(process)) return "lost";
      return Send(all.ToArray()) ? "did" : "lost";
    }
    /// Signs as they are, without a key for them. Windows takes any of them this way.
    public static string Type(string text, uint process) {
      for (int from = 0; from < text.Length; from += 16) {
        List<Input> all = new List<Input>();
        foreach (char sign in text.Substring(from, Math.Min(16, text.Length - from))) { all.Add(Key(0, sign, 4)); all.Add(Key(0, sign, 6)); }
        if (!IsFront(process)) return "lost";
        if (!Send(all.ToArray())) return "lost";
        Thread.Sleep(8);
      }
      return "did";
    }

    // ---- The notice ----
    class Notice : Form {
      protected override bool ShowWithoutActivation { get { return true; } }
      protected override CreateParams CreateParams { get { CreateParams how = base.CreateParams; how.ExStyle |= 0x08000000 | 0x80 | 8; return how; } } // Never in front of the keys, not in the taskbar, above everything.
    }
    static Notice notice;
    public static bool Show(int x, int y, int width, int height, string picture) {
      Hide();
      Bitmap image; using (MemoryStream data = new MemoryStream(Convert.FromBase64String(picture))) image = new Bitmap(data);
      ManualResetEvent there = new ManualResetEvent(false);
      Thread window = new Thread(delegate() {
        Notice one = new Notice();
        one.FormBorderStyle = FormBorderStyle.None; one.StartPosition = FormStartPosition.Manual; one.AutoScaleMode = AutoScaleMode.None; one.ShowInTaskbar = false; one.TopMost = true;
        one.Text = "Beeko"; one.BackgroundImage = image; one.Bounds = new Rectangle(x, y, width, height); one.Cursor = Cursors.Hand;
        using (System.Drawing.Drawing2D.GraphicsPath edge = new System.Drawing.Drawing2D.GraphicsPath()) { edge.AddArc(0, 0, height, height, 90, 180); edge.AddArc(width - height, 0, height, height, 270, 180); edge.CloseFigure(); one.Region = new Region(edge); }
        one.MouseDown += delegate { Talk.Event("stop"); };
        one.Shown += delegate { there.Set(); };
        notice = one;
        Application.Run(one);
      });
      window.IsBackground = true;
      window.SetApartmentState(ApartmentState.STA);
      window.Start();
      return there.WaitOne(3000);
    }
    public static bool Move(int x, int y) { Notice one = notice; if (one == null) return false; one.BeginInvoke(new MethodInvoker(delegate { one.Location = new Point(x, y); })); return true; }
    public static bool Hide() { Notice one = notice; notice = null; if (one == null) return false; try { one.BeginInvoke(new MethodInvoker(delegate { one.Close(); })); } catch (InvalidOperationException) { } return true; }
  }
}
