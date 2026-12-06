' Carfitin - silent launcher (no console flash)
' Design and developed by Mr.Busy
Option Explicit
Dim sh, fso, appDir, exe
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)

On Error Resume Next
sh.Environment("PROCESS").Remove("ELECTRON_RUN_AS_NODE")
On Error Goto 0

exe = appDir & "\dist\win-unpacked\Carfitin.exe"
If fso.FileExists(exe) Then
    sh.Run """" & exe & """", 1, False
    WScript.Quit
End If

' Older builds shipped as "CarRuler Desktop.exe" - keep them launchable.
exe = appDir & "\dist\win-unpacked\CarRuler Desktop.exe"
If fso.FileExists(exe) Then
    sh.Run """" & exe & """", 1, False
    WScript.Quit
End If

exe = appDir & "\node_modules\electron\dist\electron.exe"
If fso.FileExists(exe) Then
    sh.Run """" & exe & """ """ & """" & appDir & """", 1, False
    WScript.Quit
End If

sh.Run """" & appDir & "\index.html" & """", 1, False
