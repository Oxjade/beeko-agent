  /// Stands for Windows in the tests, so that everything around it can run on any PowerShell. It keeps what was typed and gives it back.
  public static class Hand {
    static string held = "";
    static long touched = 0;
    static Dictionary<string, object> Row(params object[] all) { Dictionary<string, object> row = new Dictionary<string, object>(); for (int i = 0; i < all.Length; i += 2) row[(string)all[i]] = all[i + 1]; return row; }
    public static long LastTouch() { return touched; }
    public static long Since(long tick) { return 0; }
    public static object Begin() { return Row("left", 0, "top", 0, "width", 1920, "height", 1080, "scale", 1.25, "area", new int[] { 0, 0, 1920, 1040 }, "system", "pretend"); }
    public static Rows Windows() { Rows rows = new Rows(); rows.Add(Row("id", "65552", "pid", 4242u, "started", "133", "title", "Notes \u4f60\u597d \"a\" \\ b", "exe", "C:\\Program Files\\Notes\\Notes.exe", "about", "Notes", "mine", true)); return rows; }
    public static object Front() { return Row("id", "65552", "pid", 4242u); }
    public static string Line(uint process) { return "\"C:\\Program Files\\Notes\\Notes.exe\" /x"; }
    public static Rows Look(uint process) { Rows windows = new Rows(), nodes = new Rows(); nodes.Add(Row("id", "42.1", "deep", 1, "type", "Edit", "name", "Note", "text", held, "length", held.Length, "writes", true, "can", new List<string> { "fill" }, "now", double.NaN)); windows.Add(Row("id", "65552", "title", "Notes", "isActive", true, "nodes", nodes)); return windows; }
    public static object NodeNow(string id) { return null; }
    public static string TextNow(string id) { return held; }
    public static bool Do(string id, string how, string text, double value) { if (how == "break") throw new InvalidOperationException("it broke"); held = text; return true; }
    public static bool Scroll(string id, long window, bool down) { return window == 65552 && down; }
    public static string Raise(long window, uint process) { touched++; return "did"; }
    public static string Glide(int x, int y) { return x + "," + y; }
    public static bool IsAt(string id, int x, int y) { return true; }
    public static string Click(int x, int y, uint process) { return "did"; }
    public static string Keys(int[] down, int key, string sign, uint process) { return String.Join("+", Array.ConvertAll(down, delegate(int one) { return one.ToString(); })) + "+" + key + sign; }
    public static string Type(string text, uint process) { held += text; return "did"; }
    public static bool Show(int x, int y, int width, int height, string picture) { return picture.Length > 0; }
    public static bool Move(int x, int y) { return true; }
    public static bool Hide() { return true; }
  }
}
