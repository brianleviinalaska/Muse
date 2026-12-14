' Open Mac-and-chOS — the Windows taskbar/Start Menu app launcher.
' Starts the Mac-and-chOS desktop server hidden if needed, then opens
' the desktop in its OWN app window (Microsoft Edge app mode: no
' address bar, no browser tab, its own taskbar window), falling back
' to the default browser only when Edge is not found. Clicking
' again reopens/focuses it.
' Mac-and-chOS never shows itself inside its own desktop.
Option Explicit

Dim shell, fso, root, url
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
url = "http://127.0.0.1:5181/"

Function IsRunning()
  On Error Resume Next
  Dim http
  Set http = CreateObject("MSXML2.XMLHTTP")
  http.Open "GET", url & "api/host-info", False
  http.Send
  IsRunning = (Err.Number = 0 And http.Status = 200 And InStr(http.responseText, "standalone") > 0)
  On Error GoTo 0
End Function

Function FindRuntime()
  Dim candidates, i, home
  home = shell.ExpandEnvironmentStrings("%USERPROFILE%")
  candidates = Array( _
    shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe", _
    shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\nodejs\node.exe", _
    home & "\.bun\bin\bun.exe")
  For i = 0 To UBound(candidates)
    If fso.FileExists(candidates(i)) Then
      FindRuntime = candidates(i)
      Exit Function
    End If
  Next
  ' Fall back to PATH lookup via where.exe.
  Dim exec, line
  On Error Resume Next
  Set exec = shell.Exec("where.exe node")
  If Err.Number = 0 Then
    line = Trim(exec.StdOut.ReadLine())
    If Len(line) > 0 And fso.FileExists(line) Then
      FindRuntime = line
      Exit Function
    End If
  End If
  Set exec = shell.Exec("where.exe bun")
  If Err.Number = 0 Then
    line = Trim(exec.StdOut.ReadLine())
    If Len(line) > 0 And fso.FileExists(line) Then
      FindRuntime = line
      Exit Function
    End If
  End If
  On Error GoTo 0
  FindRuntime = ""
End Function

Function FindEdge()
  Dim candidates, i
  candidates = Array( _
    shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
    shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
    shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Microsoft\Edge\Application\msedge.exe")
  For i = 0 To UBound(candidates)
    If fso.FileExists(candidates(i)) Then
      FindEdge = candidates(i)
      Exit Function
    End If
  Next
  FindEdge = ""
End Function

Sub OpenDesktop()
  Dim edge, profile, q
  q = Chr(34)
  edge = FindEdge()
  If edge <> "" Then
    ' Edge app mode with a dedicated profile: a real standalone
    ' window (title/logo from the desktop), storage separate from
    ' any browser, and relaunching focuses the same window.
    profile = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Mac-and-chOS\EdgeApp"
    shell.Run q & edge & q & " --app=" & url & " --user-data-dir=" & q & profile & q, 1, False
  Else
    shell.Run url, 1, False
  End If
End Sub

If IsRunning() Then
  OpenDesktop
  WScript.Quit 0
End If

Dim runtime
runtime = FindRuntime()
If runtime = "" Then
  ' No Node/Bun yet: START.bat installs what is needed, starts the
  ' desktop, and opens the browser itself.
  shell.CurrentDirectory = root
  shell.Run """" & root & "\START.bat""", 1, False
  WScript.Quit 0
End If

shell.CurrentDirectory = root
shell.Run """" & runtime & """ """ & root & "\server.mjs""", 0, False

Dim tries
For tries = 1 To 60
  If IsRunning() Then
    OpenDesktop
    WScript.Quit 0
  End If
  WScript.Sleep 250
Next

MsgBox "Mac-and-chOS could not start. If something else is using port 5181, close it and try again, or double-click START.bat in the Mac-and-chOS folder.", vbExclamation, "Mac-and-chOS"
