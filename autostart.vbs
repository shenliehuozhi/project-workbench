' Project Workbench - silent launcher for autostart (no console window)
Option Explicit
Dim fso, sh, dir
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
' 0 = hidden window, False = do not wait for exit
sh.Run "node """ & dir & "\server\server.js""", 0, False
