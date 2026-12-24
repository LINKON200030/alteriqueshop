' Runs start-till.ps1 with no console window flashing up.
' Used by the "Alterique Till" icon on the desktop and in the Startup folder.
Dim fso, here, ps, args, i
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
args = ""
For i = 0 To WScript.Arguments.Count - 1
  args = args & " " & WScript.Arguments(i)
Next
ps = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & here & "\start-till.ps1""" & args
CreateObject("WScript.Shell").Run ps, 0, False
