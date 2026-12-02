!macro customInstall
  CreateDirectory "$SMPROGRAMS\Dragon Studios Photo Browser"
  CreateShortCut "$SMPROGRAMS\Dragon Studios Photo Browser\How to.lnk" "$INSTDIR\resources\app\guide\How to use Dragon Studios Photo Browser.html"
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Dragon Studios Photo Browser\How to.lnk"
  RMDir "$SMPROGRAMS\Dragon Studios Photo Browser"
!macroend
