Option Explicit

Dim fso, shell, scriptDir, electronExe, mainEntry, rendererHtml
Dim extraArgs, i, arg, cmd

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
electronExe = fso.BuildPath(scriptDir, "node_modules\electron\dist\electron.exe")
mainEntry = fso.BuildPath(scriptDir, "dist\main\index.js")
rendererHtml = fso.BuildPath(scriptDir, "dist\renderer\index-notch.html")

If Not fso.FileExists(electronExe) Then
  MsgBox "Electron runtime was not found at:" & vbCrLf & electronExe & vbCrLf & vbCrLf & _
         "Run `npm install` in the Nook folder first.", vbCritical, "Nook Launcher"
  WScript.Quit 1
End If

If Not fso.FileExists(mainEntry) Or Not fso.FileExists(rendererHtml) Then
  MsgBox "Nook build output is missing in `dist\`." & vbCrLf & vbCrLf & _
         "Run `npm run build` in the Nook folder first.", vbExclamation, "Nook Launcher"
  WScript.Quit 1
End If

extraArgs = ""
For i = 0 To WScript.Arguments.Count - 1
  arg = WScript.Arguments(i)
  If InStr(arg, " ") > 0 Or InStr(arg, """") > 0 Then
    extraArgs = extraArgs & " """ & Replace(arg, """", """""") & """"
  Else
    extraArgs = extraArgs & " " & arg
  End If
Next

shell.CurrentDirectory = scriptDir
cmd = """" & electronExe & """ """ & mainEntry & """" & extraArgs

' WindowStyle = 0 launches with no console window; WaitOnReturn = False returns immediately.
shell.Run cmd, 0, False
