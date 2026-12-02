!macro customInstall
  CreateDirectory "$SMPROGRAMS\Dragon Studios Photo Browser"
  CreateShortCut "$SMPROGRAMS\Dragon Studios Photo Browser\How to.lnk" "$INSTDIR\resources\app\guide\How to use Dragon Studios Photo Browser.html"
  CreateShortCut "$DESKTOP\Dragon Studios Photo Browser.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\app\electron\icon.ico" 0 "" "" "Dragon Studios Photo Browser"
  CreateShortCut "$SMPROGRAMS\Dragon Studios Photo Browser.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\app\electron\icon.ico" 0 "" "" "Dragon Studios Photo Browser"
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Dragon Studios Photo Browser\How to.lnk"
  RMDir "$SMPROGRAMS\Dragon Studios Photo Browser"
!macroend
