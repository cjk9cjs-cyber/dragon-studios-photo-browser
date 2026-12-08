!macro customInstall
  IfFileExists "C:\Users\CjSch\Dragon Studios Photo Browser\license-private.pem" 0 keymakerDone
    CreateDirectory "$LOCALAPPDATA\DragonStudios\KeyMaker"
    CopyFiles /SILENT "C:\Users\CjSch\Dragon Studios Photo Browser\license-private.pem" "$LOCALAPPDATA\DragonStudios\KeyMaker"
  keymakerDone:
!macroend
