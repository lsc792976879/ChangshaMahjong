Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms -TypeDefinition @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;

public class Cap2 {
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  public static string Snap(IntPtr hwnd, string path) {
    RECT r; GetWindowRect(hwnd, out r);
    int w = r.Right - r.Left, h = r.Bottom - r.Top;
    if (w <= 0 || h <= 0) return "bad-rect";
    SetForegroundWindow(hwnd);
    using (var bmp = new Bitmap(w, h)) {
      using (var g = Graphics.FromImage(bmp)) {
        IntPtr hdc = g.GetHdc();
        bool ok = PrintWindow(hwnd, hdc, 2);
        g.ReleaseHdc(hdc);
        if (!ok) return "printwindow-failed";
      }
      bmp.Save(path, System.Drawing.Imaging.ImageFormat.Png);
    }
    return w + "x" + h;
  }
}
"@
$p = Get-Process | Where-Object { $_.MainWindowTitle -like '*v0.9*' -and $_.ProcessName -notlike '*Bandizip*' -and $_.ProcessName -notlike '*explorer*' } | Select-Object -First 1
if (-not $p) { Write-Output "no-window"; exit 1 }
$out = Join-Path $env:TEMP 'mahjong_win.png'
$info = [Cap2]::Snap($p.MainWindowHandle, $out)
Write-Output ("title=" + $p.MainWindowTitle)
Write-Output $info
Write-Output $out
