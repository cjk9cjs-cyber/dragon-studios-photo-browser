!macro customInstall
  CreateDirectory "$SMPROGRAMS\Dragon Studios Photo Browser"
  CreateShortCut "$SMPROGRAMS\Dragon Studios Photo Browser\How to.lnk" "$INSTDIR\resources\app\guide\How to use Dragon Studios Photo Browser.html"
  CreateShortCut "$DESKTOP\Dragon Studios Photo Browser.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\app\electron\icon.ico" 0 "" "" "Dragon Studios Photo Browser"
  CreateShortCut "$SMPROGRAMS\Dragon Studios Photo Browser.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\app\electron\icon.ico" 0 "" "" "Dragon Studios Photo Browser"

  ; A per-machine install sees the public desktop. The signed-in desktop may be OneDrive.
  SetShellVarContext current
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders" Desktop
  ExpandEnvStrings $0 $0
  StrCpy $1 "$DESKTOP"
  ${If} $0 != ""
    StrCpy $1 $0
  ${EndIf}
  CreateDirectory "$1"
  CreateShortCut "$1\Dragon Studios Photo Browser.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\app\electron\icon.ico" 0 "" "" "Dragon Studios Photo Browser"
  WinShell::SetLnkAUMI "$1\Dragon Studios Photo Browser.lnk" "${APP_ID}"
  CreateDirectory "$SMPROGRAMS\Dragon Studios Photo Browser"
  CreateShortCut "$SMPROGRAMS\Dragon Studios Photo Browser.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\app\electron\icon.ico" 0 "" "" "Dragon Studios Photo Browser"
  WinShell::SetLnkAUMI "$SMPROGRAMS\Dragon Studios Photo Browser.lnk" "${APP_ID}"
  CreateDirectory "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
  CreateShortCut "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Dragon Studios Photo Browser.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\app\electron\icon.ico" 0 "" "" "Dragon Studios Photo Browser"
  WinShell::SetLnkAUMI "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Dragon Studios Photo Browser.lnk" "${APP_ID}"
  ${StdUtils.InvokeShellVerb} $0 "$1" "Dragon Studios Photo Browser.lnk" ${StdUtils.Const.ShellVerb.PinToTaskbar}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Dragon Studios Photo Browser\How to.lnk"
  RMDir "$SMPROGRAMS\Dragon Studios Photo Browser"
!macroend
